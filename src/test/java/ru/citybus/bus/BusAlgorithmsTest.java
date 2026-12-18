package ru.citybus.bus;

import static org.junit.jupiter.api.Assertions.*;
import static ru.citybus.bus.Model.*;

import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

class BusAlgorithmsTest {
    private static final ObjectMapper JSON = new ObjectMapper().findAndRegisterModules();
    private static JsonNode fixture;
    private static LocalDate day;
    private static Snapshot snapshot;
    private static Map<String, Event> events;

    @BeforeAll
    static void load() throws Exception {
        fixture = JSON.readTree(Path.of("data", "comparison.json").toFile());
        day = LocalDate.parse(fixture.get("date").asText());
        Schedule schedule = JSON.treeToValue(fixture.get("schedule"), Schedule.class);
        var stops = schedule.stops().stream().collect(Collectors.toMap(Stop::code, Function.identity()));
        var routes = schedule.routes().stream().collect(Collectors.toMap(Route::code, Function.identity()));
        snapshot = new Snapshot(new Version(1, day, schedule.label(), schedule.source(), null, "test"),
            stops, routes, schedule.trips());
        events = new HashMap<>();
        var fields = fixture.get("events").fields();
        while (fields.hasNext()) {
            var entry = fields.next();
            events.put(entry.getKey(), JSON.treeToValue(entry.getValue(), Event.class));
        }
    }

    @Test
    void findsSharedJourneysIncludingLoopAndOvernight() {
        JourneySearch search = new ScheduledJourneySearch();
        for (JsonNode scenario : fixture.get("searches")) {
            LocalDate date = day.plusDays(scenario.get("offset").asLong());
            LocalDateTime earliest = date.atTime(LocalTime.parse(scenario.get("time").asText()));
            LocalDateTime end = date.plusDays(1).atStartOfDay();
            List<Journey> result = new ArrayList<>();
            for (LocalDate runDate : List.of(date.minusDays(1), date)) {
                result.addAll(search.find(snapshot, runDate.equals(day) ? events : Map.of(), runDate,
                    scenario.get("from").asText(), scenario.get("to").asText(), earliest, end));
            }
            String name = scenario.get("label").asText();
            assertEquals(1, result.size(), name);
            assertEquals(LocalDateTime.parse(scenario.get("board").asText()), result.getFirst().board(), name);
            assertEquals(LocalDateTime.parse(scenario.get("alight").asText()), result.getFirst().alight(), name);
        }
    }

    @Test
    void summarizesSharedEventsAndKeepsArrivalSeparateFromDeparture() throws Exception {
        LocalDateTime now = LocalDateTime.parse(fixture.get("now").asText());
        var journal = snapshot.trips().stream().filter(trip -> trip.runsOn(day))
            .map(trip -> ScheduleService.row(snapshot, trip, day, events.getOrDefault(trip.code(), Event.EMPTY), now))
            .toList();
        assertEquals(7L, journal.getFirst().departureDelta());
        assertEquals(0L, journal.getFirst().arrivalDelta());
        assertEquals(JSON.treeToValue(fixture.get("summary"), Summary.class), ScheduleService.summarize(journal));
    }

    @Test
    void checksSeedAndRejectsReversedTime() throws Exception {
        Schedule seed = JSON.readValue(Path.of("data", "demo-schedule.json").toFile(), Schedule.class);
        assertDoesNotThrow(() -> ScheduleValidation.validate(seed));
        assertEquals(List.of("6", "8", "10", "15"), seed.routes().stream().map(Route::code).toList());
        Schedule malformed = new Schedule("Тест", "Тест", List.copyOf(snapshot.stops().values()),
            List.of(snapshot.routes().get("6")),
            List.of(new Trip("reversed", "6", "Тест", 127,
                List.of(new Call("station", 470), new Call("square", 460)))));
        assertThrows(IllegalArgumentException.class, () -> ScheduleValidation.validate(malformed));
    }
}
