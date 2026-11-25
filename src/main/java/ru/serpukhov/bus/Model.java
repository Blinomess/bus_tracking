package ru.serpukhov.bus;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

final class Model {
    private Model() {}

    record Stop(String code, String name, Double latitude, Double longitude) {}
    record Route(String code, String name, String source) {}
    record Call(String stop, int minute) {}
    record Trip(String code, String route, String headsign, int days, List<Call> calls) {
        boolean runsOn(LocalDate date) {
            return (days & (1 << (date.getDayOfWeek().getValue() - 1))) != 0;
        }

        LocalDateTime first(LocalDate date) {
            return time(date, calls.getFirst().minute());
        }

        LocalDateTime last(LocalDate date) {
            return time(date, calls.getLast().minute());
        }
    }

    record Schedule(String label, String source, List<Stop> stops, List<Route> routes, List<Trip> trips) {}
    record Version(long id, LocalDate effectiveFrom, String label, String source, OffsetDateTime importedAt,
                   String importedBy) {}
    record Snapshot(Version version, Map<String, Stop> stops, Map<String, Route> routes, List<Trip> trips) {}
    record Event(LocalDateTime departure, LocalDateTime arrival, Outcome outcome, String reason, int revision) {
        static final Event EMPTY = new Event(null, null, null, null, 0);
    }
    record EventChange(LocalDateTime departure, LocalDateTime arrival, Outcome outcome, String reason,
                       String comment, int revision) {}
    record Audit(String actor, OffsetDateTime time, LocalDateTime departure, LocalDateTime arrival,
                 Outcome outcome, String reason, String comment) {}
    enum Outcome { CANCELLED, INTERRUPTED }

    sealed interface TripStatus permits RunningStatus, DisruptedStatus {
        String code();
    }

    enum RunningStatus implements TripStatus {
        PLANNED, AWAITING, IN_PROGRESS, COMPLETED;

        public String code() {
            return name();
        }
    }

    enum DisruptedStatus implements TripStatus {
        CANCELLED, INTERRUPTED;

        public String code() {
            return name();
        }
    }

    record JournalRow(long version, String trip, String route, String headsign, String origin, String destination,
                      LocalDateTime plannedDeparture, LocalDateTime plannedArrival, LocalDateTime departure,
                      LocalDateTime arrival, Long departureDelta, Long arrivalDelta, String status, String reason,
                      int revision) {}
    record Summary(long planned, long awaiting, long inProgress, long completed, long cancelled, long interrupted,
                   long departedEarly, long departedOnTime, long departedLate, long arrivedEarly, long arrivedOnTime,
                   long arrivedLate) {}
    record Journal(Version version, List<JournalRow> trips, Summary summary) {}
    record Journey(String route, String headsign, String origin, String destination, LocalDateTime board,
                   LocalDateTime alight, Long departureDelta, String outcome) {}

    static LocalDateTime time(LocalDate date, int minute) {
        return date.atStartOfDay().plusMinutes(minute);
    }

    static Long deviation(LocalDateTime plan, LocalDateTime fact) {
        return fact == null ? null : ChronoUnit.MINUTES.between(plan, fact.truncatedTo(ChronoUnit.MINUTES));
    }

    static TripStatus status(LocalDateTime planned, Event event, LocalDateTime now) {
        if (event.outcome() != null) {
            return DisruptedStatus.valueOf(event.outcome().name());
        }
        if (event.arrival() != null) {
            return RunningStatus.COMPLETED;
        }
        if (event.departure() != null) {
            return RunningStatus.IN_PROGRESS;
        }
        return now.isAfter(planned) ? RunningStatus.AWAITING : RunningStatus.PLANNED;
    }
}
