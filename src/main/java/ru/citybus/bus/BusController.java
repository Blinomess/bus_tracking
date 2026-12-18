package ru.citybus.bus;

import static ru.citybus.bus.Model.*;

import java.io.IOException;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.availability.ApplicationAvailability;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.context.annotation.Bean;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.dao.DataAccessException;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
class BusController {
    record Session(String username, String role, String csrf) {}
    record Catalog(LocalDate date, LocalTime time, Version version, List<Stop> stops, List<Route> routes) {}
    record Variant(String headsign, List<Stop> stops, List<List<Integer>> times) {}
    record RoutePage(Route route, Version version, List<Variant> variants) {}

    private final ScheduleService schedules;
    private final BusStore store;
    private final StaffService staff;
    private final ObjectMapper json;
    private final Clock clock;
    private final ApplicationAvailability availability;

    BusController(ScheduleService schedules, BusStore store, StaffService staff, ObjectMapper json, Clock clock,
                  ApplicationAvailability availability) {
        this.schedules = schedules;
        this.store = store;
        this.staff = staff;
        this.json = json;
        this.clock = clock;
        this.availability = availability;
    }

    @GetMapping("/api/health")
    ResponseEntity<Map<String, String>> health() {
        boolean ready = false;
        if (availability.getReadinessState() == ReadinessState.ACCEPTING_TRAFFIC) {
            try {
                ready = store.hasSchedule();
            } catch (DataAccessException ignored) {
                return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of("status", "unavailable"));
            }
        }
        return ready ? ResponseEntity.ok(Map.of("status", "ready"))
            : ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of("status", "unavailable"));
    }

    @Bean
    ApplicationRunner importInitialSchedule() {
        return args -> {
            try (var input = new ClassPathResource("data/demo-schedule.json").getInputStream()) {
                schedules.seed(json.readValue(input, Schedule.class));
            }
        };
    }

    @GetMapping("/api/session")
    Session session(Authentication auth, CsrfToken csrf) {
        String token = csrf.getToken();
        if (auth == null) {
            return new Session(null, null, token);
        }
        String role = auth.getAuthorities().iterator().next().getAuthority().substring("ROLE_".length());
        return staff.active(auth.getName(), role) ? new Session(auth.getName(), role, token) : new Session(null, null, token);
    }

    @GetMapping("/api/public/catalog")
    Catalog catalog(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        LocalDate selected = date == null ? schedules.today() : date;
        Snapshot snapshot = schedules.schedule(selected);
        LocalTime time = LocalTime.now(clock).truncatedTo(ChronoUnit.MINUTES);
        if (snapshot == null) {
            return new Catalog(selected, time, null, List.of(), List.of());
        }
        var stops = snapshot.stops().values().stream().sorted(Comparator.comparing(Stop::name)).toList();
        var routes = snapshot.routes().values().stream()
            .sorted(Comparator.comparingInt((Route r) -> r.code().length()).thenComparing(Route::code)).toList();
        return new Catalog(selected, time, snapshot.version(), stops, routes);
    }

    @GetMapping("/api/public/search")
    List<Journey> search(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
                         @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.TIME) LocalTime time,
                         @RequestParam String from, @RequestParam(required = false) String to) {
        return schedules.search(date, time, from, to);
    }

    @GetMapping("/api/public/routes/{code}")
    RoutePage route(@PathVariable String code,
                    @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        LocalDate selected = date == null ? schedules.today() : date;
        Snapshot snapshot = schedules.schedule(selected);
        if (snapshot == null || !snapshot.routes().containsKey(code)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Маршрут не найден на выбранную дату.");
        }
        record Pattern(String headsign, List<String> stops) {}
        Map<Pattern, List<List<Integer>>> variants = new LinkedHashMap<>();
        for (Trip trip : snapshot.trips()) {
            if (trip.route().equals(code) && trip.runsOn(selected)) {
                Pattern pattern = new Pattern(trip.headsign(), trip.calls().stream().map(Call::stop).toList());
                variants.computeIfAbsent(pattern, ignored -> new ArrayList<>())
                    .add(trip.calls().stream().map(Call::minute).toList());
            }
        }
        var views = variants.entrySet().stream().map(entry -> new Variant(entry.getKey().headsign(),
            entry.getKey().stops().stream().map(snapshot.stops()::get).toList(),
            entry.getValue().stream().sorted(Comparator.comparing(List::getFirst)).toList()))
            .sorted(Comparator.comparingInt((Variant v) -> v.times().size()).reversed().thenComparing(Variant::headsign))
            .toList();
        return new RoutePage(snapshot.routes().get(code), snapshot.version(), views);
    }

    @GetMapping("/api/dispatch/journal")
    Journal journal(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
                    @RequestParam(required = false) String route) {
        return schedules.journal(date, route);
    }

    @PutMapping("/api/dispatch/{version}/{date}/{trip}")
    JournalRow save(@PathVariable long version, @PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
                    @PathVariable String trip, @RequestBody EventChange change, Authentication auth) {
        return schedules.save(date, version, trip, change, auth.getName());
    }

    @GetMapping("/api/dispatch/{version}/{date}/{trip}/history")
    List<Audit> history(@PathVariable long version,
                        @PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
                        @PathVariable String trip) {
        return schedules.audit(date, version, trip);
    }

    @GetMapping("/api/admin/versions")
    List<Version> versions() {
        return store.versions();
    }

    @GetMapping("/api/admin/template")
    ResponseEntity<Resource> template() {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON)
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=demo-schedule.json")
            .body(new ClassPathResource("data/demo-schedule.json"));
    }

    @PostMapping(value = "/api/admin/versions", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    Map<String, Long> importSchedule(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate effectiveFrom,
                                     @RequestParam MultipartFile file, Authentication auth) {
        Schedule schedule;
        try (var input = file.getInputStream()) {
            schedule = json.readValue(input, Schedule.class);
        } catch (IOException exception) {
            throw new IllegalArgumentException("Файл должен быть в формате JSON из примера расписания.");
        }
        return Map.of("version", schedules.importSchedule(schedule, effectiveFrom, auth.getName()));
    }

    @GetMapping("/api/admin/staff")
    List<StaffService.Staff> listStaff() {
        return staff.list();
    }

    @PostMapping("/api/admin/staff")
    @ResponseStatus(HttpStatus.CREATED)
    void createStaff(@RequestBody StaffService.NewStaff request) {
        staff.create(request);
    }

    @PutMapping("/api/admin/staff/{username}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void changeAccess(@PathVariable String username, @RequestBody StaffService.Access access, Authentication auth) {
        staff.setAccess(auth.getName(), username, access.enabled());
    }
}

@RestControllerAdvice
class BusErrors {
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    @ExceptionHandler(IllegalArgumentException.class)
    Map<String, String> invalid(IllegalArgumentException exception) {
        return message(exception.getMessage());
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> status(ResponseStatusException exception) {
        return ResponseEntity.status(exception.getStatusCode()).body(message(exception.getReason()));
    }

    @ResponseStatus(HttpStatus.BAD_REQUEST)
    @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class})
    Map<String, String> malformed() {
        return message("Проверьте формат даты, времени и полей запроса.");
    }

    @ResponseStatus(HttpStatus.PAYLOAD_TOO_LARGE)
    @ExceptionHandler(MaxUploadSizeExceededException.class)
    Map<String, String> tooLarge() {
        return message("Размер файла превышает 6 МБ.");
    }

    private static Map<String, String> message(String detail) {
        return Map.of("message", detail == null ? "Некорректный запрос." : detail);
    }
}
