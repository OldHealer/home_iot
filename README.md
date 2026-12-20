# Home IoT

A one-room climate monitor for the home network. This project follows a measurement from a physical sensor to a chart on a phone. It is a hands-on way to connect Python backend development with wiring and home automation.

## Project status

The architecture is documented. The repository does not yet contain a runnable application. The next milestone is a hardware-free experiment: feed a known temperature change through an HTTP simulator, record it in SQLite, and see the step on the chart. Stopping and restarting the simulator should leave a visible gap and then resume the series. [Architecture and diagram (in Russian)](docs/architecture.md)

## Planned data flow

1. An ESP32 running ESPHome reads temperature, relative humidity, and air pressure and exposes them over HTTP on the local network.
2. A Python collector polls the station about every 30 seconds. It records each attempt in SQLite and saves a climate reading when all three values are available. The attempt history makes it possible to spot a sensor that drops readings with increasing frequency.
3. FastAPI serves the latest reading and the last hour or day of history. A phone browser plots the three series and marks readings as stale after 75 seconds.

Docker Compose will run the collector and web app as separate services sharing a local SQLite volume. Closing the page or restarting the web app should leave collection running.
