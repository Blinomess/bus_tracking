import json
from datetime import date, datetime, time, timedelta
from pathlib import Path

import pytest

from bus_schedule import direct_journeys, journal, planned_trips

DATA = Path(__file__).resolve().parent.parent / "data"
FIXTURE = json.loads((DATA / "comparison.json").read_text(encoding="utf-8"))
DAY = date.fromisoformat(FIXTURE["date"])
EVENTS = {(DAY, code): item for code, item in FIXTURE["events"].items()}


@pytest.mark.parametrize("scenario", FIXTURE["searches"], ids=lambda item: item["label"])
def test_direct_journeys(scenario):
    date_to_search = DAY + timedelta(days=scenario["offset"])
    result = direct_journeys(FIXTURE["schedule"], date_to_search, time.fromisoformat(scenario["time"]),
                             scenario["from"], scenario["to"], EVENTS)
    assert len(result) == 1
    assert result[0]["board"] == scenario["board"]
    assert result[0]["alight"] == scenario["alight"]


def test_journal():
    result = journal(FIXTURE["schedule"], DAY, datetime.fromisoformat(FIXTURE["now"]), EVENTS)
    assert result["trips"][0]["departureDelta"] == 7
    assert result["trips"][0]["arrivalDelta"] == 0
    assert result["summary"] == FIXTURE["summary"]


def test_schedule_differences_between_days():
    schedule = json.loads((DATA / "demo-schedule.json").read_text(encoding="utf-8"))
    weekday = planned_trips(schedule, DAY)
    saturday = planned_trips(schedule, DAY + timedelta(days=1))
    assert {item["route"] for item in weekday} == {"6", "8", "10", "15"}
    assert len(weekday) > len(saturday)
    assert any(call["minute"] >= 1440 for trip in weekday for call in trip["calls"])
