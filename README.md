# Winter Safe

**A travel plan for your own road in fog, ice and snow.** Every hour of the trip is scored with its reason. The plan shows the best windows, the stretches to watch and the latest time to start back. It drafts a message that a person approves before it is sent, re-checks at 5:30 am and has an SOS mode.

The lever is **time, not route**. Winter Safe does no routing, traffic or turn-by-turn navigation: your map app finds the road, and Winter Safe tells you when to be on it .

| | |
|---|---|
| **Live demo** | https://main.d2dgfvrljuexjl.amplifyapp.com/?demo=1 (ten-step story bar, replayed real days) |
| **Video** | https://youtu.be/ykfwTtX3XDg (2:54, English captions) |
| **AWS services used** | AWS Amplify Hosting · Amazon API Gateway (HTTP API) · AWS Lambda (container image, Amazon ECR) · Amazon DynamoDB · Amazon SNS · Amazon EventBridge Scheduler · Amazon Bedrock (Nova Lite) · Amazon Polly (demo video voice) · AWS Budgets · Terrain Tiles on AWS Open Data. Deployed with AWS SAM from GitHub Actions (OIDC role, no stored keys). |
| **AI tools** | Claude and Claude Code to build it (see [AI tools](#ai-tools-used-to-build-this)); Amazon Bedrock inside the product, only to read the traveller's words and word messages |
| **Limits** | [Limits](#limits-what-it-cannot-do) · [Considered, not finished](#considered-not-finished) |

## The problem

* **Crashes in fog or mist killed 14,617 people in India in 2023, about 40 a day, from 34,266 crashes** (Ministry of Road Transport and Highways, *Road Accidents in India 2023*, Table 3.8, printed page 48). Uttar Pradesh alone had 4,408 of those deaths (Annexure 25, page 163). MoRTH records the weather at the time of a crash, not its cause. The excerpt and page images are in [docs/sources/morth-2023-weather.md](docs/sources/morth-2023-weather.md).
* Etah, Uttar Pradesh, January 2017: a school bus crashed in dense fog and children died.
* Every winter night, someone decides whether other people travel tomorrow:

| Who decides | Decision | Hazard | Deadline |
|---|---|---|---|
| School transport head, Lucknow | Run the 07:45 buses, delay them, or hold them | Fog on the route | 8 pm, re-checked at 5:30 am |
| A family driving Dhalli to Theog (Shimla) | When to leave, and when to start back | Ice on shaded bends | Before departure |
| ASHA worker, Gurez valley | Move a pregnant woman to hospital now or later | Snow closing Razdan Pass | Before the closure |

People usually decide by looking out of the window, by a fixed rule, or not at all until it is too late.

## What the app does

| Screen | What you get |
|---|---|
| **Plan** (hero) | The road on a map, coloured per 200 m stretch, and a 24-hour strip below it. Drag the strip (or use the arrow keys) and the road recolours for that departure hour. Letting go near a good window snaps to its best hour. |
| 3D winter map and playback | Mountain trips open tilted over real terrain (Terrain Tiles on AWS Open Data) with hillshade and haze that follows the hour's weather; a 2D switch is always there, and the flat map is used when the device has no WebGL. Zones are drawn on the road: danger, slow, skid, fog and deep corners, each with an icon and label. **Play the drive** moves a vehicle along the road at the chosen departure, with the clock and a caption per stretch ("km 1.2: steep (8% grade), in shade, road about -5 °C, ice likely"). **Compare two departures** shows them side by side on one clock. Zone thresholds are labelled "judgement, not measured" (see docs/ACCURACY.md). |
| Home: winter terrain and Winter now | The opening flies slowly over the Himalaya above Shimla (relief from Terrain Tiles on AWS; still with reduced motion). The three sourced numbers count up. **Winter now** shows where the weather model expects fog (visibility under 1 km) or snow over north India on a 1.5° grid, archived for the demo and shared for an hour live; tap Lucknow, Shimla or Gurez to open its trip. It is model output, not observations: on the Lucknow replay morning the model said about 4 km while the airport measured 48 m. |
| More scenarios | **Delhi to Agra at dawn** on the Yamuna Expressway: fog from the Delhi airport model, with confidence capped at low because most of the road is over 100 km from the airport; road type and lighting from OpenStreetMap only (divided on all of it, lighting untagged on 99%, so shown as unknown). **Manali to the Atal Tunnel approach** on the real OSM road (18.5 km, 1,880–2,730 m), with the cited black-ice pile-up at Dhundi (The Tribune, Feb 2022). **Lucknow route 5**: a second bus from the same school, so the plan shows the fleet. |
| Ask Winter Safe | Above the map, the traveller writes their situation in their own words, in English or Hindi ("on my scooter with my daughter, can leave after 8:00"). The app shows what it understood (way of travel, who is with them, earliest start, latest arrival) and the departure and way to go with the lowest Winter Risk Index in that window, the highest one to avoid, and care notes for a child, elderly person, pregnant traveller or patient. **The engine chooses, not the AI.** Amazon Bedrock may read the words, but only answers that fit a fixed schema are kept, and a keyword parser does the job when AI is off. Bedrock may also word the answer: any number not already in the result, or a banned word, sends it back to the template. |
| Weather on the map | The map carries the selected hour's weather: heavy snow falls when snowfall is forecast, fog banks drift across fog mornings, the edges frost when the road or air is at or below 0 °C, and a cold glare sweeps the map when ice is likely. On a normal winter hour a few flakes drift. A chip names the mood ("Black ice likely", "Thick fog"). It follows the Effects switch, reduced motion and SOS. |
| Ice detail | On mountain roads the road colour follows the predicted surface temperature (yellow near 0 °C, red below, purple far below), so even a fully dangerous hour shows where it is worst. The 15 coldest stretches of the drive are pinned with their temperature, neighbouring ones merged into one pin. In 3D, danger and skid stretches stand up as glowing walls, and skid zones shimmer. |
| Ways to go | For the chosen departure: own car, state bus, two-wheeler and, where one exists, the train, each with a **Winter Risk Index** (0–100, higher = more exposure; it never reaches 100, so a two-wheeler always scores above a car in the same hour) and a one-line reason. Train times come from a curated file with its source and check date; bus times could not be verified from an official timetable and say so. Mode factors are labelled "judgement, not measured". |
| Side panel / bottom sheet | Best windows (fit to your deadline first), the trip brief (stretches to watch, plan B, start back by, move by), confidence and limits, then **Approve and send** in Hindi or English, followed by SMS / WhatsApp hand-off and SNS. |
| 5:30 am re-check | "What changed since 8 pm" banner, for example the 57% fog outlook replaced by 48 m measured at the airport, so the proposal changes from warn to hold. |
| Live hazard reports | Anyone on the route can report fog, a skid or a closure. A second report within 1 km and 1 h, or a confirmation, puts a hold card on every trip within 300 m. Reports expire after 2 hours. |
| **SOS** (every screen) | 112 and 108 first (108 first for labour), what to do now, a ready message with your location for SMS or WhatsApp, and nearby hospitals with whether the road to them is cut. |
| Start / arrived | Starting a trip schedules an overdue check. If you have not arrived by then, your contacts get an alert. |
| Experimental: board photo | At the bottom of the home page, outside the trip flow: one photo of marker boards at the school gate measures visibility. Tested only on simulated photos, so it is labelled experimental and is not used by trip plans. |
| **Proof** | The fog back-test, how often fog lifts, the honesty rules, the AWS architecture and the data sources. |

Every screen's own text is in Hindi and English, including the decision log and the experimental photo screen. Text written by the server (card headlines and facts, trip and place names) is still English only. Every number has a tooltip saying where it came from. The app is installable and keeps the last plan, the SOS screen and the phone numbers available offline.

## How a plan is made

```
 trip (road, deadline, people)
        │
        ▼
 for each departure hour ──► fog: evening outlook × historical lift by hour (airport model)
                         ──► ice: arrival time at each 200 m stretch → sun or shade → road surface temperature
                         ──► snow: forecast snow at the pass by arrival vs the closure line (3 scenarios)
                         ──► darkness: sunrise / sunset at the route
        │
        ▼
 hours with level + reasons ──► only hours inside the trip's window are ranked ──► brief + decision card
                              (whole journey: fog every 10 min of the drive; ice on the way up AND the way back)
                              no low-risk hour in the window? say so, list options: change the window, slow down
                              on named stretches, chains, convoy, other road, do not travel (urgent medical: must go)
        │
        ▼
 person approves ──► Bedrock words the message (validated) or the template does ──► SMS / WhatsApp links, SNS
```

* **Fog.** A model trained on 14 winters of airport observations (Delhi VIDP, Lucknow VILK) gives the evening chance that visibility falls below the limit between 5 and 10 am. It blends logistic regression (70%) with gradient boosting (30%) and alerts at 30%. Hours after 7 am are lowered by how often fog has historically lifted by then. At 5:30 am the latest airport observation replaces the forecast.
* **Ice.** Road geometry comes from OpenStreetMap and terrain from Copernicus GLO-30. For each departure, the car's arrival time at each 200 m stretch gives sun or shade. A simplified surface energy balance then estimates road temperature from forecast weather and snow in the last 48 h. The best departure is refined to 30 minutes, and reverse journeys give the latest time to start back.
* **Snow.** Forecast snowfall at the pass by arrival, plus the last 48 h, is compared with a closure line in early, expected and late scenarios (×1.4 / ×1 / ×0.6). The 30 cm line is a placeholder until confirmed with district officials.

## Numbers (with sources)

All from this repository's scripts; details in [docs/ACCURACY.md](docs/ACCURACY.md).

* **Fog back-test** (each of the last 5 winters predicted by a model trained only on earlier winters; alert at 30%, fixed before testing). Fog mornings caught and false alarms, baseline → Winter Safe:
  * Lucknow, below 100 m: caught 73 → 73, false alarms 91 → 76
  * Lucknow, below 200 m: 88 → 91 caught, 92 → 83 false alarms
  * Delhi, below 200 m: 70 → 66 caught, 104 → 90 false alarms
  * Delhi, below 600 m: 223 → 220 caught, 205 → 162 false alarms

  Weak spots: Delhi catches slightly fewer fog mornings than the baseline at every limit, in exchange for fewer false alarms; at Lucknow below 400 m and 600 m false alarms rise.
* **Fog lift:** below 100 m at 7 am, fog lifted within 60 minutes on only 14% (Delhi) and 15% (Lucknow) of mornings. A short hold rarely helps.
* **Shade on Dhalli–Theog, 17 Dec:** 19% of the road at 9 am, 6% at noon, 30% at 3 pm, 46% at 4 pm.
* **Replay of 24 Jan 2026:** leaving at 7:00 crosses 109 high-caution stretches; departures between 12:00 and 13:00 cross none; the best start is 12:30.

## The demo (`?demo=1`)

Open `?demo=1` (live or `http://localhost:5173/?demo=1`). A story bar walks through ten steps, always in the same order and on replayed real days:

1. Landing: the problem, three people, three hazards.
2. Lucknow school bus, 8 pm on 16 Dec 2025: the hour strip, "No low-risk option in your window", and the options in order.
3. 5:30 am re-check: 48 m measured at the airport → hold, with what changed; approve the Hindi message.
4. A fog report on route 3 → hold card for trips within 300 m; the fleet panel shows route 5.
5. Dhalli–Theog in 3D, 24 Jan 2026: drag the strip from 07:00 (109 likely icy stretches) to 12:30.
6. Play the drive and compare 07:00 with 12:30 on one clock.
7. Ways to go: car, bus and two-wheeler with the Winter Risk Index.
8. Ask Winter Safe with a parent's school-bus sentence: the 07:45 deadline still applies.
9. Gurez valley: move synthetic case G-009 by 21 Jan, before Razdan Pass may close; SOS with hospitals.
10. Proof and AWS.

In demo mode the overdue check fires after 1 minute. The demo reads **only bundled archives** (ERA5 weather and airport observations in `backend/data/weather_cache`) and never calls a live API, so a rate limit or an outage cannot break it; a test runs every demo screen with the network blocked.

**Presenter mode and deep links (used to record the video).** Add `&present=1` (`/?demo=1&present=1`) to hide the demo bar, footer, tab bar, scrollbar and floating SOS button. Every shot then opens from a link, with no scrolling:

| Link (after `/?demo=1&present=1`) | Opens |
|---|---|
| `#plan/shimla-theog-day?hour=07:00&focus=map` | the 3D road at 07:00, map made tall (60° tilt, route fitted with 8% padding) |
| `#plan/shimla-theog-day?compare=07:00,12:30&play=1` | both departures side by side, the drive playing |
| `#plan/lko-bus-3?focus=strip` · `&focus=ways` · `&focus=ask` · `&focus=card` · `&focus=report` · `&focus=fleet` | that panel scrolled into view |
| `#plan/gurez-move-g9?sos=1` | the plan with the SOS button shown |
| `#proof?focus=aws` · `#proof?focus=backtest` | the architecture or back-test panel |

## Where AI is used, and where it is not

| Part | AI? | Why |
|---|---|---|
| Fog probability | Machine learning (logistic + gradient boosting) | Learns local fog patterns from 14 winters; back-tested |
| Ice, snow, windows, decisions | No: physics and rules | No labelled ice data exists; decisions must be explainable |
| Board-photo visibility | No: physics fit (Koschmieder) | A measured number with a range beats a guess from a picture |
| Ask Winter Safe | Keyword parser first; Amazon Bedrock may fill gaps | AI may only fill a fixed schema (who, mode, time limits); the trip's own window always applies, the engine picks the options, and the reply is checked like a message |
| Messages | Amazon Bedrock (Nova Lite) | Words the approved card in Hindi, English and other languages. Code rejects any output with a number not in the card or words like "safe", and falls back to a template, which always works |

AI never decides and never invents numbers. A person approves every message, and what is sent is exactly the draft they read.

## AWS architecture

```
 phone / browser ──► AWS Amplify Hosting (web app, PWA; HTTPS + CDN)
        │
        └──────────► API Gateway (HTTP API) ──► Lambda (container: Python, scikit-learn)
                                                  │    ├─► DynamoDB (trips, cards, reports with TTL, journeys)
                                                  │    ├─► Amazon Bedrock (reads the traveller's words, words messages; validated)
                                                  │    └─► SNS (approved messages, overdue alerts)
 EventBridge Scheduler ── 20:15 IST fog outlook + trip plans ──► Lambda
                      ── 05:30 IST re-check ──────────────────► Lambda
                      ── one-shot "overdue" check per trip ───► Lambda (deleted after it runs)
                      ── every 5 min warm-up ─────────────────► Lambda (keeps demo plans built)
 map imagery: Terrain Tiles on AWS (Open Data) · Sentinel-2 cloudless by EOX · OpenFreeMap labels
```

* Container image Lambda, because scikit-learn and pandas exceed the 250 MB zip limit.
* DynamoDB TTL (`expires_at`) removes hazard reports after 2 hours.
* Live forecasts and airport observations are fetched once and shared by every Lambda instance through DynamoDB (forecast: 1 hour, airport: 10 minutes). If Open-Meteo refuses a request, the last copy is served for up to 6 hours, and the plan shows when it was fetched.
* Cost guards: the HTTP API is throttled to 20 requests a second (bursts of 40); Bedrock is called at most 200 times a day (`BedrockDailyCap`), after which messages use the template; an AWS Budget (`MonthlyBudgetUsd`, default 10 USD) emails `AlertEmail` at 50%, 80% and 100% of actual cost and when the month's forecast goes over.
* Hazard reports made in the demo and real ones are kept apart, so a demo trip never reacts to a real report, and a real trip never reacts to one made while trying the demo.
* API responses are gzipped by the function (HTTP APIs do not compress); a trip plan goes from about 18 KB to about 3 KB.
* No SMS is sent by the server: the phone opens `sms:`, `https://wa.me/` and `tel:` links with the message ready.
* Template: [`infra/template.yaml`](infra/template.yaml) (AWS SAM).

## Run it locally (no AWS needed)

```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest -q                     # 49 tests
AI_DISABLED=1 python local_server.py    # API on http://localhost:8000

cd ../frontend
npm install
npm run dev                             # app on http://localhost:5173  (demo: /?demo=1)
```

## Deploy

**Live:** https://main.d2dgfvrljuexjl.amplifyapp.com/?demo=1 · API https://4329osv9z7.execute-api.ap-south-1.amazonaws.com

Every push to `main` runs the tests in GitHub Actions and, if they pass, deploys ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)).
No AWS key is stored in GitHub: the workflow signs in with GitHub's OIDC token to the `winter-safe-github-deploy` role
([infra/github-deploy-role.yaml](infra/github-deploy-role.yaml)), which trusts only runs on `main` of this repository and
can do only what [infra/deployer-policy.json](infra/deployer-policy.json) allows.

From a laptop, the same script:

```bash
aws login --profile winter-safe          # or an IAM user; never commit keys or .env files
AWS_PROFILE=winter-safe bash scripts/deploy.sh      # ALERT_EMAIL=... only on the very first deploy
```

The script runs `sam build` and `sam deploy` (backend: API Gateway, Lambda containers, DynamoDB, SNS, EventBridge
Scheduler, a cost budget), builds the web app against the API, and publishes it.

**Web hosting:** a new AWS account cannot create CloudFront distributions until AWS Support verifies it, so the web app
is on **AWS Amplify Hosting** (HTTPS and a CDN). The template keeps the S3 + CloudFront setup behind `UseCdn=true` for
when the account is verified.

## Rebuild the data

```bash
python scripts/train_fog.py VIDP VILK                 # downloads history, back-tests, trains
python scripts/build_road.py dhalli-theog "Dhalli to Theog (Shimla)" 31.1090 77.2060 31.1200 77.3500
python scripts/build_road.py manali-atal "Manali to Atal Tunnel south portal" 32.2440 77.1890 32.3700 77.1380
python scripts/build_road_features.py yamuna-expressway "Yamuna Expressway (Greater Noida to Agra)" overpass.json
python scripts/build_facilities.py                    # hospitals near each trip, from OpenStreetMap
```

## Limits (what it cannot do)

* **The fog replay is not an out-of-sample test.** The 16 Dec 2025 evening is inside the model's training data, which runs through winter 2025–26. The back-test numbers above are the out-of-sample evidence. The plan screen labels that night "Seen in training".
* **Routes are illustrative.** The two Lucknow bus lines and the Gurez route (Dawar → Razdan → Bandipora) are approximate. Dhalli–Theog and Manali–Dhundi (the Atal Tunnel approach) follow the real road at 200 m resolution. The Yamuna Expressway line comes from OSM.
* **Delhi to Agra fog** is forecast from Delhi airport only; most of the road is far from it, so its confidence is always low.
* **Ways to go:** the Winter Risk Index reuses the engine's hour score; the mode factors (train 0.15, bus 0.8, car 1.0, two-wheeler 1.5, plus 0.15 for riding in the dark or fog) are judgement, not measured. Bus times are not verified; the Gatimaan time comes from aggregator listings of the Indian Railways schedule, checked 19 Dec 2026.
* **Synthetic data:** pregnancy case G-009 and the contacts are synthetic. The 30 cm snow closure line is a placeholder.
* **Ice is not validated** against pavement sensors (none are public for these roads). It is checked against terrain shade and satellite surface temperatures, carries ±2 °C, and never reports a road as clear.
* **Fog** is forecast only near the two trained airports, and it varies along a route. Hours are scored, not certified.
* **Hospitals** come from OpenStreetMap and distances are straight-line. "Reachable" only means no closure or ice signal between you and the hospital on the trip road.
* **Performance:** accessibility, best practices and SEO score 100 in Lighthouse (mobile; best practices is 96 on the plan page, because of a map-tile sizing note). Performance on this development laptop varies between runs (about 70–99 for the same page). It still needs measuring on the deployed site.
* **Base map:** the maps show Sentinel-2 cloudless satellite imagery (a cloud-free mosaic of 2023, about 10 m per pixel, not today's view; non-commercial licence), with labels from OpenFreeMap (open, no key); the 2D fallback uses the OpenStreetMap tile server, which has a fair-use policy. A production deployment would need its own tile provider.
* **Zone thresholds** (sharp bend under 50 m radius, grade over 7%, deep shade, the speed hints) are judgement, not measured, and are not validated against crashes on these roads.
* **Hindi:** the interface, the approved messages and the Ask Winter Safe template are in Hindi. Text the server composes for the plan (trip names, card reasons, the brief, place names) is still English.
* **Bedrock on the live deployment:** the AWS account currently refuses Bedrock calls ("Operation not allowed") until model access is granted, so the live site uses the template fallback for messages and the keyword parser for Ask Winter Safe. Both are the paths the tests cover.
* **Not covered hours:** the fog outlook covers 5 am to noon; other hours on fog trips are shown hatched as "Not covered", get no index and are never recommended.
* It never says conditions are safe. A person decides.

## Considered, not finished

* **CloudFront in front of the API and the web app.** The template has it (`UseCdn`), but new AWS accounts need a support verification before CloudFront can be created; Amplify Hosting serves the app over its own CDN meanwhile.
* **Server text in Hindi.** Card reasons and the brief are composed in English on the server; translating them needs the same number checks as messages.
* **Light theme toggle.** The dark theme was checked for WCAG AA contrast instead.
* **An independent check of terrain shade.** Shade is computed from GLO-30 horizons; it has not been compared with a second calculation.
* **Live bus timetables.** HRTC and UPSRTC times could not be verified, so bus options use the departure you pick and say so.

## Data and credits

OpenStreetMap contributors (ODbL), places along routes via Nominatim · Sentinel-2 cloudless 2023 by EOX (s2maps.eu, CC BY-NC-SA 4.0; contains modified Copernicus Sentinel data 2023) · Copernicus GLO-30 DEM (ESA) · Open-Meteo forecast and ERA5 archive · Iowa Environmental Mesonet METAR archive · aviationweather.gov · MoRTH *Road Accidents in India 2023* · MapLibre GL JS · OpenFreeMap · Terrain Tiles on AWS Open Data (Mapzen/Tilezen) · Leaflet · Fraunces and Inter fonts (SIL OFL).

## AI tools used to build this

* **Claude** (Anthropic): research and design review.
* **Claude Code**: code, tests and documentation, reviewed and committed by the team.
* **Amazon Bedrock**: in the product, to word approved messages (validated, with a template fallback).
* **Amazon Polly** (generative voice Arjun, en-IN): the demo video's voiceover. The video is recorded from the app in presenter mode with `video/tools/record3.mjs` and cut with `video/tools/edit3.py`.

All numbers in this README come from scripts and tests in this repository.
