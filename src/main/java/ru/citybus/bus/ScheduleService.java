package ru.citybus.bus;

import static ru.citybus.bus.Model.*;
import static ru.citybus.bus.ScheduleValidation.require;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class ScheduleService {
    private final BusStore store;
    private final Clock clock;
    private final JourneySearch journeySearch = new ScheduledJourneySearch();

    ScheduleService(BusStore store, Clock clock) {
        this.store = store;
        this.clock = clock;
    }

    LocalDate today() {
        return LocalDate.now(clock);
    }

    Snapshot schedule(LocalDate date) {
        return store.snapshot(store.version(date));
    }

    @Transactional
    void seed(Schedule schedule) {
        store.lockForImport();
        if (store.versions().isEmpty()) {
            ScheduleValidation.validate(schedule);
            store.insertSchedule(schedule, LocalDate.of(2026, 11, 25), "initial-load");
            return;
        }
        LocalDate date = today();
        Version current = store.version(date);
        if (current != null && current.effectiveFrom().isBefore(date)
                && "initial-load".equals(current.importedBy())
                && "Городские автобусы · демонстрация".equals(current.label())
                && "Демонстрационное расписание".equals(current.source())
                && !store.hasRecordsAffectedBy(date)) {
            ScheduleValidation.validate(schedule);
            store.insertSchedule(schedule, date, "initial-load");
        }
    }

    @Transactional
    long importSchedule(Schedule schedule, LocalDate date, String actor) {
        require(date != null && !date.isBefore(today()), "Выберите сегодняшнюю или будущую дату начала действия.");
        ScheduleValidation.validate(schedule);
        store.lockForImport();
        Version current = store.version(date);
        require(current == null || !current.effectiveFrom().equals(date), "На эту дату уже загружена версия.");
        require(!store.hasRecordsAffectedBy(date), "На период действия уже есть отметки рейсов. Выберите другую дату.");
        return store.insertSchedule(schedule, date, actor);
    }

    List<Journey> search(LocalDate date, LocalTime time, String from, String to) {
        LocalDate previousDate = date.minusDays(1);
        Snapshot current = schedule(date);
        Snapshot previous = schedule(previousDate);
        require(hasStop(current, from) || hasStop(previous, from), "Выберите остановку отправления.");
        require(to == null || hasStop(current, to) || hasStop(previous, to), "Выберите остановку назначения.");
        LocalDateTime earliest = date.atTime(time);
        LocalDateTime end = date.plusDays(1).atStartOfDay();
        List<Journey> result = new ArrayList<>();
        addJourneys(result, previous, previousDate, from, to, earliest, end);
        addJourneys(result, current, date, from, to, earliest, end);
        return result.stream().sorted(Comparator.comparing(Journey::board).thenComparing(Journey::alight)
            .thenComparing(Journey::route)).toList();
    }

    private void addJourneys(List<Journey> result, Snapshot snapshot, LocalDate date, String from, String to,
                             LocalDateTime start, LocalDateTime end) {
        if (snapshot != null && hasStop(snapshot, from)) {
            result.addAll(journeySearch.find(snapshot, store.events(snapshot.version(), date), date, from, to, start, end));
        }
    }

    private static boolean hasStop(Snapshot snapshot, String code) {
        return snapshot != null && code != null && snapshot.stops().containsKey(code);
    }

    Journal journal(LocalDate date, String route) {
        Snapshot snapshot = schedule(date);
        if (snapshot == null) {
            return new Journal(null, List.of(), summarize(List.of()));
        }
        Map<String, Event> events = store.events(snapshot.version(), date);
        LocalDateTime now = LocalDateTime.now(clock);
        List<JournalRow> rows = snapshot.trips().stream()
            .filter(trip -> trip.runsOn(date) && (route == null || trip.route().equals(route)))
            .map(trip -> row(snapshot, trip, date, events.getOrDefault(trip.code(), Event.EMPTY), now))
            .sorted(Comparator.comparing(JournalRow::plannedDeparture).thenComparing(JournalRow::route)).toList();
        return new Journal(snapshot.version(), rows, summarize(rows));
    }

    static JournalRow row(Snapshot snapshot, Trip trip, LocalDate date, Event event, LocalDateTime now) {
        return new JournalRow(snapshot.version().id(), trip.code(), trip.route(), trip.headsign(),
            snapshot.stops().get(trip.calls().getFirst().stop()).name(),
            snapshot.stops().get(trip.calls().getLast().stop()).name(), trip.first(date), trip.last(date),
            event.departure(), event.arrival(), deviation(trip.first(date), event.departure()),
            deviation(trip.last(date), event.arrival()), status(trip.first(date), event, now).code(), event.reason(),
            event.revision());
    }

    static Summary summarize(List<JournalRow> rows) {
        Map<String, Long> counts = new java.util.HashMap<>();
        long[] departures = new long[3];
        long[] arrivals = new long[3];
        for (JournalRow row : rows) {
            counts.merge(row.status(), 1L, Long::sum);
            addDeviation(departures, row.departureDelta());
            addDeviation(arrivals, row.arrivalDelta());
        }
        return new Summary(counts.getOrDefault("PLANNED", 0L), counts.getOrDefault("AWAITING", 0L),
            counts.getOrDefault("IN_PROGRESS", 0L), counts.getOrDefault("COMPLETED", 0L),
            counts.getOrDefault("CANCELLED", 0L), counts.getOrDefault("INTERRUPTED", 0L),
            departures[0], departures[1], departures[2], arrivals[0], arrivals[1], arrivals[2]);
    }

    private static void addDeviation(long[] counts, Long minutes) {
        if (minutes != null) {
            counts[Long.signum(minutes) + 1]++;
        }
    }

    @Transactional
    JournalRow save(LocalDate date, long version, String code, EventChange change, String actor) {
        require(change != null && change.revision() >= 0, "Некорректная отметка.");
        store.lockForMark();
        Snapshot snapshot = schedule(date);
        ensureActive(snapshot, version);
        Trip trip = getTrip(snapshot, date, code);
        LocalDateTime now = LocalDateTime.now(clock);
        Event existing = store.events(snapshot.version(), date).getOrDefault(code, Event.EMPTY);
        String reason = trim(change.reason());
        String comment = trim(change.comment());
        validateChange(date, change, existing, reason, comment, now);
        EventChange normalized = new EventChange(change.departure(), change.arrival(), change.outcome(), reason,
            comment, change.revision());
        if (!store.saveEvent(version, code, date, normalized, actor)) {
            throw conflict();
        }
        return row(snapshot, trip, date, new Event(change.departure(), change.arrival(), change.outcome(), reason,
            change.revision() + 1), now);
    }

    List<Audit> audit(LocalDate date, long version, String code) {
        Snapshot snapshot = schedule(date);
        ensureActive(snapshot, version);
        getTrip(snapshot, date, code);
        return store.audit(version, code, date);
    }

    private static void validateChange(LocalDate date, EventChange change, Event existing, String reason,
                                       String comment, LocalDateTime now) {
        if (existing.revision() != change.revision()) {
            throw conflict();
        }
        LocalDateTime departure = change.departure();
        LocalDateTime arrival = change.arrival();
        require(validTime(date, departure, now) && validTime(date, arrival, now),
            "Укажите фактическое время в день рейса или на следующий день, без будущих отметок.");
        require(arrival == null || (departure != null && !arrival.isBefore(departure)),
            "Прибытие должно быть не раньше отправления.");
        require(change.outcome() != Outcome.CANCELLED || (departure == null && arrival == null),
            "Для отмены поля фактического времени должны быть пустыми.");
        require(change.outcome() != Outcome.INTERRUPTED || (departure != null && arrival == null),
            "Для прерывания укажите отправление и оставьте прибытие пустым.");
        require(change.outcome() == null ? reason == null : reason != null && reason.length() <= 500,
            "Укажите причину отмены или прерывания (до 500 символов).");
        require(departure != null || change.outcome() != null || existing.revision() > 0,
            "Укажите время отправления или выберите отмену.");
        boolean correction = (existing.departure() != null && !existing.departure().equals(departure))
            || (existing.arrival() != null && !existing.arrival().equals(arrival))
            || (existing.outcome() != null && (existing.outcome() != change.outcome()
                || !existing.reason().equals(reason)));
        require(!correction || comment != null, "Для исправления отметки укажите комментарий.");
        require(comment == null || comment.length() <= 500, "Комментарий должен быть не длиннее 500 символов.");
    }

    private static boolean validTime(LocalDate date, LocalDateTime time, LocalDateTime now) {
        return time == null || (!time.isBefore(date.atStartOfDay()) && time.isBefore(date.plusDays(2).atStartOfDay())
            && !time.isAfter(now));
    }

    private static String trim(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private static void ensureActive(Snapshot snapshot, long version) {
        if (snapshot == null || snapshot.version().id() != version) {
            throw conflict();
        }
    }

    private static Trip getTrip(Snapshot snapshot, LocalDate date, String code) {
        return snapshot.trips().stream().filter(trip -> trip.code().equals(code) && trip.runsOn(date)).findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Рейс на эту дату не найден."));
    }

    private static ResponseStatusException conflict() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Данные изменились. Обновите журнал и повторите действие.");
    }
}
