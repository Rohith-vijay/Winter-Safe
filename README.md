# Winter Safe

**Go, wait or move: one decision engine for fog, ice and snow.**

Every winter in North India, someone has to make a call before a deadline, based on weather at one particular place:

| Who decides | Decision | Hazard | Deadline |
|---|---|---|---|
| School transport in-charge | Send the buses or hold them | Fog on the route | 6 am |
| Mountain driver or hotel | When to leave | Ice on shaded bends | Before departure |
| Block Medical Officer | Move an expectant mother now or later | Snow closing her road | Before the closure |

They usually decide by looking out of the window, by a fixed rule (Punjab moved three districts to a 10 am school start from 17 Dec 2026 to 15 Jan 2027), or not at all until it is too late. On 17 December 2026 two school buses crashed in fog in Punjab and Haryana. On 24 January 2026, after 29 cm of snow near Shimla, the road surface stayed frozen in the shade for hours.

Winter Safe turns each of these into a **decision card**: a proposal (go, wait, hold or move), the facts behind it, how sure it is, and what it cannot see. **A person always approves**; only then is the message sent to parents, drivers or health workers, in their language.

## How it works

```
 measure          forecast                      decide                 act
 ───────          ────────                      ──────                 ───
 6 am board  ──►  fog: ML model on airport ──►  decision card     ──►  person approves
 photo            observations (evening)        (go/wait/hold/move,    ──► AI words the message
                  ice: terrain shade x          facts, confidence,         (checked: no invented
                  surface energy balance        limits)                    numbers, no "safe")
                  snow: closure day from                               ──► SNS sends it
                  forecast snowfall                                    ──► decision log
```

### Fog (school buses)
* **8 pm outlook.** A model trained on 14 winters of airport observations (Delhi VIDP, Lucknow VILK) estimates the chance that visibility falls below the school's limit between 5 and 10 am. Physics-based inputs: dew-point depression at 8 pm and its afternoon trend, evening cooling, calm wind, moistening, pressure trend, and this morning's fog.
* **6 am measurement.** One phone photo of marker boards at known distances (e.g. 10, 20, 35, 50, 75 m). Fog reduces each board's contrast exponentially with distance (Koschmieder's law); fitting that curve gives visibility **with a range**. Set up once with a clear-day photo.
* **How long to hold.** From history: when fog is this thick at 7 am, how often has it lifted within 30, 60, 90 minutes? (Answer for under 100 m at Delhi: only 14% within an hour, so a "short hold" rarely works.)

### Ice (mountain roads)
* Road geometry from OpenStreetMap; terrain from the Copernicus 30 m elevation model. For every 50 m of road we precompute the horizon in 36 directions, so at request time "is this point in sun?" is one lookup.
* For each departure time, the car's arrival time at each point gives sun or shade; with forecast temperature, dew point, cloud, wind, and rain or snow in the last 48 h, a simplified surface energy balance estimates the **road surface temperature** (±2 °C) and flags high caution or caution.
* Replay any past date with real archived weather.

### Snow (expectant mothers in snowbound villages)
* For each access road, the first day the forecast snowfall at its pass reaches the closure threshold (early, expected and late estimates).
* Cases are ranked by whether their due window overlaps a possible closure, risk and travel time. **A case stays open until arrival is confirmed.**
* All records in this project are synthetic; closure thresholds are placeholders until confirmed with district officials.

## Accuracy (honest numbers)

See [docs/ACCURACY.md](docs/ACCURACY.md). In short:
* **Fog outlook:** each of the last 5 winters is predicted by a model trained only on earlier winters. Across 8 airport-and-limit combinations, AUC improves over a simpler baseline by 0.005 to 0.02 in every case, and false alarms fall in 6 of them (for example, Delhi under 600 m: 205 to 162, catching 220 of 232 fog mornings). Gradient boosting alone did worse; there are only about 1,500 training mornings per airport.
* **Board photo:** in simulations with realistic variation, the estimate stays within about 10% of the true visibility. A 50 m limit was never missed below 50 m. Real-photo testing is still to be done.
* **Ice:** not yet validated against pavement sensors (none are public for these roads). It is checked against satellite surface temperatures (shaded road points about 6 °C colder near Shimla), so it shows ranges and never says a road is clear.

## Where AI is used, and where it is not
| Part | AI? | Why |
|---|---|---|
| Fog probability | Machine learning (logistic + gradient-boosted trees) | Learns local fog patterns from 14 winters of data; back-tested |
| Visibility | No: physics fit | A measured number with an error bar beats a guess from a picture |
| Ice | No: physics model | No labelled ice data exists to train on |
| Messages | Amazon Bedrock (LLM) | Turns the card into a short message in Hindi, Telugu, Urdu, Punjabi or English. Code rejects any output with numbers not in the card, or words like "safe"; falls back to a template |

## AWS architecture
* **API Gateway (HTTP API) → Lambda** (container image: scikit-learn needs more than the 250 MB zip limit)
* **EventBridge Scheduler** runs the 8:15 pm fog outlook for every site
* **DynamoDB** stores sites, board calibrations, readings, cases and the decision log
* **Amazon Bedrock** words messages; **SNS** delivers approved messages
* **S3 + CloudFront** serve the web app
* Template: [`infra/template.yaml`](infra/template.yaml) (AWS SAM)

## Run it locally (no AWS needed)
```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest -q                     # 15 tests
AI_DISABLED=1 python local_server.py    # API on http://localhost:8000

cd ../frontend
npm install
npm run dev                             # app on http://localhost:5173
```

## Deploy
```bash
cd infra
sam build && sam deploy --guided        # needs Docker; asks for AlertEmail
# then build the web app against the API and upload it:
cd ../frontend && VITE_API_URL=<ApiUrl output> npm run build
aws s3 sync dist s3://<SiteBucketName output>
```
Enable access to the Bedrock model in the console (default `apac.amazon.nova-lite-v1:0`, change with the `BedrockModelId` parameter).

## Rebuild the data
```bash
python scripts/train_fog.py VIDP VILK                 # downloads history, back-tests, trains
python scripts/build_road.py dhalli-theog "Dhalli to Theog (Shimla)" 31.1090 77.2060 31.1200 77.3500
```

## What it cannot do
* It does not detect ice or fog along a whole route; it estimates from terrain, forecasts and one measurement point.
* The fog forecast exists only near airports with a trained model. Elsewhere, the board photo still works.
* Snow closure thresholds must come from local officials.
* It never says conditions are safe. A person decides.

## Data and credits
OpenStreetMap contributors (ODbL) · Copernicus GLO-30 DEM (ESA) · Open-Meteo forecast and ERA5 archive · Iowa Environmental Mesonet METAR archive · aviationweather.gov · Leaflet.

## AI tools used to build this
Claude (Anthropic) helped with research, code and documentation. All numbers in this README come from scripts in this repository.
