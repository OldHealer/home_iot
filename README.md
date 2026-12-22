# Home IoT

A one-room climate monitor for the home network. This project follows a measurement from a physical sensor to a chart on a phone. It is a hands-on way to connect Python backend development with wiring and home automation.

## Project status

The simulator, collector, SQLite database and FastAPI service run end to end. A fresh simulator serves 20 °C for the first five requests to `/sample` and 22 °C from the sixth onward. Relative humidity stays at 45 % and pressure at 1013 hPa. The dashboard at `/` shows the last complete reading and three charts for the past hour or day. [Architecture and diagram (in Russian)](docs/architecture.md)

## Try the simulator

From the repository root, start the simulator with Python 3:

```bash
python3 -B simulator/server.py
```

In a second terminal at the same location, run:

```bash
python3 -B simulator/check_step.py
```

The check prints ten readings and exits with an error if any value differs. It also requests `/health` between readings. Restart the server to repeat the sequence from the beginning. The Compose service is named `simulator` and uses the `sim` profile.

## Record the step in SQLite

Start a fresh simulator in the first terminal. In the second, use Python 3.12 and a fresh database for each experiment:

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

## Read the saved measurements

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

## Data flow

1. An ESP32 running ESPHome reads temperature, relative humidity, and air pressure and exposes them over HTTP on the local network.
2. A Python collector polls the station about every 30 seconds. It records each attempt in SQLite and saves a climate reading when all three values are available. The attempt history makes it possible to spot a sensor that drops readings with increasing frequency.
3. FastAPI serves the latest reading and the last hour or day of history. A phone browser plots the three series and marks readings as stale after 75 seconds.

Compose defines separate collector and web services sharing the SQLite volume. The web service mounts it read-only.
