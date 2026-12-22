"""Poll one station and persist each completed attempt."""

import argparse
import json
import math
import os
import sqlite3
import sys
import time
from contextlib import closing
from datetime import UTC, datetime
from http.client import HTTPException
from itertools import count
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

from .storage import initialize, record


FIELDS = ("temperature_c", "humidity_pct", "pressure_hpa")


class SampleError(Exception):
    def __init__(self, reason, missing_fields=()):
        super().__init__(reason)
        self.missing_fields = missing_fields


def read_sample(source):
    try:
        with urlopen(source, timeout=5) as response:
            sample = json.load(response)
    except HTTPError as error:
        error.close()
        raise SampleError(f"http_{error.code}") from error
    except URLError as error:
        reason = "timeout" if isinstance(error.reason, TimeoutError) else "connection_error"
        raise SampleError(reason) from error
    except TimeoutError as error:
        raise SampleError("timeout") from error
    except (ConnectionError, HTTPException) as error:
        raise SampleError("connection_error") from error
    except ValueError as error:
        raise SampleError("invalid_json") from error

    if not isinstance(sample, dict):
        raise SampleError("invalid_payload")
    missing = [field for field in FIELDS if sample.get(field) is None]
    if missing:
        reason = "no_readings" if len(missing) == len(FIELDS) else "missing_fields"
        raise SampleError(reason, missing)
    values = []
    for field in FIELDS:
        value = sample[field]
        if type(value) not in (int, float) or not -sys.float_info.max <= value <= sys.float_info.max:
            raise SampleError(f"invalid_value:{field}")
        values.append(float(value))
    return values


def collect(db, source):
    values, reason, missing = None, None, ()
    try:
        values = read_sample(source)
    except SampleError as error:
        reason, missing = str(error), error.missing_fields
    collected_at = datetime.now(UTC).isoformat(timespec="microseconds")
    record(db, "desk", collected_at, values, reason, missing)
    print(collected_at, "desk", reason or "ok", *missing, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", default=os.getenv("COLLECTOR_URL", "http://127.0.0.1:8081/sample"))
    parser.add_argument("--database", default=os.getenv("COLLECTOR_DB", "home-iot.sqlite3"))
    parser.add_argument("--cycles", type=int, help="stop after this many completed attempts")
    parser.add_argument("--interval", type=float, default=30, help="seconds between poll starts")
    args = parser.parse_args()
    if args.cycles is not None and args.cycles < 1:
        parser.error("--cycles must be positive")
    if not math.isfinite(args.interval) or args.interval <= 0:
        parser.error("--interval must be positive and finite")
    if not args.source.startswith(("http://", "https://")):
        parser.error("--source must be an HTTP or HTTPS URL")

    with closing(sqlite3.connect(args.database)) as db:
        initialize(db)
        try:
            for cycle in count(1):
                started = time.monotonic()
                collect(db, args.source)
                if cycle == args.cycles:
                    break
                time.sleep(max(0, args.interval - (time.monotonic() - started)))
        except KeyboardInterrupt:
            print("\nCollector stopped.")


if __name__ == "__main__":
    main()
