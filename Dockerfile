FROM python:3.12-slim
WORKDIR /app
COPY requirements-web.txt ./
RUN python -m pip --isolated --disable-pip-version-check --no-cache-dir install --only-binary=:all: -r requirements-web.txt
COPY home_iot/ ./home_iot/
RUN mkdir -p /data && chown 65534:65534 /data
USER 65534:65534
CMD ["python", "-B", "-m", "home_iot.collector"]
