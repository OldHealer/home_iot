import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import count
from math import sin, tau
from random import uniform


def live_sample(cycle):
    # Periods are in polls; pressure drifts more slowly than room temperature.
    return {
        "temperature_c": round(22 + 3.8 * sin(tau * cycle / 120) + uniform(-0.2, 0.2), 1),
        "humidity_pct": round(50 - 14.5 * sin(tau * cycle / 150) + uniform(-0.5, 0.5), 1),
        "pressure_hpa": round(1010 + 14.9 * sin(tau * cycle / 720) + uniform(-0.1, 0.1), 1),
    }


class SampleHandler(BaseHTTPRequestHandler):
    cycles = count(1)
    sample = staticmethod(live_sample)

    def do_GET(self):
        if self.path == "/health":
            payload = {"status": "ok"}
        elif self.path == "/sample":
            payload = self.sample(next(self.cycles))
        else:
            self.send_error(404)
            return

        body = json.dumps(payload).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


class StepSampleHandler(SampleHandler):
    @staticmethod
    def sample(cycle):
        return {"temperature_c": 20 if cycle <= 5 else 22, "humidity_pct": 45, "pressure_hpa": 1013}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--mode", choices=("live", "step"), default="live")
    args = parser.parse_args()
    handler = StepSampleHandler if args.mode == "step" else SampleHandler
    with ThreadingHTTPServer((args.bind, 8081), handler) as server:
        print(f"Simulator ({args.mode}) listening on http://{args.bind}:{server.server_port} (Ctrl+C to stop)", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nSimulator stopped.")
