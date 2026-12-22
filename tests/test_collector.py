import functools
import json
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from contextlib import closing, contextmanager
from datetime import datetime, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from itertools import count
from pathlib import Path
from urllib.request import urlopen

from home_iot.collector import collect
from home_iot.storage import initialize, record
from simulator.server import SampleHandler, StepSampleHandler, live_sample


@contextmanager
def serve(handler):
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()


class CollectorTest(unittest.TestCase):
    def test_live_samples_stay_in_range_and_change_gradually(self):
        limits = {"temperature_c": (18, 26, 0.7), "humidity_pct": (35, 65, 1.7),
                  "pressure_hpa": (995, 1025, 0.4)}
        previous = None
        for cycle in range(1, 3601):
            sample = live_sample(cycle)
            for key, (low, high, max_change) in limits.items():
                self.assertTrue(low <= sample[key] <= high, (cycle, key, sample[key]))
                if previous is not None:
                    self.assertLessEqual(round(abs(sample[key] - previous[key]), 1), max_change)
            previous = sample

        class FreshSimulator(SampleHandler):
            cycles = count(1)

        with serve(FreshSimulator) as url:
            samples = []
            for _ in range(10):
                with urlopen(url + "/sample", timeout=3) as response:
                    samples.append(json.load(response))
            for key in limits:
                self.assertGreater(len({sample[key] for sample in samples}), 1)

    def test_one_then_nine_cycles_in_same_database(self):
        class FreshSimulator(StepSampleHandler):
            cycles = count(1)

        with tempfile.TemporaryDirectory() as directory, serve(FreshSimulator) as url:
            path = Path(directory) / "test.sqlite3"
            command = [sys.executable, "-B", "-m", "home_iot.collector", "--database", str(path),
                       "--source", url + "/sample", "--interval", "0.02", "--cycles"]
            subprocess.run([*command, "1"], check=True, timeout=10)
            with closing(sqlite3.connect(path)) as db:
                self.assertEqual(db.execute("SELECT count(*) FROM attempts").fetchone(), (1,))
                self.assertEqual(db.execute("SELECT count(*) FROM measurements").fetchone(), (1,))
                subprocess.run([*command, "9"], check=True, timeout=10)
                self.assertEqual(db.execute("SELECT count(*) FROM attempts").fetchone(), (10,))
                rows = db.execute(
                    """SELECT a.station_id, a.outcome, a.collected_at, m.collected_at,
                              m.temperature_c, m.humidity_pct, m.pressure_hpa
                       FROM measurements m JOIN attempts a ON a.id = m.attempt_id ORDER BY a.id"""
                ).fetchall()
                self.assertEqual(len(rows), 10)
                for row, temperature in zip(rows, [20] * 5 + [22] * 5):
                    self.assertEqual(row[0:2], ("desk", "ok"))
                    self.assertEqual(row[2], row[3])
                    self.assertEqual(datetime.fromisoformat(row[2]).utcoffset(), timedelta(0))
                    self.assertEqual(row[4:], (temperature, 45, 1013))

    def test_errors_do_not_create_measurements_and_next_good_response_recovers(self):
        with tempfile.TemporaryDirectory() as directory, closing(sqlite3.connect(":memory:")) as db:
            initialize(db)
            handler = functools.partial(SimpleHTTPRequestHandler, directory=directory)
            path = Path(directory) / "sample"
            with serve(handler) as url:
                source = url + "/sample"
                collect(db, source)  # The file does not exist yet.
                path.write_text("broken JSON")
                collect(db, source)
                for sample in ({}, {"temperature_c": 20, "pressure_hpa": 1013},
                               {"temperature_c": 22, "humidity_pct": 45, "pressure_hpa": 1013}):
                    path.write_text(json.dumps(sample))
                    collect(db, source)
            collect(db, source)  # The source has stopped.
            self.assertEqual(
                db.execute("SELECT reason, missing_fields FROM attempts ORDER BY id").fetchall(),
                [("http_404", None), ("invalid_json", None),
                 ("no_readings", "temperature_c,humidity_pct,pressure_hpa"),
                 ("missing_fields", "humidity_pct"), (None, None), ("connection_error", None)],
            )
            self.assertEqual(db.execute("SELECT attempt_id FROM measurements").fetchall(), [(5,)])

    def test_failed_measurement_insert_rolls_back_attempt(self):
        with closing(sqlite3.connect(":memory:")) as db:
            initialize(db)
            with self.assertRaises(sqlite3.IntegrityError):
                record(db, "desk", "2026-01-01T00:00:00+00:00", (20, None, 1013))
            self.assertEqual(db.execute("SELECT count(*) FROM attempts").fetchone(), (0,))
