# City-Wide Bicycle Demand Forecasting & Capacity Allocation

B.Tech SDC-I project, problem statement PS6. A web app that forecasts hourly bike demand for Washington DC from the calendar and the weather, then turns the forecast into a capacity plan. A planner drafts the plan, an admin approves it, and a supervisor carries it out.

The model is the Random Forest trained in `model.ipynb` on the UCI Bike Sharing dataset (17,379 hours, 2011–2012). On a time-ordered test period of 3,476 hours it scores RMSE 90.43, MAE 62.13 and R² 0.832. That is 32% lower RMSE than the baseline, a Linear Regression on the same features (133.96).

```
Browser (HTML/CSS/JS, Chart.js)
   │  /api/...  (same origin, cookie session)
Node + Express  :8000   auth, roles, validation, business rules, MySQL, Open-Meteo, Nager.Date
   │  POST /predict-batch
Python FastAPI  :8001   main.py: loads the 4 pickles, returns predictions (no database, no auth)
   │
MySQL 8                 users, plans, forecasts, caches, notebook exports
```

## Requirements

| | Version | Check |
|---|---|---|
| Node.js | 18 or newer | `node -v` |
| Python | 3.10 – 3.13 | `python --version` (Windows) / `python3 --version` |
| MySQL | 8.x, running locally | MySQL Workbench or `mysql -u root -p` |

Everything runs on Windows 10/11, macOS and Linux. All scripts are plain Node, with no shell scripts.

## Run it

```bash
npm install
copy .env.example .env        # macOS/Linux: cp .env.example .env
# open .env and set DB_PASSWORD to your MySQL root password
npm run setup
npm start
```

Open **http://localhost:8000**.

`npm run setup` does all of the following:

1. Creates `.venv` and installs the pinned Python packages, including scikit-learn **1.6.1**, the version the pickles were saved with. It skips this step if they are already installed.
2. **Drops and recreates** the `smart_mobility` database, then runs `sql/schema.sql`. It prints a warning first. Re-running setup erases all plans, forecasts and accounts.
3. Loads `artifacts/hour.csv`, the notebook exports in `exports/`, the six studio samples and the starter accounts.

`npm start` starts the model service (`main.py` from `.venv`, port 8001) and the web app (port 8000). Ctrl+C stops both.

### Starter accounts

| Role | Email | Password |
|---|---|---|
| Admin | admin@smartmobility.local | Admin@2026 |
| Planner | planner@smartmobility.local | Planner@2026 |
| Supervisor | supervisor@smartmobility.local | Supervisor@2026 |

They are printed at the end of `npm run setup`. The sign-in page does not show them. New users can create Planner or Supervisor accounts themselves; admins are created only by setup.

## Tests

```bash
npm test
```

This runs 68 tests with `node --test`; no test library is needed. The model service is started automatically for the parity test if it is not already running. MySQL is not needed.

| File | What it proves |
|---|---|
| `tests/auth.test.js` | Permission matrix for every role × permission (bookings: supervisors only); lockout on the 5th failure; password rules |
| `tests/workflow.test.js` | Plan state machine: the 5 allowed moves, every other move refused (409), one role per move |
| `tests/calendar.test.js` | Weekday 0 = Sunday, UCI season boundaries, coded holidays = every UCI holiday flag in 2011–2012, Nager.Date and its fallback |
| `tests/weather.test.js` | WMO → weathersit, endpoint choice, DST hours, live → cached → typical fallback (mocked), timeout and retry |
| `tests/capacity.test.js` | Add-only rule boundaries, `ceil(pred × buffer)` without float noise, plan rows, Low windows, booking rules (non-Low window, bikes > fleet, 4th booking, other supervisor, after completion), buffer fallback 1.10, 10-day cap |
| `tests/live.test.js` | One real Open-Meteo archive call (skipped when offline) |
| `tests/parity.test.js` | 50 test hours through `/predict-batch` equal the notebook's predictions exactly; invalid input → 422 |
| `tests/completion.test.js` | Delivery outcome: Mark completed = full, Report shortfall = short with an optional note (120 characters at most); supervisor only, approved plans only, read-only afterwards; per-hour reports are gone |
| `tests/overview.test.js` | Role-aware `/overview` (planner: 3 plans, rejection note, shortfall count; admin: 4 sent plans, metrics, 3 runs); one API call; every block is one link to a tab, with nothing focusable inside and one dark block per role; grid rows add up to 12 columns |
| `tests/visibility.test.js` | The buffer multiplier never reaches the browser; the admin never sees drafts; Studio run scope per role; Overview is the landing tab for planner and admin |

## What each role does

**Planner**
- Forecasts one date, or a range of up to 10 days.
- On a single date: peak hour and total rides, a 24-hour chart shaded by demand profile, and an hourly table: hour, predicted, profile, usual, change, weather used.
- On a range: a bar per day. Clicking a day opens it from the saved rows, with no new model call.
- Every forecast is saved, and can be opened, renamed or deleted.
- From any single day, including a day opened from a range, creates a **capacity plan**: title and fleet in; tiles for predicted rides, peak window and most bikes needed; a chart of bikes needed against the dashed fleet line; and per hour predicted, profile, bikes needed and action (Add bikes when the fleet is short, otherwise No change).
- Saves the plan as a draft, edits it, submits it, revises it after a rejection (the admin's note is shown), downloads CSV or prints.

**Admin**
- Reviews submitted plans first: approve, or reject with a required note. Can delete any plan.
- After approving, a dialog offers to save the plan to Prediction Studio as a run ("Plan: <title>, peak <hour>", with the plan's numbers and a ±6 °C sweep). Not now skips it; it is not offered when the plan's forecast was deleted.
- **Prediction Studio**: six real historical hours. Run them, edit their inputs, or try a custom scenario. Each run shows predicted, profile, usual, observed and residual, bikes needed, and a ±6 °C temperature sweep. Runs are saved and shared by all admins; Studio keeps the newest 3 runs of each admin. Compare 2 or 3 side by side. **Predict all samples** shows the six results and their average miss (MAE) without saving them.
- **Insights**:
  - model evaluation
  - 7 × 24 demand-profile heatmap
  - drivers
  - rule backtest (2 × 2 confusion matrix, Add bikes vs No change)
- **Users**: change role, unlock, reset password (a temporary password shown once), delete.

**Supervisor**
- Sees approved plans. The list shows the number of Add-bike hours per plan.
- One plan: a street checklist with only the Add-bike hours ("Add 386 bikes: 836 needed for 516 predicted rides."), then the full plan report. Print (checklist, report and bookings) and Download CSV.
- **Low-hour service windows**: Book a job (battery swap, repair, cleaning or inspection, and a number of bikes up to the fleet) in a quiet window, shown as "Battery swap - 40 bikes". At most 3 jobs per window; every supervisor sees every booking, but only its creator can edit or cancel it.
- **Mark completed** records who completed the plan and when. After that the plan and its bookings are read-only.

Every role can change its own password under **Account**.

## Real-time inputs

| Input | Source | When it fails |
|---|---|---|
| Weather (temp °C, humidity %, wind km/h, WMO code) | Open-Meteo: forecast endpoint for today −60 … +15 days, archive endpoint for older dates | Saved copy (≤ 3 h old for forecasts, any age for archive) → typical weather (same hour, ±3 days of the year, 2011–2012) |
| Holidays | Nager.Date (nationwide holidays) + DC Emancipation Day | Coded federal rules with observed-day shifts, retried after a day |
| Calendar fields | Computed from the date: weekday 0 = Sunday, UCI season rule, `yr = 1` | n/a |

Every forecast shows a source tag: **live**, **cached** or **typical**. Requests time out after 8 s and are retried once.

## Project layout

```
model.ipynb            notebook (original 59 cells + export section)
main.py                FastAPI model service: /, /health, /predict, /predict-batch
requirements.txt       pinned Python packages
artifacts/             demand_model.pkl, scaler.pkl, feature_columns.pkl, slots.pkl (never modified), hour.csv
exports/               written by the notebook: slots, metrics, test predictions, feature importance, buffer.json
server/
  index.js             npm start: model service + web app
  setup.js             npm run setup
  app.js               Express app: static files, routes, one error handler
  config.js  db.js  auth.js  validate.js  errors.js  model-process.js
  routes/              auth, realtime, forecasts, plans, bookings, studio, insights, admin
  services/            calendar, weather, http, model, forecast, capacity, workflow
frontend/
  index.html  css/style.css
  js/                  app (router), api, ui, charts, one file per screen
  vendor/chart.umd.js  Chart.js 4.4.7 (MIT), served locally
  fonts/               Hanken Grotesk + JetBrains Mono (SIL OFL), served locally
sql/schema.sql         17 tables
tests/                 node --test
docs/                  EXECUTION_FLOW.md, DATABASE_DESIGN.md, PS_COVERAGE.md, design-system.md
```

## Troubleshooting

| Message | Fix |
|---|---|
| `The database is not reachable` | Start MySQL; check `DB_USER` / `DB_PASSWORD` in `.env`; run `npm run setup`. |
| `The model service is not running` | Run `npm run setup` once (it creates `.venv`), then `npm start`. Port 8001 must be free. |
| `Weather: typical` on every forecast | Open-Meteo is unreachable from this network. Forecasts still work, using typical weather. |
| `Too many failed attempts` | Wait 10 minutes, or an admin selects **Unlock** under Users. |
| pip fails on scikit-learn | Use Python 3.10–3.13; 1.6.1 has no wheels for newer versions. |

## Credits

- Data: Fanaee-T & Gama, *Bike Sharing Dataset*, UCI Machine Learning Repository (CC BY 4.0).
- Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0). Holidays: [Nager.Date](https://date.nager.at/).
- Chart.js (MIT). Fonts: Hanken Grotesk and JetBrains Mono (SIL Open Font License, see `frontend/fonts/`).
