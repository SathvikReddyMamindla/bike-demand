# PS6 coverage: City-Wide Bicycle Demand Forecasting & Capacity Allocation

How each part of the problem statement is met, where to see it, and what the system does **not** do.

## Coverage

| PS6 requirement | How it is met | Where |
|---|---|---|
| Forecast hourly bicycle demand city-wide | Random Forest on calendar + weather features; RMSE 90.43, MAE 62.13, R² 0.832 on 3,476 unseen hours (time-ordered split) | `model.ipynb`, `main.py`, Insights → Evaluation |
| Compare against a baseline | Linear Regression on the same features is the baseline (RMSE 133.96): the Random Forest is 32% better. The training mean (232.61) is the floor | Insights → Evaluation |
| Use real-time inputs | Open-Meteo weather (forecast up to 16 days, archive for the past), Nager.Date holidays, calendar computed from the date | `server/services/weather.js`, `calendar.js`; source tag on every forecast |
| Work when inputs are unavailable | Weather: live → cached (≤ 3 h) → typical (same hour ±3 days in 2011–2012). Holidays: Nager → coded rules. 8 s timeout, 1 retry | `tests/weather.test.js`, `tests/calendar.test.js` |
| Identify demand patterns | KMeans (k = 4, silhouette 0.59) on the 168 weekday-hour slots → Low / Medium / High / Peak; Peak = weekday 8 AM, 5 PM, 6 PM | Insights → Demand profiles; profile shading on every chart |
| Explain what drives demand | Feature importance (hour 44%, temperature 18%, humidity 14%, working day 9%) next to plain averages by weather, season and day type | Insights → Drivers |
| Allocate capacity | `bikes_needed = ceil(predicted × buffer)` per hour vs the planner's fleet → shortage / surplus → action | Planner → Capacity plan |
| Justify the safety margin | Buffer 1.62, calibrated on a validation slice for 95% target coverage; reaches 89.4% on the test period, against 44.5% for a flat 10% margin. Read-only and stored with each plan | `model.ipynb` export section, `exports/buffer.json`; limitation 5 |
| Recommend actions | Add bikes when the fleet is short of `bikes_needed` in an hour, otherwise No change. The backtest rule flags demand more than 15% **and** ≥ 10 rides above usual | Plan, supervisor checklist |
| Validate the recommendations | Rule on the prediction vs rule on the actual rides over the test period, Add bikes vs No change: 74.5% agreement; Add bikes 88.5% precision, 69.1% recall | Insights → Rule backtest |
| Multi-day planning | Ranges of up to 10 days; any day opens without a new model call, and a plan can be made from it | Planner → Forecast |
| Operational workflow | Draft → submitted → approved or rejected (revise, resubmit) → completed, with role checks and row locks | `services/workflow.js`, `tests/workflow.test.js` |
| Roles and security | Planner / Admin / Supervisor enforced in the API; bcrypt, hashed session tokens, lockout after 5 failures for 10 min, parameterised SQL | `server/auth.js`, `tests/auth.test.js` |
| What-if analysis | Prediction Studio: 6 real hours with observed values, editable inputs, custom scenarios, ±6 °C sweep, an approved plan's peak hour saved as a run, the newest 3 runs per admin, compare 2 or 3 | Admin → Prediction studio |
| Carry out the plan | Supervisor checklist of the Add-bike hours, the full report, print and CSV; jobs booked into the plan's Low-hour windows (server-checked: Low window, bikes ≤ fleet, ≤ 3 per window, creator only, read-only after completion) | Supervisor → Approved plans; `tests/capacity.test.js` |
| Reproducibility | Notebook export cells write every number the app shows; the parity test proves the service equals the notebook on 50 test hours | `exports/`, `tests/parity.test.js` |

## Limitations

1. **The model knows one city and two years.**
   - It was trained on Washington DC, 2011–2012. Every prediction uses `yr = 1` (2012), so it forecasts "2012-level" demand.
   - Growth since then, e-bikes, new stations, COVID-era changes and the 2026 system size are not in the data.
   - Absolute numbers should be read as relative patterns.
2. **City-wide, not per station.** The dataset has one total per hour, so the plan says how many bikes the city needs in an hour, not where they should go.
3. **Weather must come from somewhere.**
   - More than 16 days ahead, or when Open-Meteo is unreachable with no recent copy, the forecast uses typical weather.
   - Those forecasts are tagged `typical`, and they cannot see a storm coming.
   - During development the Open-Meteo forecast host was sometimes unreachable from the sandbox. The app then showed `typical`, as designed. When it answered, future dates showed `live`, as in the walkthrough video.
4. **WMO → weathersit is an approximation.** Open-Meteo describes the sky; UCI's four categories describe riding conditions. The mapping is a documented judgement (`WEATHERSIT_CODES`).
5. **The buffer under-shoots its own target.**
   - Why 1.62: it is the 95th percentile of real / predicted demand on a validation slice (the last 20% of the training days, predicted by a model trained on the earlier days only), so it targets 95% of hours with enough bikes.
   - On the unseen test period it covers 89.4% of hours, because autumn–winter 2012 was more variable than the slice. A flat 10% margin (×1.10) would cover only 44.5%.
   - The value lives in `exports/buffer.json`, is loaded into `app_settings`, and is stored with every plan as `buffer_used`.
6. **The rule is a heuristic, and it only adds.** "Remove bikes" was dropped by design: in the backtest only 43.7% of its calls were right, because quiet hours are noisy. The fixed 15% / 10-ride thresholds were not tuned.
7. **Night hours are sensitive to humidity.**
   - The Random Forest learned that dry air goes with busy hours, because in 2011–2012 low humidity mostly happened in the afternoon.
   - On a dry winter night it over-predicts. 9 Dec 2026 at 00:00 with live weather (7.8 °C, 43%) gives 149 rides; the same hour at 75% humidity gives 82, and the real 2012 winter weekday average at midnight is 32.
   - So the rule can flag "Add bikes" at night. The app passes the model's output through unchanged (proved by the parity test). The fix belongs in retraining, for example with hour × humidity interactions or more years of data.
8. **Holidays.** The app treats federal holidays, Juneteenth (from 2021) and DC Emancipation Day as holidays. The model learned holiday effects from only 21 holiday days.
9. **User delete is provisional.**
   - Deleting a user removes their sessions, forecasts, drafts, studio runs and service bookings (`service_bookings.supervisor_id` CASCADE).
   - The API refuses if they own approved or completed plans.
   - The final policy (keep, deactivate or anonymise) is still to be decided.
10. **Single machine.** One Node process and one Python process, no HTTPS, and sessions in MySQL. This is fine for a lab and a demo; deployment was out of scope.

## Future work

- **Retrain on recent data**, for example Capital Bikeshare trip history to 2025, with the year as a trend feature instead of a fixed `yr = 1`.
- **Station-level forecasting and rebalancing routes.** This needs station data, which this dataset does not have.
- **Probabilistic forecasts** (quantile regression forests): a buffer per hour instead of one multiplier, so quiet hours stop carrying 62% spare bikes.
- **Tune the recommendation thresholds** on the validation slice, as was done for the buffer, and report precision for each profile.
- **Weather uncertainty**: use Open-Meteo ensemble members to show a range, not a point.
- **Account lifecycle**: deactivate instead of delete, email-based password reset, an audit log of every status change.
- **Deployment**: HTTPS, a process manager, a managed MySQL, and the model service behind the Node app only.
- **Out of scope by decision**: revenue, stations, extra roles, SQLite, retraining in the app.
