import json
from urllib.request import urlopen


def check_step():
    for cycle, temperature in enumerate([20] * 5 + [22] * 5, start=1):
        with urlopen("http://127.0.0.1:8081/health", timeout=3) as response:
            if response.status != 200:
                raise SystemExit(f"Health check failed before sample {cycle}")
        with urlopen("http://127.0.0.1:8081/sample", timeout=3) as response:
            sample = json.load(response)
        expected = {"temperature_c": temperature, "humidity_pct": 45, "pressure_hpa": 1013}
        if sample != expected:
            raise SystemExit(f"Sample {cycle}: expected {expected}, got {sample}")
        print(f"{cycle:2}  {sample['temperature_c']} °C  {sample['humidity_pct']} %  {sample['pressure_hpa']} hPa")


if __name__ == "__main__":
    check_step()
