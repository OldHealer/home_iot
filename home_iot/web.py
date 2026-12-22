"""Read the desk station's saved measurements over HTTP."""

import os
import sqlite3
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel


app = FastAPI(title="Home IoT")
STATIC_DIR = Path(__file__).with_name("static")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/", include_in_schema=False)
def dashboard():
    return FileResponse(STATIC_DIR / "index.html", headers={"Cache-Control": "no-cache"})


class Measurement(BaseModel):
    collected_at: str
    temperature_c: float
    humidity_pct: float
    pressure_hpa: float


SELECT_MEASUREMENTS = """
    SELECT m.collected_at, m.temperature_c, m.humidity_pct, m.pressure_hpa
    FROM measurements AS m JOIN attempts AS a ON a.id = m.attempt_id
    WHERE a.station_id = 'desk' AND a.outcome = 'ok'
"""


def read_measurements(query, parameters=()):
    path = Path(os.getenv("WEB_DB", "home-iot.sqlite3")).absolute()
    try:
        try:
            path.stat()
        except FileNotFoundError:
            # A fresh volume can be served before the collector creates its file.
            if path.parent.is_dir():
                return []
            raise
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=1)) as db:
            db.row_factory = sqlite3.Row
            db.execute("BEGIN")
            if db.execute("SELECT 1 FROM sqlite_schema WHERE type = 'table' LIMIT 1").fetchone() is None:
                return []
            return [dict(row) for row in db.execute(query, parameters)]
    except (OSError, sqlite3.Error) as error:
        raise HTTPException(503, "Measurement database unavailable") from error


@app.get("/stations/desk/latest", response_model=Measurement | None)
def latest():
    rows = read_measurements(SELECT_MEASUREMENTS + " ORDER BY m.collected_at DESC, m.attempt_id DESC LIMIT 1")
    return rows[0] if rows else None


@app.get("/stations/desk/history", response_model=list[Measurement])
def history(period: Literal["1h", "24h"] = "1h"):
    now = datetime.now(UTC)
    start = now - timedelta(hours=1 if period == "1h" else 24)
    return read_measurements(
        SELECT_MEASUREMENTS + " AND m.collected_at BETWEEN ? AND ? ORDER BY m.collected_at, m.attempt_id",
        (start.isoformat(timespec="microseconds"), now.isoformat(timespec="microseconds")),
    )
