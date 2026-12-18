FROM python:3.12-slim
WORKDIR /app
COPY python/bus_schedule.py python/bus_schedule.py
COPY data/demo-schedule.json data/demo-schedule.json
USER 10001:10001
ENTRYPOINT ["python", "python/bus_schedule.py"]
CMD ["--help"]
