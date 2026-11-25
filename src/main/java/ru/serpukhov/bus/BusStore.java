package ru.serpukhov.bus;

import static ru.serpukhov.bus.Model.*;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class BusStore {
    private final JdbcTemplate jdbc;
    private final Map<Long, Snapshot> snapshots = new ConcurrentHashMap<>();

    BusStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    Version version(LocalDate date) {
        return jdbc.query("SELECT * FROM schedule_version WHERE effective_from <= ? ORDER BY effective_from DESC LIMIT 1",
            this::mapVersion, date).stream().findFirst().orElse(null);
    }

    List<Version> versions() {
        return jdbc.query("SELECT * FROM schedule_version ORDER BY effective_from DESC", this::mapVersion);
    }

    boolean hasSchedule() {
        return Boolean.TRUE.equals(jdbc.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM schedule_version)", Boolean.class));
    }

    private Version mapVersion(ResultSet row, int n) throws SQLException {
        return new Version(row.getLong("id"), row.getObject("effective_from", LocalDate.class), row.getString("label"),
            row.getString("source"), row.getObject("imported_at", OffsetDateTime.class), row.getString("imported_by"));
    }

    Snapshot snapshot(Version version) {
        return version == null ? null : snapshots.computeIfAbsent(version.id(), ignored -> load(version));
    }

    private Snapshot load(Version version) {
        long id = version.id();
        Map<String, Stop> stops = new LinkedHashMap<>();
        jdbc.query("SELECT * FROM stop WHERE version_id = ?", row -> {
            Stop stop = new Stop(row.getString("code"), row.getString("name"),
                row.getObject("latitude", Double.class), row.getObject("longitude", Double.class));
            stops.put(stop.code(), stop);
        }, id);
        Map<String, Route> routes = new LinkedHashMap<>();
        jdbc.query("SELECT * FROM route WHERE version_id = ?", row -> {
            Route route = new Route(row.getString("code"), row.getString("name"), row.getString("source"));
            routes.put(route.code(), route);
        }, id);
        Map<String, List<Call>> calls = new HashMap<>();
        jdbc.query("SELECT * FROM stop_call WHERE version_id = ? ORDER BY trip_code, sequence", row -> {
            calls.computeIfAbsent(row.getString("trip_code"), ignored -> new ArrayList<>())
                .add(new Call(row.getString("stop_code"), row.getInt("minute")));
        }, id);
        List<Trip> trips = jdbc.query("SELECT * FROM trip_template WHERE version_id = ? ORDER BY code",
            (row, n) -> new Trip(row.getString("code"), row.getString("route_code"), row.getString("headsign"),
                row.getInt("days_mask"), List.copyOf(calls.get(row.getString("code")))), id);
        return new Snapshot(version, Map.copyOf(stops), Map.copyOf(routes), List.copyOf(trips));
    }

    void lockForImport() {
        jdbc.execute("LOCK TABLE schedule_version IN SHARE ROW EXCLUSIVE MODE");
    }

    void lockForMark() {
        jdbc.execute("LOCK TABLE schedule_version IN SHARE MODE");
    }

    boolean hasRecordsAffectedBy(LocalDate date) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
            SELECT EXISTS (
              SELECT 1 FROM trip_record
              WHERE service_date >= ?
                AND service_date < COALESCE(
                    (SELECT min(effective_from) FROM schedule_version WHERE effective_from > ?), 'infinity'::date)
            )
            """, Boolean.class, date, date));
    }

    long insertSchedule(Schedule schedule, LocalDate date, String actor) {
        long id = jdbc.queryForObject("""
            INSERT INTO schedule_version(effective_from,label,source,imported_by)
            VALUES (?,?,?,?) RETURNING id
            """, Long.class, date, schedule.label(), schedule.source(), actor);
        jdbc.batchUpdate("INSERT INTO stop(version_id,code,name,latitude,longitude) VALUES (?,?,?,?,?)",
            schedule.stops().stream().map(s -> new Object[] {id, s.code(), s.name(), s.latitude(), s.longitude()}).toList());
        jdbc.batchUpdate("INSERT INTO route(version_id,code,name,source) VALUES (?,?,?,?)",
            schedule.routes().stream().map(r -> new Object[] {id, r.code(), r.name(), r.source()}).toList());
        jdbc.batchUpdate("INSERT INTO trip_template(version_id,code,route_code,headsign,days_mask) VALUES (?,?,?,?,?)",
            schedule.trips().stream().map(t -> new Object[] {id, t.code(), t.route(), t.headsign(), t.days()}).toList());
        List<Object[]> callRows = new ArrayList<>();
        for (Trip trip : schedule.trips()) {
            for (int i = 0; i < trip.calls().size(); i++) {
                Call call = trip.calls().get(i);
                callRows.add(new Object[] {id, trip.code(), i, call.stop(), call.minute()});
            }
        }
        jdbc.batchUpdate("INSERT INTO stop_call(version_id,trip_code,sequence,stop_code,minute) VALUES (?,?,?,?,?)",
            callRows);
        return id;
    }

    Map<String, Event> events(Version version, LocalDate date) {
        Map<String, Event> result = new HashMap<>();
        if (version != null) {
            jdbc.query("SELECT * FROM trip_record WHERE version_id = ? AND service_date = ?", row -> {
                result.put(row.getString("trip_code"), new Event(row.getObject("departure", LocalDateTime.class),
                    row.getObject("arrival", LocalDateTime.class), outcome(row), row.getString("reason"),
                    row.getInt("revision")));
            }, version.id(), date);
        }
        return result;
    }

    boolean saveEvent(long version, String trip, LocalDate date, EventChange change, String actor) {
        String outcome = change.outcome() == null ? null : change.outcome().name();
        int changed;
        if (change.revision() == 0) {
            changed = jdbc.update("""
                INSERT INTO trip_record(version_id,trip_code,service_date,departure,arrival,outcome,reason)
                VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
                """, version, trip, date, change.departure(), change.arrival(), outcome, change.reason());
        } else {
            changed = jdbc.update("""
                UPDATE trip_record SET departure=?,arrival=?,outcome=?,reason=?,revision=revision+1
                WHERE version_id=? AND trip_code=? AND service_date=? AND revision=?
                """, change.departure(), change.arrival(), outcome, change.reason(), version, trip, date, change.revision());
        }
        if (changed == 0) {
            return false;
        }
        jdbc.update("""
            INSERT INTO trip_audit(version_id,trip_code,service_date,actor,departure,arrival,outcome,reason,comment)
            VALUES (?,?,?,?,?,?,?,?,?)
            """, version, trip, date, actor, change.departure(), change.arrival(), outcome, change.reason(), change.comment());
        return true;
    }

    List<Audit> audit(long version, String trip, LocalDate date) {
        return jdbc.query("""
            SELECT * FROM trip_audit WHERE version_id=? AND trip_code=? AND service_date=? ORDER BY id DESC
            """, (row, n) -> new Audit(row.getString("actor"), row.getObject("recorded_at", OffsetDateTime.class),
                row.getObject("departure", LocalDateTime.class), row.getObject("arrival", LocalDateTime.class),
                outcome(row), row.getString("reason"), row.getString("comment")), version, trip, date);
    }

    private static Outcome outcome(ResultSet row) throws SQLException {
        String name = row.getString("outcome");
        return name == null ? null : Outcome.valueOf(name);
    }
}
