package ru.serpukhov.bus;

import static ru.serpukhov.bus.Model.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

interface JourneySearch {
    List<Journey> find(Snapshot snapshot, Map<String, Event> events, LocalDate serviceDate, String from,
                       String to, LocalDateTime earliest, LocalDateTime end);
}

final class ScheduledJourneySearch implements JourneySearch {
    @Override
    public List<Journey> find(Snapshot snapshot, Map<String, Event> events, LocalDate serviceDate,
                              String from, String to, LocalDateTime earliest, LocalDateTime end) {
        List<Journey> result = new ArrayList<>();
        if (snapshot == null) {
            return result;
        }
        for (Trip trip : snapshot.trips()) {
            if (!trip.runsOn(serviceDate)) {
                continue;
            }
            Event event = events.getOrDefault(trip.code(), Event.EMPTY);
            int alightIndex = -1;
            List<Call> calls = trip.calls();
            // Going backward keeps the closest eligible arrival after each boarding point.
            for (int i = calls.size() - 1; i >= 0; i--) {
                Call call = calls.get(i);
                if (i < calls.size() - 1 && call.stop().equals(from) && (to == null || alightIndex >= 0)) {
                    Call alight = calls.get(to == null ? calls.size() - 1 : alightIndex);
                    LocalDateTime boardTime = time(serviceDate, call.minute());
                    LocalDateTime effectiveBoard = i == 0 && event.departure() != null ? event.departure() : boardTime;
                    if (!effectiveBoard.isBefore(earliest) && effectiveBoard.isBefore(end)) {
                        result.add(new Journey(trip.route(), trip.headsign(), snapshot.stops().get(from).name(),
                            snapshot.stops().get(alight.stop()).name(), boardTime, time(serviceDate, alight.minute()),
                            deviation(trip.first(serviceDate), event.departure()),
                            event.outcome() == null ? null : event.outcome().name()));
                    }
                }
                if (call.stop().equals(to)) {
                    alightIndex = i;
                }
            }
        }
        result.sort(Comparator.comparing(Journey::board).thenComparing(Journey::alight).thenComparing(Journey::route));
        return result;
    }
}
