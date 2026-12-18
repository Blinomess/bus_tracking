"""Процедурная реализация расписания и диспетчерского учёта."""

import argparse
import json
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def service_time(service_date, minute):
    return datetime.combine(service_date, time.min) + timedelta(minutes=minute)


def runs_on(trip, day):
    return bool(trip["days"] & (1 << day.weekday()))


def planned_trips(schedule, day):
    trips = (trip for trip in schedule["trips"] if runs_on(trip, day))
    return sorted(trips, key=lambda trip: (trip["calls"][0]["minute"], trip["route"], trip["code"]))


def as_datetime(value):
    return datetime.fromisoformat(value) if value else None


def departure_deviation(planned, actual):
    if actual is None:
        return None
    actual = actual.replace(second=0, microsecond=0)
    return int((actual - planned).total_seconds() / 60)


def trip_status(planned, event, now):
    if event.get("outcome"):
        return event["outcome"]
    if event.get("arrival"):
        return "COMPLETED"
    if event.get("departure"):
        return "IN_PROGRESS"
    return "AWAITING" if now > planned else "PLANNED"


def direct_journeys(schedule, day, earliest, origin, destination=None, events=None):
    """Ищет посадки на выбранную календарную дату, включая рейсы прошлых суток."""
    names = {stop["code"]: stop["name"] for stop in schedule["stops"]}
    if origin not in names or (destination is not None and destination not in names):
        raise ValueError("Выберите остановку из списка.")
    events = events or {}
    begin = datetime.combine(day, earliest)
    end = service_time(day + timedelta(days=1), 0)
    journeys = []
    for service_day in (day - timedelta(days=1), day):
        for trip in planned_trips(schedule, service_day):
            calls = trip["calls"]
            event = events.get((service_day, trip["code"]), {})
            start_fact = as_datetime(event.get("departure"))
            start_plan = service_time(service_day, calls[0]["minute"])
            next_exit = None
            for index in range(len(calls) - 1, -1, -1):
                call = calls[index]
                if index < len(calls) - 1 and call["stop"] == origin:
                    exit_call = calls[-1] if destination is None else next_exit
                    board = service_time(service_day, call["minute"])
                    eligible_time = start_fact if index == 0 and start_fact else board
                    if exit_call is not None and begin <= eligible_time < end:
                        journeys.append({
                            "route": trip["route"],
                            "headsign": trip["headsign"],
                            "origin": names[origin],
                            "destination": names[exit_call["stop"]],
                            "board": board.isoformat(),
                            "alight": service_time(service_day, exit_call["minute"]).isoformat(),
                            "departureDelta": departure_deviation(start_plan, start_fact),
                            "outcome": event.get("outcome"),
                        })
                if call["stop"] == destination:
                    next_exit = call
    return sorted(journeys, key=lambda item: (item["board"], item["alight"], item["route"]))


def journal(schedule, day, now, events=None):
    names = {stop["code"]: stop["name"] for stop in schedule["stops"]}
    events = events or {}
    rows = []
    for trip in planned_trips(schedule, day):
        origin, destination = trip["calls"][0], trip["calls"][-1]
        first = service_time(day, origin["minute"])
        last = service_time(day, destination["minute"])
        event = events.get((day, trip["code"]), {})
        rows.append({
            "trip": trip["code"],
            "route": trip["route"],
            "headsign": trip["headsign"],
            "origin": names[origin["stop"]],
            "destination": names[destination["stop"]],
            "plannedDeparture": first.isoformat(),
            "plannedArrival": last.isoformat(),
            "departure": event.get("departure"),
            "arrival": event.get("arrival"),
            "departureDelta": departure_deviation(first, as_datetime(event.get("departure"))),
            "arrivalDelta": departure_deviation(last, as_datetime(event.get("arrival"))),
            "status": trip_status(first, event, now),
            "reason": event.get("reason"),
        })
    return {"trips": rows, "summary": summarize(rows)}


def summarize(rows):
    statuses = {
        "PLANNED": "planned", "AWAITING": "awaiting", "IN_PROGRESS": "inProgress",
        "COMPLETED": "completed", "CANCELLED": "cancelled", "INTERRUPTED": "interrupted",
    }
    counts = dict.fromkeys(statuses.values(), 0)
    deviations = ("Early", "OnTime", "Late")
    prefixes = {"departureDelta": "departed", "arrivalDelta": "arrived"}
    counts.update({prefix + label: 0 for prefix in prefixes.values() for label in deviations})
    for row in rows:
        counts[statuses[row["status"]]] += 1
        for key, prefix in prefixes.items():
            delta = row[key]
            if delta is not None:
                direction = (delta > 0) - (delta < 0)
                counts[prefix + deviations[direction + 1]] += 1
    return counts


def moscow_now():
    try:
        return datetime.now(ZoneInfo("Europe/Moscow")).replace(tzinfo=None)
    except ZoneInfoNotFoundError:
        # Standard library zone data may be absent on Windows. Moscow uses UTC+03:00.
        return datetime.utcnow() + timedelta(hours=3)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def read_events(path):
    if path is None:
        return {}
    return {(date.fromisoformat(row["date"]), row["trip"]): row for row in read_json(path)}


def main():
    data_path = Path(__file__).resolve().parent.parent / "data" / "demo-schedule.json"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule", type=Path, default=data_path)
    parser.add_argument("--events", type=Path)
    parser.add_argument("--date", type=date.fromisoformat, default=moscow_now().date())
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("plan")
    search = commands.add_parser("search")
    search.add_argument("--from", dest="origin", required=True, help="Код или точное название остановки")
    search.add_argument("--to", dest="destination", help="Код или точное название остановки")
    search.add_argument("--time", type=time.fromisoformat, required=True)
    log = commands.add_parser("journal")
    log.add_argument("--now", type=datetime.fromisoformat, default=moscow_now())
    args = parser.parse_args()

    try:
        schedule = read_json(args.schedule)
        events = read_events(args.events)
        if args.command == "plan":
            result = planned_trips(schedule, args.date)
        elif args.command == "journal":
            result = journal(schedule, args.date, args.now, events)
        else:
            codes = {stop["name"].casefold(): stop["code"] for stop in schedule["stops"]}
            origin = codes.get(args.origin.casefold(), args.origin)
            destination = codes.get(args.destination.casefold(), args.destination) if args.destination else None
            result = direct_journeys(schedule, args.date, args.time, origin, destination, events)
    except (OSError, ValueError, KeyError) as error:
        parser.error(str(error))
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
