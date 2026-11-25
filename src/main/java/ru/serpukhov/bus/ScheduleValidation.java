package ru.serpukhov.bus;

import static ru.serpukhov.bus.Model.*;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

final class ScheduleValidation {
    private ScheduleValidation() {}

    static void validate(Schedule schedule) {
        require(schedule != null, "Файл должен содержать объект расписания.");
        require(text(schedule.label(), 120) && text(schedule.source(), 600), "Укажите название и источник расписания.");
        require(size(schedule.stops(), 2, 1500), "В файле должно быть от 2 до 1500 остановок.");
        require(size(schedule.routes(), 1, 100), "В файле должно быть от 1 до 100 маршрутов.");
        require(size(schedule.trips(), 1, 5000), "В файле должно быть от 1 до 5000 рейсов.");
        Set<String> stops = new HashSet<>();
        for (Stop stop : schedule.stops()) {
            require(stop != null && code(stop.code()) && text(stop.name(), 120) && stops.add(stop.code()),
                "Проверьте код, название и уникальность остановок.");
            require((stop.latitude() == null && stop.longitude() == null)
                || (coordinate(stop.latitude(), 90) && coordinate(stop.longitude(), 180)),
                "Некорректные координаты остановки «" + stop.name() + "».");
        }
        Set<String> routes = new HashSet<>();
        for (Route route : schedule.routes()) {
            require(route != null && code(route.code()) && text(route.name(), 160)
                && text(route.source(), 600) && routes.add(route.code()), "Проверьте коды, названия и источники маршрутов.");
        }
        Set<String> trips = new HashSet<>();
        Set<String> coveredRoutes = new HashSet<>();
        for (Trip trip : schedule.trips()) {
            require(trip != null && code(trip.code()) && trips.add(trip.code()) && routes.contains(trip.route())
                && text(trip.headsign(), 160) && trip.days() > 0 && trip.days() <= 127 && size(trip.calls(), 2, 250),
                "Проверьте код, маршрут, дни движения и остановки рейса.");
            coveredRoutes.add(trip.route());
            int previous = -1;
            for (Call call : trip.calls()) {
                require(call != null && stops.contains(call.stop()) && call.minute() >= 0
                    && call.minute() >= previous && call.minute() < 2880,
                    "Неверная остановка или порядок времени в рейсе " + trip.code() + ".");
                previous = call.minute();
            }
            require(trip.calls().getFirst().minute() < 1440, "Начало рейса должно попадать в день его отправления.");
        }
        require(coveredRoutes.equals(routes), "У каждого маршрута должен быть хотя бы один рейс.");
    }

    static void require(boolean condition, String message) {
        if (!condition) {
            throw new IllegalArgumentException(message);
        }
    }

    private static boolean size(List<?> list, int min, int max) {
        return list != null && list.size() >= min && list.size() <= max;
    }

    private static boolean code(String value) {
        return value != null && value.matches("[a-zA-Z0-9_-]{1,50}");
    }

    private static boolean text(String value, int max) {
        return value != null && !value.isBlank() && value.length() <= max;
    }

    private static boolean coordinate(Double value, int max) {
        return value != null && Double.isFinite(value) && Math.abs(value) <= max;
    }
}
