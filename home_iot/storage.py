import sqlite3


def initialize(db: sqlite3.Connection) -> None:
    db.execute("PRAGMA foreign_keys = ON")
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS attempts (
            id INTEGER PRIMARY KEY,
            station_id TEXT NOT NULL,
            collected_at TEXT NOT NULL,
            outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'error')),
            reason TEXT,
            missing_fields TEXT
        );
        CREATE TABLE IF NOT EXISTS measurements (
            attempt_id INTEGER PRIMARY KEY REFERENCES attempts(id),
            collected_at TEXT NOT NULL,
            temperature_c REAL NOT NULL,
            humidity_pct REAL NOT NULL,
            pressure_hpa REAL NOT NULL
        );
        """
    )


def record(db, station_id, collected_at, values, reason=None, missing_fields=()):
    outcome = "error" if reason else "ok"
    with db:
        attempt = db.execute(
            """INSERT INTO attempts (station_id, collected_at, outcome, reason, missing_fields)
               VALUES (?, ?, ?, ?, ?)""",
            (station_id, collected_at, outcome, reason, ",".join(missing_fields) or None),
        )
        if values is not None:
            db.execute(
                """INSERT INTO measurements
                   (attempt_id, collected_at, temperature_c, humidity_pct, pressure_hpa)
                   VALUES (?, ?, ?, ?, ?)""",
                (attempt.lastrowid, collected_at, *values),
            )
