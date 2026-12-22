# Home IoT · Room climate monitor

Home IoT is an Internet of Things project for monitoring temperature, relative humidity and air pressure in one room. You can run the whole system today with a simulated station and watch the readings change. The next milestone is to wire a climate sensor module to an ESP32 and collect the same three measurements over home Wi-Fi.

![English dashboard showing one hour of simulated room temperature, humidity and air pressure](docs/images/dashboard-en.png)

## From Python to industrial automation

I'm using this project to take my Python work into instrumentation, starting with a question that matters on a production floor: if a temperature chart stays flat, is the temperature steady, or has the instrument stopped reporting? The collector timestamps every poll and records which values were missing or whether the connection failed. The dashboard shows the age of the last complete reading and leaves a gap when measurements are interrupted.

## Run the demo without hardware

From the repository root, start the simulator, collector and web service with Docker Compose:

```bash
docker compose --profile sim up -d --build
```

Open `http://localhost:8000/` and select **EN** for English. The collector polls the simulator every 30 seconds, even with the browser closed. Within a few polls you'll see three lines taking shape. Switch between **Hour** and **Day** to explore the history stored in SQLite.

If port 8000 is already in use and the collector and simulator have started, run `WEB_PORT=8001 docker compose --profile sim up -d --no-deps web` and open `http://localhost:8001/`. Use the same `WEB_PORT` for subsequent Compose starts.

## Planned hardware station

The candidate module combines an **AHT20** for temperature and relative humidity with a **BMP280** for barometric pressure. Both chips would share an **I²C** bus on an **ESP32** development board. The exact board, sensor markings and pin assignments still need to be checked against the delivered hardware.

1. **Wire and configure the station.** After verifying the pinout, connect the module's power, ground, SDA and SCL. Define the board, I²C pins, sensor components, Wi-Fi and local web server in ESPHome YAML, then flash the firmware over USB.
2. **Read the device over Wi-Fi.** ESPHome will expose the sensor readings through its HTTP API. The Python collector on the laptop will initiate the requests and combine the device values into one timestamped sample. Mapping the ESPHome responses to the collector's three fields is part of hardware integration.
3. **Verify the full path.** Compare the values reported by the board with the latest SQLite reading and the chart on a phone. Then disconnect the station and reconnect it to check that failed polls are recorded and fresh readings resume.

The simulator already exercises the path from HTTP through SQLite and FastAPI to the dashboard. [Architecture and diagram (in Russian)](docs/architecture.md)

## Reproduce a known measurement sequence

<details>
<summary>Run the simulator locally, inspect SQLite and query the API</summary>

For the simulator alone, run `python3 -B simulator/server.py` and request `http://127.0.0.1:8081/sample`. In live mode the ranges are 18–26 °C, 35–65 % and 995–1025 hPa. For a repeatable temperature step, start a fresh standalone simulator in step mode:

```bash
python3 -B simulator/server.py --mode step
```

In a second terminal at the same location, run:

```bash
python3 -B simulator/check_step.py
```

The check expects 20 °C for the first five requests and 22 °C for the next five, with 45 % humidity and 1013 hPa throughout. It also requests `/health` between readings. Restart the server to repeat the sequence from the beginning. To select the same mode in Compose, set `SIM_MODE=step` on the Compose command.

### Record the step in SQLite

Start a fresh simulator with `--mode step` in the first terminal. In the second, use Python 3.12 and a fresh database for each experiment:

```bash
db_dir=$(mktemp -d)
db="$db_dir/step2.sqlite3"
python3 -B -m home_iot.collector --database "$db" --cycles 1
python3 -m sqlite3 "$db" 'SELECT collected_at, temperature_c, humidity_pct, pressure_hpa FROM measurements ORDER BY attempt_id'
python3 -B -m home_iot.collector --database "$db" --cycles 9 --interval 1
python3 -m sqlite3 "$db" 'SELECT outcome, count(*) FROM attempts GROUP BY outcome'
python3 -m sqlite3 "$db" 'SELECT attempt_id, temperature_c, humidity_pct, pressure_hpa FROM measurements ORDER BY attempt_id'
```

The first query returns one timestamp in UTC and the values 20, 45 and 1013. The second run appends nine readings to the same database. The final queries show ten successful attempts and the temperature change on row 6. Omitting `--cycles` keeps the collector running. Its normal interval is 30 seconds.

### Read the saved measurements

In the terminal where you set `db` above, start the API with the same database. Initial setup uses a Python 3.12 virtual environment:

```bash
python3 -m venv .venv
.venv/bin/python -m pip --isolated --disable-pip-version-check --no-cache-dir install --only-binary=:all: -r requirements-web.txt
WEB_DB="$db" .venv/bin/python -m uvicorn home_iot.web:app --host 127.0.0.1 --port 8000
```

Open `http://localhost:8000/` to view the room dashboard. It refreshes every ten seconds while the tab is visible. The charts share a time axis fitted to the readings in the selected period. A gap of 75 seconds breaks each line. Chart.js 4.5.1 is served locally and its MIT license is in `home_iot/static/vendor/`.

From another terminal, request the latest full reading and the two history windows:

```bash
curl -fsS http://localhost:8000/stations/desk/latest
curl -fsS 'http://localhost:8000/stations/desk/history?period=1h'
curl -fsS 'http://localhost:8000/stations/desk/history?period=24h'
```

The latest response includes the collector's UTC timestamp. History lists readings from oldest to newest. Before the first measurement, the endpoints return `null` and `[]` respectively. A database read failure returns HTTP 503.

Compose runs the collector and web service as separate processes. They share a SQLite volume that the web service mounts read-only.

</details>
