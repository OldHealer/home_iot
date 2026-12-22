FROM python:3.12-slim
WORKDIR /app
COPY server.py check_step.py ./
USER 65534:65534
CMD ["python", "server.py", "--bind", "0.0.0.0"]
