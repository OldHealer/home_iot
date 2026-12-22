import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import count


class SampleHandler(BaseHTTPRequestHandler):
    cycles = count(1)

    def do_GET(self):
        if self.path == "/health":
            payload = {"status": "ok"}
        elif self.path == "/sample":
            cycle = next(self.cycles)
            payload = {
                "temperature_c": 20 if cycle <= 5 else 22,
                "humidity_pct": 45,
                "pressure_hpa": 1013,
            }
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--bind", default="127.0.0.1")
    args = parser.parse_args()
    with ThreadingHTTPServer((args.bind, 8081), SampleHandler) as server:
        print(f"Simulator listening on http://{args.bind}:{server.server_port} (Ctrl+C to stop)", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nSimulator stopped.")
