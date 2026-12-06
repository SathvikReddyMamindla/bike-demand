# Database design

MySQL 8, one database (`smart_mobility` by default), 17 tables, defined in `sql/schema.sql`. `npm run setup` drops and recreates it.

Design rules:
- **Surrogate `INT` ids** for things users create (users, runs, plans, trials).
- **Natural keys** for reference data that already has one: `(date, hr)`, `(weekday, hr)`.
- **`ENUM` + `CHECK`** so the database itself refuses impossible values: a role that does not exist, hour 24, a rejection without a note.
- **Parameterised SQL only**: every value goes through a `?` placeholder in `mysql2`. The only identifier built in code is the database name in setup, which is checked against `^[A-Za-z0-9_]+$` first.
- **`dateStrings: true`**: DATE columns travel as `'YYYY-MM-DD'` text, so no server time zone can shift a day.

## Entity–relationship overview

```
users ─┬─< sessions
       ├─< forecast_runs ─< forecast_hours
       │        │
       │        └─(SET NULL)─< capacity_plans ─< capacity_plan_hours
       ├─< capacity_plans            (planner_id CASCADE, reviewed_by / completed_by SET NULL)
       │        ├─< service_bookings >── users (supervisor_id)   (both CASCADE)
       │        └─(SET NULL)─< prediction_trials.plan_id
       └─< prediction_trials >─(SET NULL)─ demo_cases >── hourly_demand

hourly_demand ─< test_predictions
demand_profiles      (joined on weekday, hr; no FK: it is a lookup grid)
model_metrics  feature_importance  app_settings        (notebook exports)
weather_cache  holiday_cache                          (caches of the external APIs)
```

`─<` means one-to-many.

## Tables

### People

| Table | Key | Purpose | Notes |
|---|---|---|---|
| `users` | `id` | Accounts | `email` UNIQUE; `password_hash` CHAR(60) bcrypt; `role` ENUM(admin, planner, supervisor); `failed_attempts`, `locked_until` for the 5-failure / 10-minute lockout |
| `sessions` | `token_hash` | Signed-in browsers | Stores SHA-256 of the cookie, never the cookie itself, so a stolen database cannot be replayed; `expires_at` = 8 h; CASCADE on user delete |

### History and model outputs (loaded by setup, read-only afterwards)

| Table | Key | Rows | Purpose |
|---|---|---|---|
| `hourly_demand` | `(date, hr)` | 17,379 | UCI `hour.csv` converted to °C, %, km/h; `cnt` = rentals |
| `demand_profiles` | `(weekday, hr)` | 168 | Usual demand (training period) and KMeans profile Low / Medium / High / Peak |
| `model_metrics` | `model` | 3 | RMSE / MAE / R² of RF, the Linear Regression baseline and the training mean on the test period |
| `test_predictions` | `(date, hr)` | 3,476 | Actual vs RF / LR predictions; FK → `hourly_demand` |
| `feature_importance` | `feature` | 11 | RF importance, one-hot columns summed back to the original feature |
| `app_settings` | `setting_key` | 4 | The buffer (1.62, its source and its coverage), from `exports/buffer.json` |
| `demo_cases` | `id` | 6 | Studio samples; FK `(source_date, source_hr)` → `hourly_demand`, so a sample always has a recorded hour behind it |

### Caches of external services

| Table | Key | Purpose |
|---|---|---|
| `weather_cache` | `(date, hr)` | Last Open-Meteo answer per hour. `endpoint` = forecast (stale after 3 h) or archive (never stale) |
| `holiday_cache` | `holiday_date` | Holidays per year. `source` = nager (final) or rules (coded fallback, retried after 24 h) |

### Work done in the app

| Table | Key | Purpose | Notes |
|---|---|---|---|
| `forecast_runs` | `id` | One saved forecast (1–10 days) | `CHECK (DATEDIFF(end_date, start_date) BETWEEN 0 AND 9)` enforces the 10-day cap in the database too |
| `forecast_hours` | `(run_id, date, hr)` | 24 rows per day: calendar, weather, source tag, prediction, profile | Opening a day reads these rows; the model is not called again |
| `capacity_plans` | `id` | A plan for one day | `status` ENUM; `buffer_used` frozen at creation; `CHECK (status <> 'rejected' OR review_note IS NOT NULL)`; `CHECK (status <> 'completed' OR completed_at IS NOT NULL)`; `delivery` ENUM(full, short) and `delivery_note` VARCHAR(120): how the supervisor completed it, set on every completed plan and on no other (CHECK), the note only with a shortfall (CHECK); INDEX(status) for the review queue |
| `capacity_plan_hours` | `(plan_id, hr)` | 24 rows: predicted, usual, profile, bikes_needed, balance, action | A copy, not a reference: the plan stays the same even if its forecast run is deleted |
| `prediction_trials` | `id` | Saved studio runs, the newest 3 per admin | `source` ENUM(sample, edited, custom, plan); `plan_id` NULL FK → `capacity_plans` for a run saved from an approved plan; `inputs` and `result` as JSON (the sweep is a list, and nothing queries inside it). Saving a run deletes that admin's older runs in the same transaction |
| `service_bookings` | `id` | Jobs a supervisor books into a Low-hour window of an approved plan | `window_start` / `window_end` TINYINT (end exclusive); `job_type` ENUM(Battery swap, Repair, Cleaning, Inspection); `bikes` SMALLINT UNSIGNED; `CHECK (window_start < window_end)`, `CHECK (bikes >= 1)`; INDEX(plan_id). The API checks the rest: the window must be a Low window computed from `capacity_plan_hours`, bikes ≤ fleet, at most 3 per window, only while approved, only the creator edits or cancels |

## Delete behaviour (why each `ON DELETE` was chosen)

| Foreign key | Rule | Reason |
|---|---|---|
| `sessions.user_id` | CASCADE | A deleted user cannot stay signed in |
| `forecast_runs.user_id`, `forecast_hours.run_id` | CASCADE | A forecast is private working data |
| `capacity_plans.run_id` | SET NULL | The plan has its own copy of the hours; deleting the forecast must not delete an approved plan |
| `capacity_plans.planner_id` | CASCADE | Drafts belong to the planner. **But** the API refuses (409) to delete a user who owns approved or completed plans, because those are the record of work done in the city |
| `capacity_plans.reviewed_by`, `completed_by` | SET NULL | The plan outlives the admin or supervisor who handled it |
| `prediction_trials.case_id` | SET NULL | A trial keeps its saved inputs and result even if a sample is removed |
| `prediction_trials.plan_id` | SET NULL | A run saved from a plan keeps its copied numbers if the plan is deleted |
| `service_bookings.plan_id` | CASCADE | A booking means nothing without its plan |
| `service_bookings.supervisor_id` | CASCADE | **Provisional**, like the rest of user delete: deleting a supervisor removes their bookings |

> User delete is **provisional**. The behaviour above is one reasonable choice, and the alternative (soft delete / deactivate) is listed in `PS_COVERAGE.md`.

## Transactions

`server/db.js → transaction(fn)` wraps `BEGIN … COMMIT`. Any error rolls everything back.

| Operation | Why a transaction |
|---|---|
| Save a forecast | `forecast_runs` + all `forecast_hours` together, or nothing |
| Create / edit a plan | Plan row + its 24 hour rows always match |
| Submit, approve, reject, reopen, complete | `SELECT … FOR UPDATE` locks the plan row. The status check and the update happen while no one else can change it, so two admins cannot approve and reject the same plan at once |
| Holiday cache refresh | Delete the year + insert the new list together |
| Save a studio run | Insert the run + delete that admin's runs beyond the newest 3. The admin's `users` row is locked first, so two saves by one admin cannot both keep 3 |
| Create / edit / cancel a booking | Locks the plan row first (the same row `complete` locks), so a booking cannot slip in while the plan is being completed, and two supervisors cannot both take the last of the 3 places in a window |

## Normalisation

- Reference data is in 3NF. Each fact lives once: hour facts in `hourly_demand`, slot facts in `demand_profiles`, settings in `app_settings`.
- Three deliberate copies, each because the copy is a **snapshot in time**:
  - `forecast_hours.profile`: the profile at forecast time.
  - `capacity_plan_hours.*`: the plan as approved.
  - `capacity_plans.buffer_used`: the buffer at creation.

  A plan that was approved must not change afterwards because a profile or the buffer changed.
- Derived values that are cheap to compute are not stored. For example, `usual` and the change against it for a forecast day are computed when the day is opened, and a plan's Low windows are computed from its hours.
