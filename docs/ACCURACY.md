# Accuracy

All numbers come from `backend/scripts/train_fog.py` and the tests. Re-run them to check.

## Fog outlook (evening forecast for 5-10 am tomorrow)

Method: each of the last 5 winters is predicted by a model trained only on earlier winters (November to February mornings). An alert is issued when the probability is 30% or more; that threshold was fixed before testing. The baseline is a logistic regression on simple evening averages.

| Airport | Visibility below | Test mornings | Fog mornings | Baseline caught / false alarms / AUC | Winter Safe caught / false alarms / AUC |
|---|---|---|---|---|---|
| Delhi | 100 m | 587 | 75 | 44 / 87 / 0.845 | 41 / 80 / 0.85 |
| Delhi | 200 m | 587 | 95 | 70 / 104 / 0.851 | 66 / 90 / 0.862 |
| Delhi | 400 m | 587 | 127 | 111 / 130 / 0.864 | 105 / 112 / 0.875 |
| Delhi | 600 m | 587 | 232 | 223 / 205 / 0.858 | 220 / 162 / 0.868 |
| Lucknow | 100 m | 592 | 102 | 73 / 91 / 0.85 | 73 / 76 / 0.868 |
| Lucknow | 200 m | 592 | 121 | 88 / 92 / 0.851 | 91 / 83 / 0.871 |
| Lucknow | 400 m | 592 | 147 | 117 / 105 / 0.855 | 119 / 109 / 0.862 |
| Lucknow | 600 m | 592 | 250 | 221 / 113 / 0.855 | 227 / 132 / 0.867 |

What helped: dew-point depression at 8 pm and its change since the afternoon, evening cooling, calm wind and moistening. What did not: a deeper gradient-boosted model on its own scored lower (AUC about 0.80-0.83), because there are only about 1,500 training mornings per airport. The final model blends logistic regression (70%) with a shallow boosted model (30%).

An early version accidentally used observations from after 8 pm. That was found and removed before these numbers were produced.

The demo replay (Lucknow, evening of 16 December 2025, outlook 57%; 48 m measured at 5:30 am on 17 December) falls inside the training data, which runs through winter 2025-26: it is **seen in training**. The app says so on screen (a "Seen in training" tag and a note on every fog plan for a day up to 31 March 2026). It shows how the app behaves on a real night; it is **not** evidence of accuracy. The table above is. We did not swap in a night from the current winter (2026-27, the only one the shipped model has not seen), because choosing that night by hand would itself be a selection.

Limits: the model has not been tested away from Delhi and Lucknow airports. An earlier test at Vijayawada airport caught only 3 of 71 fog mornings, so there is no forecast there.

## How long fog lasts (used to propose hold times)

Share of past mornings where visibility below the limit at 7:00 rose above it by each time:

| Airport | Limit | Mornings | +30 min | +60 min | +90 min | +120 min | +150 min | +180 min |
|---|---|---|---|---|---|---|---|---|
| Delhi | 100 m | 152 | 5% | 14% | 25% | 36% | 55% | 70% |
| Delhi | 200 m | 213 | 6% | 16% | 25% | 38% | 50% | 64% |
| Lucknow | 100 m | 202 | 3% | 15% | 24% | 33% | 48% | 66% |
| Lucknow | 200 m | 243 | 5% | 18% | 24% | 35% | 43% | 58% |

So a 30-minute hold rarely helps when fog is below 100 m at 7 am; the app proposes a realistic delay or a late start instead.

## Board photo visibility

Simulation of 200 photos per case with realistic variation: uneven light, camera noise, and up to 15% day-to-day change in each board's clear-day contrast. Boards at 10, 20, 35, 50 and 75 m.

| True visibility | Median estimate | 80% of estimates | Range contains truth | Range reaches below 50 m |
|---|---|---|---|---|
| 25 m | 25 | 23-27 | 83% | 100% |
| 40 m | 40 | 38-40 | 97% | 100% |
| 50 m | 50 | 46-54 | 98% | 95% |
| 60 m | 58 | 56-63 | 58% | 7% |
| 100 m | 101 | 93-108 | 94% | 0% |
| 150 m | 152 | 137-165 | 88% | 0% |
| 300 m | 307 | 262-358 | 86% | 0% |

The decision uses the lower end of the range, so errors lean towards holding. Real-photo testing at dawn is the next step.

## Ice

No public pavement temperature data exists for these roads, so the ice model is not yet validated. Checks so far:

* Terrain shade is computed from 36-direction horizons on the Copernicus GLO-30 elevation model (tested in `test_engine.py`: shade rises through the afternoon). Share of Dhalli-Theog in shade on 17 December: 19% at 9 am, 6% at noon, 30% at 3 pm, 46% at 4 pm. It has not been checked against an independent calculation; an earlier draft of this file said it had, and that was removed.
* Landsat land-surface temperatures near Shimla: shaded road points were about 6 C colder than sunlit ones in the afternoon (correlation with modelled sun about 0.75). This was a one-off check during development; its script is not in the repository, so treat it as indicative.
* Replay of 24 January 2026 (29 cm of snow in the previous 48 h): leaving at 7:00 gives 109 high-caution stretches of 200 m, against 0 between 12:00 and 13:00.

Every estimate carries plus or minus 2 C, and the app never reports a road as clear.

## Trip plans (how hours, windows and the re-check are scored)

The plan adds no new model. It re-uses the engines above for every departure hour and says which one drove each hour.

* **Fog hours.** The evening outlook is a single probability for 5-10 am. For each hour it is multiplied by (1 - share of mornings on which fog had lifted by then), using the lift table above, so later hours can only be lower, never higher. At the 5:30 am re-check, a measured visibility below the limit replaces the forecast. Night hours outside the forecast are shown as caution with the reason "outside the hours the outlook covers", never as 0%.
* **Ice hours.** Each hour is a full journey: high caution if any 200 m stretch is likely icy, caution if any is near freezing. The best departure is then refined to 30 minutes.
* **Snow steps** (3 hours). These compare snow at the pass by arrival, including the last 48 hours, with the closure line in early, expected and late scenarios. Snow has no ensemble, so the app shows "share of the closure line" and "scenarios that close the pass" rather than a probability.
* **Windows** are ranked by whether they fit the deadline first, then by risk. A low-risk window that misses the 07:45 arrival is not useful to a school, so it is shown with "misses your deadline".
* **What changed.** The re-check is compared with the latest earlier plan for the same trip within 24 hours. A test reloads both plans in any order and checks the banner survives.

## Map zones and playback thresholds (judgement, not measured)

The map draws zones on the road for the selected departure, and the playback walks the road stretch by stretch at the minute the vehicle reaches each 200 m stretch. Two of the zones come from the models above; the rest come from road geometry with thresholds that are **our judgement, not measured**. They come from common road-design rules of thumb, not from crash data for these roads, and they have not been validated.

| Zone | Rule | Source of the threshold |
|---|---|---|
| Danger | The stretch is scored "likely icy" (ice) or the hour is "avoid" (fog, snow closure) | The models above |
| Skid | Predicted surface at or below 0 °C and the weather has water (recent rain, snow or frost) | The ice model; 0 °C is physics, the water rule is the ice model's own |
| Sharp bend | Radius under 50 m, from the circle through three points 50 m apart on the road line | Judgement |
| Steep | Grade over 7%, over about 200 m of the 30 m elevation model | Judgement |
| Deep corner | Sharp bend that is in terrain shade for at least 70% of daylight on the plan day | Judgement |
| Shaded and cold | Not in sun at arrival and surface within 2.5 °C of freezing (the ice model's ±2 °C band plus the 0.5 °C margin) | The ice model's error band |
| Speed hints | 15 km/h skid, 20 sharp bend or fog, 25 shaded and cold, 30 steep | Judgement; a prompt to slow down, not a limit |

On the 24 Jan 2026 replay, leaving at 7:00 puts all 109 stretches in danger and skid zones. Leaving at 12:30 puts none in danger; 60 stretches are still slow zones because of bends and grades, which do not change with the hour.

The white tone above 2,500 m on mountain maps is illustrative. It is not observed snow cover.


## Ways to go: the Winter Risk Index (judgement, not measured)

`index = 100 × (1 − e^(−1.5 × (exposure × mode factor + addon)))`, where `exposure` is the engine's own score for that departure hour (the same 0–1 score behind the hour strip). Higher means more exposure to the winter hazards on that route at that time. It is not a crash probability, and it is not validated against crashes. The curve never reaches 100, so a two-wheeler always scores above a car in the same hour; an earlier version capped at 100, which made them tie in the worst hours. The constant 1.5 is judgement: a car at the worst hour (exposure 1) scores 78.

| Mode | Factor | Why (judgement) |
|---|---|---|
| Train | 0.15 | almost no road exposure; only the trips to and from the stations |
| State bus | 0.8 | professional driver, larger vehicle, same road and hour |
| Own car | 1.0 | the reference |
| Two-wheeler | 1.5 | rider exposed to cold, wet and low visibility; +0.15 in the dark or with a fog chance of 30% or more |

Timetables (`backend/data/timetables.json`) carry a source and a check date. Only the Gatimaan Express (12050, Hazrat Nizamuddin 08:10 to Agra Cantt 09:50) has listed times, taken from aggregator listings of the Indian Railways schedule; running days should be checked on NTES. No official HRTC or UPSRTC timetable could be found for these routes, so bus options use the departure the user picks and are marked "Times not verified". Two-wheelers are not offered on the Yamuna Expressway because whether they may use it was not checked.

## Delhi to Agra: fog confidence capped

The fog model is trained at Delhi airport (VIDP). The median point of the Yamuna Expressway route is about 113 km from it, so every fog card for this trip has confidence "low" (rule: over 50 km from the trained airport). Lighting comes only from OSM `lit` tags: 99% of the expressway has none, so the app shows lighting as unknown, never as unlit or lit.
