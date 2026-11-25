FROM python:3.12-slim
WORKDIR /app
COPY python/bus_schedule.py python/bus_schedule.py
COPY data/serpukhov.json data/serpukhov.json
USER 10001:10001
ENTRYPOINT ["python", "python/bus_schedule.py"]
CMD ["--help"]
