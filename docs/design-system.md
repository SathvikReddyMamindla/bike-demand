# Design system (Step 4)

This is the visual language of the Smart Mobility app. All of it lives in `frontend/css/style.css`: the `:root` tokens and the components below them. The screens build their markup with the helpers in `frontend/js/ui.js`. Charts read the same tokens at run time (`frontend/js/charts.js`, `COLORS` and `RAMP`), so changing a colour in one place changes it everywhere.

Only the look changed in Step 4. Routes, APIs, permissions, validation, calculations and chart data are the same as in v5 Step 3.

## Principles

- A calm light canvas with white cards and hairline borders. Corners are 8–12 px, there are no shadows, and density is compact.
- Accents carry meaning and nothing else: status, shortage, chart series, the demand ramp, the role chip and focus. Block backgrounds are never coloured, except the tint (#F7F1FF) on secondary panels.
- Each screen has at most one dark card and one group of primary buttons. Dark cards appear in exactly three places: the sign-in panel, the planner's Forecast block and the admin's Model evidence block. The only gradient is the dusk gradient on the sign-in panel.
- No serif fonts, emoji, glass effects, icon library, shimmer or fake status pills.

## Tokens

| Group | Tokens |
|---|---|
| Surfaces | `--canvas` #F6F6F6, `--card` #FFFFFF, `--tint` #F7F1FF, `--dark` #141414, `--dark-2` #292929 |
| Text | `--ink` #141414, `--text-2` #4F4F52, `--muted` #6D6D70 (the lightest text allowed on light surfaces), `--on-dark-muted` #A9A9AC (dark surfaces only) |
| Lines | `--line` #E5E5E5 (hairlines, gridlines), `--line-strong` #D7D7D7 (secondary buttons, edges of pale fills), `--line-dark` #38383A, `--line-dashed` #8A8A8E (empty states, form fields) |
| Accents | `--signal` #69BEE2, `--deep` #256F8E, `--ember` #DE5D33 (graphics only), `--ember-text` #B8431F (ember as text), `--mint`, `--canary`, `--pink`, `--iris`, `--plum` #8D2676, `--focus` #1F6F93 |
| Status chips | Draft = tint / iris dot, Sent = #FBF1B8 / canary, Approved = #D5F3DC / mint, Rejected = #FFDCE6 / pink, Completed = #E5E5E5 / #8A8A8E |
| Role chips | planner #DFF1F8, admin = tint with plum text, supervisor #D5F3DC |
| Demand ramp | Sequential graphite (ink family), darker = higher demand: `--low` #F4F4F5, `--medium` #E8E8EA, `--high` #D2D2D6, `--peak` #C9C9CD with a dark hatch (`--hatch`); letters on chart bands `--profile-text` #4F4F52 |
| Type | `--sans` Hanken Grotesk 400/500/700; `--mono` JetBrains Mono 400. Both are self-hosted in `frontend/fonts/` under the SIL OFL 1.1, with no CDN. |
| Shape | `--r-btn` 8 px, `--r-card` 12 px, `--r-sm` 4 px (inputs, chips) |
| Spacing | `--s1` 4 … `--s7` 48 px; page width `--page` 1200 px |

## Components

| Component | Rule | Helper |
|---|---|---|
| Top bar | White, 64 px high, bottom hairline. App name on the left, pill tabs, then the role chip, the user's name and a "Sign out" ghost button. The active tab is ink with white text; inactive tabs turn canvas on hover. On phones the tabs scroll inside the bar and the current tab is scrolled into view. | `app.js` `drawNav` |
| Page header | Mono eyebrow (`ROLE / SCREEN`) above the h1. | `pageHead`, `eyebrow` |
| Numbered section | `01`, `02`… in mono, a title, one muted line and an optional count pill. Used only on the plan page (01 Summary, 02 Hourly plan, 03 Completion), in Prediction Studio and on each Insights tab. | `sectionHead` |
| Card | White, hairline, 12 px radius, 24 px padding (16 px on phones). | `card` |
| Buttons | Primary: ink fill, hover #292929. Secondary: white with a #D7D7D7 border. Destructive: white, ember border, ember-text label. Dismiss: an x button with `aria-label="Close"`. | `.btn` (primary), `.btn.ghost`, `.btn.danger`, `.icon-btn` via `closeButton` |
| Tables | Header 11–12 px, uppercase, muted. Rows alternate white and #F6F6F6. Numbers are right-aligned in tabular figures. On narrow screens the table scrolls inside its own box, and values never wrap mid-value. | `table` |
| Forms | White inputs with a 1 px `--line-dashed` border and 4 px radius; small uppercase labels. | `field` |
| Focus | A 2 px `--focus` outline with a 2 px offset on every interactive element. | global `:focus-visible` |
| Chips | 4 px radius, ink text, a 6 px dot before the word. The word carries the meaning, so the dot is decorative. | `statusTag`, `.tag` |
| Shortage | "Add bikes" in `--ember-text`, weight 600, with an ember dot. On charts the fleet line and its end-label are ember-text, dashed. | `actionText` |
| Dialogs | White, 12 px radius, over #141414 at 40%. Focus moves in on open and stays trapped (native `<dialog>`), Escape or the x closes it, and focus returns to the trigger. | `confirmDialog`, supervisor shortfall dialog |
| Loading | A tinted panel with static grey bars (no shimmer) and the specific wording as text. | `loading` |
| Error | A #FFDCE6 panel with ink text and an ember dot. The retry button is kept. | `failure` |
| Empty state | A 1 px #8A8A8E dashed border, 12 px radius, a title, one sentence and at most one button. Never a bare "No data". | `empty(title, sentence, action)` |
| Overview blocks | One link per block, with a static, `aria-hidden` preview and nothing focusable inside. | `overview.js` |

## Charts

- Gridlines are `--line`. Axis labels are mono and muted, and the x-axis thins its labels with `autoSkipPadding` on phones.
- Series colours: Observed is ink (1 px), Random Forest is `--deep`, Linear Regression is `--muted` dashed, and the fleet line is dashed in the darker ember (`--ember-text`), so it stays above 3:1 on every demand band. Studio compares runs in deep, ink and plum.
- Hourly charts (Forecast, plan page) shade each hour's full column by its demand profile, behind the gridlines and lines: the darker the grey, the higher the demand. The ramp is neutral so the blue predicted line is the only colour on the chart. The letter L/M/H/P sits at the top of each column when it is wide enough (on phones the letters are hidden and the shading and Peak hatch remain).
- End-labels name each line at its right end, are spaced at least 12 px apart, and use a text-safe colour (`labelColor`) when the line colour is too light for text.

## Print

The plan page prints black on white. The top bar, footer and side panel are hidden, every fill is removed, all text turns black, and chips keep only a black outline.

## Contrast (WCAG 2.1)

Text needs 4.5:1; graphics and component edges need 3:1.

| Pair | Ratio | Result |
|---|---|---|
| Ink on white / canvas | 18.42 / 17.05 | Pass |
| Text-2 on canvas | 8.16 | Pass |
| Muted on white / canvas / tint | 5.16 / 4.77 / 4.66 | Pass |
| Plum on tint (admin chip) | 7.11 | Pass |
| Plum series line and column header on white | 7.86 | Pass |
| Deep (links, RF line, Studio header) on white / stripe | 5.61 / 5.19 | Pass |
| Ember-text on white / stripe | 5.44 / 5.03 | Pass |
| Fleet line (ember-text) on Low / Medium / High / Peak bands (graphic) | 4.95 / 4.45 / 3.61 / 3.29 | Pass |
| Deep predicted line on Low / Medium / High / Peak bands (graphic) | 5.10 / 4.59 / 3.72 / 3.40 | Pass |
| Muted "usual" line on Low / Medium / High / Peak bands (graphic) | 4.69 / 4.21 / 3.42 / 3.12 | Pass |
| Band letters #4F4F52 on Low / Medium / High / Peak | 7.43 / 6.67 / 5.41 / 4.94 | Pass |
| Ink on Low / Medium / High / Peak (chips, heatmap) | 16.76 / 15.06 / 12.22 / 11.16 | Pass |
| Ink on backtest cells (deep or ember mixed into white at 8–48%) | ≥ 8.9 | Pass |
| Count pill: ink on white | 18.42 | Pass |
| Focus ring on white / canvas | 5.59 / 5.18 | Pass |
| Field and empty-state border #8A8A8E on white | 3.44 | Pass |
| On-dark-muted / white on the dusk gradient | ≥ 4.86 / ≥ 11.39 | Pass |
| Chip dots | 1.11–2.73 | Decorative; the word carries the meaning |
| Tag outline #D7D7D7 on white | 1.44 | Decorative; the word carries the meaning |
| Swatch and Low-chip border #D7D7D7 | decorative | Decorative edge; every swatch and chip has a text label |
| Error text: ember-text on #FFDCE6 | 4.31 | Failed, so error text is ink |

## Deviation from the brief

The brief gives form fields a #D7D7D7 border. That is 1.44:1 on white and fails the 3:1 rule for component edges, so fields use `--line-dashed` #8A8A8E (3.44:1) instead. Secondary buttons keep #D7D7D7 because their label identifies them.
