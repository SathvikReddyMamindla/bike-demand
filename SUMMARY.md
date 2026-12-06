# Smart Mobility: City-Wide Bicycle Demand Forecasting & Capacity Allocation

**B.Tech SDC-I · Problem statement PS6 · UCI Bike Sharing, Washington DC, 2011–2012**

## What it does
The app predicts how many bikes Washington DC will rent **each hour**, using the calendar and the weather. It then turns that prediction into a **capacity plan**: how many bikes the city needs on the street each hour and what the street team should do. A **planner** drafts the plan, an **admin** approves it and a **supervisor** carries it out.

## How it works
```
Browser (HTML/CSS/JS + Chart.js)
   │  /api/...
Node.js + Express  :8000   sign-in, roles, rules, plans, MySQL, live weather and holidays
   │  /predict-batch
Python FastAPI     :8001   main.py loads the trained Random Forest and returns predictions
   │
MySQL 8                    17 tables: users, forecasts, plans, bookings, caches, notebook results
```
1. **Calendar** fields (weekday, season, holiday, working day) are computed from the date. Holidays come from Nager.Date.
2. **Weather** comes from Open-Meteo, live. If it is unavailable the app uses a saved copy, then typical weather for that time of year, and the source is always shown.
3. The **model** predicts rides for each of the 24 hours.
4. **Rule:** a prediction more than 15% *and* at least 10 rides above the usual demand gives Add bikes; otherwise No change. In a plan, Add bikes means the fleet is short of the bikes needed.
5. **Bikes needed** = ⌈predicted × 1.62⌉. The 1.62 buffer is calibrated, not guessed. Comparing it with the fleet shows shortage or surplus.

## The model
| Model | RMSE | MAE | R² |
|---|---|---|---|
| **Random Forest (used)** | **90.43** | **62.13** | **0.832** |
| Linear Regression | 133.96 | 98.73 | 0.631 |
| Training mean (floor) | 232.61 | 174.98 | −0.113 |

The scores come from 3,476 unseen hours, split by time. The Random Forest is 32% better than the Linear Regression baseline. KMeans groups the 168 weekday-hours into **Low / Medium / High / Peak** profiles.

## Three roles
| Role | Can do |
|---|---|
| **Planner** | Forecast one day or up to 10 days; open any day; save, rename and delete forecasts; build a capacity plan; submit, revise after rejection, CSV, print |
| **Admin** | Approve or reject plans (a rejection needs a note); after approving, optionally save the plan as a Studio run; Prediction Studio (6 real samples, custom what-ifs, ±6 °C sweep, newest 3 runs per admin, compare 2 or 3); Insights (evaluation, profiles, drivers, rule backtest); manage users |
| **Supervisor** | Approved plans as a street checklist (Add-bike hours only) plus the full report; book jobs into quiet-hour service windows (at most 3 per window, only the creator edits or cancels); print or CSV; **Mark completed** records who and when, then everything is read-only |

Plan life cycle: **draft → submitted → approved / rejected (revise and resubmit) → completed**

## Quality
- **Security:**
  - passwords hashed with bcrypt
  - sessions stored as hashed tokens
  - lockout after 5 failures for 10 minutes
  - every SQL value passed through `?` placeholders
  - roles checked on every API call
- **Safe status changes:** each change runs in a transaction that locks the plan row, so two people can't move the same plan at once.
- **Testing:** 45 automated tests (`npm test`), including a check that the web service matches the notebook exactly on 50 hours.

## Run
```
npm install
copy .env.example .env      (set DB_PASSWORD)
npm run setup               (Python venv + database + starter accounts)
npm start                   → http://localhost:8000
```
Starter logins: `admin@ / planner@ / supervisor@smartmobility.local` with passwords `Admin@2026 / Planner@2026 / Supervisor@2026`.

## Limitations (short)
- The model only knows DC in 2011–2012.
- It forecasts the whole city, not individual stations.
- Weather more than 16 days ahead is "typical", not forecast.
- Night-hour predictions jump when the air is dry (a model quirk, not an app bug).
- User deletion is a provisional design.

Details are in `docs/PS_COVERAGE.md`.
