# Execution flow

How a request moves through the system, from start-up to a completed plan. File names are relative to the project root.

## 1. Start-up (`npm start` → `server/index.js`)

```
server/index.js
 ├─ model-process.startModelService()
 │    ├─ GET 127.0.0.1:8001/health answers?  → reuse the running service
 │    └─ otherwise spawn .venv/python main.py
 │          main.py loads demand_model.pkl, scaler.pkl, feature_columns.pkl, slots.pkl ONCE
 │          and reads the buffer from exports/buffer.json (fallback 1.10)
 ├─ app.listen(8000)                       server/app.js: static frontend + /api routes
 └─ waitForModel(60 s)                     prints "Model service ready on port 8001."
```

Ctrl+C stops Node, and Node kills the Python child.

## 2. Every API request (`server/app.js`)

```
express.json (100 kB limit)
  → /api/health                            public: database + model up?
  → /api/auth/*                            register, login public; logout, me, change-password need a session
  → authenticate                           cookie sm_session → SHA-256 → sessions row → req.user (or 401)
  → router.use(allow('permission'))        PERMISSIONS in server/auth.js (or 403)
  → validate.js                            dates, integers, ranges, text lengths (or 400)
  → services/*                             business rules
  → db.query / db.transaction              parameterised SQL only (? placeholders)
  → res.json(...)
errors anywhere → one handler → { "error": { "code", "message" } } with the right HTTP status
```

The browser never talks to Python or MySQL directly. It calls relative `/api/...` URLs only.

## 3. Sign in

```
POST /api/auth/login {email, password}
  users row by email
  locked_until > NOW()?                     → 423 "Try again in N min"
  bcrypt.compare fails                      → afterFailedLogin(): 5th failure locks for 10 min → 401 / 423
  success                                   → failed_attempts = 0, random 32-byte token,
                                              store SHA-256(token) in sessions (8 h),
                                              HttpOnly SameSite=Lax cookie sm_session
```

The frontend (`frontend/js/app.js`) calls `/api/auth/me` on load. It draws only the menu of that role and routes `#/...` hashes to one screen file each.

### Overview, the landing page for the planner and the admin (`GET /api/overview`)

One request per page load, saved data only (no model call). `services/overview.js` returns only what that role's blocks draw, so no block ever calls an endpoint its role cannot use:

```
planner → { plans: latest 3 own plans,
            rejected: the newest rejected plan's admin note (or null),
            short: how many own plans were completed with bikes missing }
admin   → { plans: latest 4 sent plans, waiting ones first (planScope: never a draft),
            metrics: RMSE of Random Forest and Linear Regression,
            runs: latest 3 Studio runs of the shared admin list }
```

| Role | Row 1 | Row 2 |
|---|---|---|
| Planner | Forecast (4 columns): one line and an Open Forecast button. My capacity plans (8) | Try your own inputs (12): Run in Studio opens `#/studio/inputs/<values>`, which fills in Studio's form and predicts there |
| Admin | Plans waiting for review (8), with a "not all delivered" marker. Model evidence (4) | Prediction studio (12): up to 3 runs as small cards |

Each block opens its tab only (the title link is stretched over the block); Run in Studio is the only control inside a block. Each row adds up to 12 columns and the blocks stretch to the row height; on tablets every block is full width.

## 4. Planner forecast (`POST /api/forecasts`)

```
checkRange(start, end)                     1–10 days, 2011-01-01 … today + 365
for each date:
  holidayService.dayFeatures(date)         services/calendar.js
     holiday_cache has the year?  → use it
     else Nager.Date (8 s timeout, 1 retry) → global holidays + DC Emancipation Day
     else coded rules (federal + Juneteenth + Emancipation Day, observed shifts)
     weekday (0 = Sunday), mnth, season (UCI rule), yr = 1, workingday = Mon–Fri and not a holiday
  weatherService.getDay(date)              services/weather.js  (all dates in parallel)
     beyond today + 15                     → typical
     Open-Meteo forecast (≥ today − 60) or archive (older)  → live, saved to weather_cache
     else weather_cache (forecast ≤ 3 h, archive any age)   → cached
     else average of the same hour ±3 days of the year      → typical
24 × days rows → ONE POST /predict-batch → main.py
     build_features: one-hot to the 47 training columns, StandardScaler, RandomForest, round, clamp ≥ 0
profile of each (weekday, hour) from demand_profiles
transaction: INSERT forecast_runs + forecast_hours
response: run + one summary line per day
```

Opening a day (`GET /api/forecasts/:id/days/:date`) reads the saved hours back. It joins `demand_profiles` for the usual demand and the change against it. **It never calls the model again**, which is why a day clicked inside a range opens instantly.

Recommendation rule (`services/capacity.js → recommend`), used by the Insights rule backtest:

| Condition | Result |
|---|---|
| change > +15 % **and** difference ≥ +10 rides | Add bikes |
| otherwise | No change |

There is no "Remove bikes": it was dropped by design (43.7% precision in the backtest).

## 5. Capacity plan life cycle

```
POST /api/plans {run_id, plan_date, title, fleet}
   the 24 saved hours of that day (any day of a range is allowed)
   buffer = app_settings (from exports/buffer.json: 1.62; fallback 1.10)
   per hour: bikes_needed = ceil(predicted × buffer), balance = fleet − needed,
             action = Add bikes (balance < 0) | No change
   transaction: INSERT capacity_plans (buffer_used stored) + 24 capacity_plan_hours
```

State machine (`services/workflow.js`):

```
 draft ──submit──▶ submitted ──approve──▶ approved ──complete──▶ completed
   ▲ (planner)        │ (admin)              (supervisor: Mark completed = full,
   │                  │                       or Report shortfall = short + note)
   │                  └──reject (note required)──▶ rejected
   └────────────reopen (planner)───────────────────────┘
```

Every status change runs `changeStatus()` in `routes/plans.js`:

```
BEGIN
  SELECT … FROM capacity_plans WHERE id = ? FOR UPDATE    row lock: two admins cannot both decide
  visible to this user?                                   else 404
  transition(action, current status)                      wrong status → 409 "A draft plan cannot be completed; …"
  role has move.permission?                               else 403
  UPDATE status (+ review_note / reviewed_by / reviewed_at, or completed_by / completed_at / delivery / delivery_note)
COMMIT
```

Who sees what:
- Planners see only their own plans.
- Supervisors see approved and completed plans only.
- Admins see all plans, with submitted ones first.

Draft edits recompute balance and action with the plan's stored `buffer_used`, so a plan never changes because the system buffer changed.

After **approve**, the admin's screen asks "Save this plan to Prediction Studio runs?" (Save / Not now). It is not asked when the plan's `run_id` is NULL, because the run needs that forecast's weather.

```
Save → POST /api/studio/trials/from-plan {planId}      admin only; approved plans only (else 400)
   peak hour = the plan hour with the most predicted rides (earliest on a tie)
   inputs    = its forecast_hours row (date, hr, weather, holiday, workingday) + calendar fields   gone → 404
   result    = the plan's own predicted, profile, usual, bikes_needed (its buffer_used); observed and residual empty
   one model call: the 7-point ±6 °C sweep
   saved as source 'plan', plan_id, label "Plan: <title>, peak <hour>" (same 3-run cap as every save)
```

Supervisor plan page: street checklist (Add-bike hours only), the full plan report (`planReport` without its title block), Print and Download CSV, and the Low-hour service windows with bookings.

Completing an approved plan: two buttons, one outcome, once.

```
Mark completed     → POST /api/plans/:id/complete {delivery: 'full'}
Report shortfall   → dialog with one optional note → POST /api/plans/:id/complete {delivery: 'short', note}
completionOutcome (services/capacity.js, pure, unit-tested):
   delivery not full/short                          → 400
   note not text, or longer than 120 characters     → 400
   blank note → none; a note is kept only with 'short'
then changeStatus('complete'): supervisors only (403), approved plans only (409); completed has no way out,
so the outcome is read-only afterwards. capacity_plans.delivery / delivery_note; a CHECK keeps
delivery set on every completed plan and on no other.
planner and admin: the plan page shows "Completed, not all bikes delivered" and the note; plan lists show
a "not all delivered" marker; the planner's Overview counts these plans
```

```
low windows  = runs of consecutive Low-profile hours, computed on the server (services/capacity.js → lowWindows)
               and sent with the plan as summary.low_windows
GET    /api/plans/:id/bookings      supervisors only; every booking of an approved or completed plan
POST   /api/plans/:id/bookings      {window_start, window_end, job_type, bikes}
PATCH  /api/bookings/:id            {job_type, bikes}; the window stays fixed
DELETE /api/bookings/:id
each change: BEGIN; lock the plan row; checkBooking(); write; COMMIT
checkBooking (services/capacity.js, pure, unit-tested):
   plan not approved                                → 409 (read-only after completion)
   not the supervisor who made the booking          → 403
   window not one of the plan's Low windows         → 400
   job type not one of the four, bikes not 1..fleet → 400
   window already has 3 bookings                    → 409
```

## 6. Prediction Studio (admin and planner)

Laid out like Forecast: your own inputs, the result and the historical samples on the left; the saved runs (newest 3, Edit inputs, tick 2 or 3 to Compare, × deletes) in a margin on the right that stays in view while scrolling, and moves below the work on screens under 960 px. A planner sees only their own runs.

```
sample:  demo_cases ⋈ hourly_demand → recorded weather + calendar, yr = 1
custom:  date → calendar service; weather from the form (limited to the 2011–2012 range)
plan:    see section 5 (saved from an approved plan)
one batch of 8 rows: the input + temperature −6, −4, −2, 0, +2, +4, +6 °C
result:  predicted, profile, usual, observed and residual (samples), bikes needed, sweep
saved:   prediction_trials (inputs and result as JSON); in the same transaction the admin's runs beyond
         the newest 3 are deleted. The list is shared: every admin's runs, newest first
predict all six: results and their MAE only, NOT saved (six saves would push every other run out)
compare: 2 or 3 runs; × deletes a run
```

## 7. Insights (admin)

All four views are SQL over tables loaded by setup from the notebook exports. Nothing is recomputed in Python at run time.

| View | Source |
|---|---|
| Evaluation | `model_metrics` (RF, the Linear Regression baseline, the training-mean floor), `test_predictions` (one week hour by hour) |
| Demand profiles | `demand_profiles` (KMeans k = 4 on the 168 weekday-hour slots) |
| Drivers | `feature_importance` + averages over `hourly_demand` |
| Rule backtest | the rule applied to the prediction vs to the observed rides, as a 2 × 2 confusion matrix (Add bikes vs No change) |

## 8. Endpoint list

Every route below `/api` except health and register/login needs a session; the permission is from `PERMISSIONS` in `server/auth.js`.

| Method and path | Permission (roles) |
|---|---|
| `GET /health` | public |
| `POST /auth/register`, `POST /auth/login` | public |
| `POST /auth/logout`, `GET /auth/me` | signed in |
| `POST /auth/change-password` | account (all) |
| `GET /weather`, `GET /calendar` | realtime (admin, planner) |
| `GET /overview` | overview (admin, planner) |
| `POST /forecasts`, `GET /forecasts`, `GET /forecasts/:id`, `GET /forecasts/:id/days/:date`, `PATCH /forecasts/:id`, `DELETE /forecasts/:id` | forecast (planner) |
| `GET /plans`, `GET /plans/:id`, `GET /plans/:id/export.csv` | plan.read (all; scoped by role) |
| `POST /plans`, `PATCH /plans/:id`, `POST /plans/:id/submit`, `POST /plans/:id/reopen` | plan.write (planner) |
| `DELETE /plans/:id` | plan.delete (admin, planner: own drafts) |
| `POST /plans/:id/review` | plan.review (admin) |
| `POST /plans/:id/complete` `{delivery, note}` | plan.complete (supervisor) |
| `GET /plans/:id/bookings`, `POST /plans/:id/bookings`, `PATCH /bookings/:id`, `DELETE /bookings/:id` | bookings (supervisor) |
| `GET /studio/examples`, `POST /studio/examples/predict-all`, `POST /studio/examples/:id/predict`, `POST /studio/predict`, `GET /studio/trials`, `POST /studio/compare`, `DELETE /studio/trials/:id` | studio (admin, planner) |
| `POST /studio/trials/from-plan` | studio.from-plan (admin) |
| `GET /insights/evaluation`, `/profiles`, `/drivers`, `/backtest` | insights (admin) |
| `GET /admin/users`, `PATCH /admin/users/:id`, `POST /admin/users/:id/reset-password`, `DELETE /admin/users/:id` | users (admin) |

## 9. `npm run setup` (`server/setup.js`)

```
.env missing?                    copy .env.example, ask for DB_PASSWORD, stop
.venv                            create + pip install -r requirements.txt (skipped if imports work)
MySQL                            print warning → DROP DATABASE → CREATE → schema.sql
load                             hour.csv (UCI 0–1 scale → °C, %, km/h; hum 0 forward-filled like the notebook)
                                 exports/*.csv, buffer.json → app_settings, 6 demo cases, 3 starter accounts (bcrypt)
print                            counts, buffer, starter accounts
```
