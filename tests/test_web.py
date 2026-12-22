import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from datetime import UTC, datetime, timedelta
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urljoin
from urllib.request import urlopen

from home_iot.storage import initialize, record


class WebTest(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(directory) / "test.sqlite3"
        # Hand the bound port to Uvicorn so parallel tests cannot claim it first.
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen()
            port = listener.getsockname()[1]
            self.url = f"http://127.0.0.1:{port}/stations/desk/"
            self.server = subprocess.Popen(
                [sys.executable, "-B", "-m", "uvicorn", "home_iot.web:app",
                 "--fd", str(listener.fileno()), "--log-level", "warning"],
                pass_fds=(listener.fileno(),),
                env={**os.environ, "WEB_DB": str(self.path)},
            )
        self.addCleanup(self.stop_server)

    def stop_server(self):
        self.server.terminate()
        self.server.wait(timeout=10)

    def get(self, suffix):
        with urlopen(self.url + suffix, timeout=10) as response:
            return json.load(response)

    def test_dashboard_and_its_assets_are_served_locally(self):
        assets = []

        class Assets(HTMLParser):
            def handle_starttag(self, tag, attrs):
                attrs = dict(attrs)
                if tag == "script":
                    assets.append(attrs["src"])
                if tag == "link" and attrs.get("rel") == "stylesheet":
                    assets.append(attrs["href"])

        with urlopen(urljoin(self.url, "/"), timeout=10) as response:
            self.assertEqual(response.headers.get_content_type(), "text/html")
            page = response.read().decode()
        self.assertIn('lang="ru"', page)
        Assets().feed(page)
        self.assertIn("/static/vendor/chart-4.5.1.umd.min.js", assets)
        for asset in [*assets, "/static/chart-data.mjs", "/static/dashboard-locale.mjs"]:
            with self.subTest(asset=asset):
                self.assertTrue(asset.startswith("/static/"))
                with urlopen(urljoin(self.url, asset), timeout=10) as response:
                    if asset.endswith((".js", ".mjs")):
                        self.assertIn(response.headers.get_content_type(), ("text/javascript", "application/javascript"))
                    self.assertTrue(response.read())

    def test_live_data_on_initially_empty_volume(self):
        self.assertIsNone(self.get("latest"))
        self.assertEqual(self.get("history"), [])
        self.assertFalse(self.path.exists())
        now = datetime.now(UTC)
        with closing(sqlite3.connect(self.path)) as db:
            initialize(db)
            self.assertIsNone(self.get("latest"))
            for cycle in range(10):
                timestamp = (now - timedelta(seconds=10 - cycle)).isoformat(timespec="microseconds")
                record(db, "desk", timestamp, (20 if cycle < 5 else 22, 45, 1013))
            record(db, "desk", now.isoformat(), None, "connection_error")
            record(db, "other", now.isoformat(), (55, 75, 1000))
            db.row_factory = sqlite3.Row
            expected = [dict(row) for row in db.execute(
                """SELECT m.collected_at, temperature_c, humidity_pct, pressure_hpa
                   FROM measurements m JOIN attempts a ON m.attempt_id = a.id
                   WHERE a.station_id = 'desk' ORDER BY m.attempt_id"""
            )]
        self.assertEqual(self.get("latest"), expected[-1])
        self.assertEqual(self.get("history?period=1h"), expected)
        self.assertEqual(self.get("history?period=24h"), expected)

    def test_windows_are_ordered_by_time(self):
        now = datetime.now(UTC)
        with closing(sqlite3.connect(self.path)) as db:
            initialize(db)
            for age in (0.5, 25, 2):
                ts = (now - timedelta(hours=age)).isoformat(timespec="microseconds")
                record(db, "desk", ts, (age, 45, 1013))
        self.assertEqual([r["temperature_c"] for r in self.get("history?period=1h")], [0.5])
        self.assertEqual([r["temperature_c"] for r in self.get("history?period=24h")], [2, 0.5])
        self.assertEqual(self.get("latest")["temperature_c"], 0.5)
        with self.assertRaises(HTTPError) as error:
            self.get("history?period=7d")
        self.assertEqual(error.exception.code, 422)
        error.exception.close()

    def test_corrupt_database_returns_service_unavailable(self):
        self.path.write_bytes(b"Invalid SQLite file")
        for endpoint in ("latest", "history?period=1h"):
            with self.subTest(endpoint=endpoint), self.assertRaises(HTTPError) as error:
                self.get(endpoint)
            self.assertEqual(error.exception.code, 503)
            error.exception.close()
