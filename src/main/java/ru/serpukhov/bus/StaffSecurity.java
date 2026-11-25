package ru.serpukhov.bus;

import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.RequestAuthorizationContext;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.stereotype.Service;

@Configuration
class StaffSecurity {
    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    UserDetailsService users(JdbcTemplate jdbc) {
        return username -> jdbc.query("""
            SELECT username,password_hash,role,enabled FROM staff WHERE username=?
            """, (row, n) -> User.withUsername(row.getString("username")).password(row.getString("password_hash"))
            .roles(row.getString("role")).disabled(!row.getBoolean("enabled")).build(), username)
            .stream().findFirst().orElseThrow(() -> new UsernameNotFoundException(username));
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, StaffService staff) throws Exception {
        return http
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/api/admin/**").access(role(staff, "ADMIN"))
                .requestMatchers("/api/dispatch/**").access(role(staff, "DISPATCH"))
                .requestMatchers(HttpMethod.GET, "/", "/index.html", "/assets/**", "/api/public/**", "/api/session", "/api/health",
                    "/error").permitAll()
                .requestMatchers(HttpMethod.POST, "/login", "/logout").permitAll()
                .anyRequest().denyAll())
            .csrf(csrf -> csrf.csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler()))
            .formLogin(login -> login.loginPage("/").loginProcessingUrl("/login")
                .successHandler((req, res, auth) -> res.setStatus(204))
                .failureHandler((req, res, failure) -> res.setStatus(401)))
            .logout(logout -> logout.logoutSuccessHandler((req, res, auth) -> res.setStatus(204)))
            .exceptionHandling(handler -> handler
                .authenticationEntryPoint((req, res, error) -> res.setStatus(401))
                .accessDeniedHandler((req, res, error) -> res.setStatus(403)))
            .build();
    }

    private static AuthorizationManager<RequestAuthorizationContext> role(StaffService staff, String role) {
        return (authentication, context) -> {
            var user = authentication.get();
            boolean granted = user.getAuthorities().stream()
                .anyMatch(authority -> authority.getAuthority().equals("ROLE_" + role))
                && staff.active(user.getName(), role);
            return new AuthorizationDecision(granted);
        };
    }

    @Bean
    ApplicationRunner initialStaff(StaffService staff, @Value("${bus.admin-password}") String admin,
                                   @Value("${bus.dispatch-password}") String dispatcher) {
        return args -> {
            staff.seed("admin", admin, "ADMIN");
            staff.seed("dispatcher", dispatcher, "DISPATCH");
        };
    }
}

@Service
class StaffService {
    record Staff(String username, String role, boolean enabled) {}
    record NewStaff(String username, String password, String role) {}
    record Access(boolean enabled) {}

    private final JdbcTemplate jdbc;
    private final PasswordEncoder encoder;

    StaffService(JdbcTemplate jdbc, PasswordEncoder encoder) {
        this.jdbc = jdbc;
        this.encoder = encoder;
    }

    void seed(String username, String password, String role) {
        jdbc.update("INSERT INTO staff(username,password_hash,role) VALUES (?,?,?) ON CONFLICT DO NOTHING",
            username, encoder.encode(password), role);
    }

    boolean active(String username, String role) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM staff WHERE username=? AND role=? AND enabled)",
            Boolean.class, username, role));
    }

    List<Staff> list() {
        return jdbc.query("SELECT username,role,enabled FROM staff ORDER BY username", (row, n) ->
            new Staff(row.getString("username"), row.getString("role"), row.getBoolean("enabled")));
    }

    void create(NewStaff request) {
        ScheduleValidation.require(request.username() != null && request.username().matches("[A-Za-z0-9_-]{3,32}"),
            "Логин должен содержать от 3 до 32 латинских букв, цифр, дефисов или подчёркиваний.");
        ScheduleValidation.require(request.password() != null && request.password().length() >= 8
            && request.password().getBytes(java.nio.charset.StandardCharsets.UTF_8).length <= 72,
            "Укажите пароль от 8 символов, длиной до 72 байт.");
        ScheduleValidation.require("ADMIN".equals(request.role()) || "DISPATCH".equals(request.role()),
            "Выберите роль.");
        int inserted = jdbc.update("INSERT INTO staff(username,password_hash,role) VALUES (?,?,?) ON CONFLICT DO NOTHING",
            request.username(), encoder.encode(request.password()), request.role());
        ScheduleValidation.require(inserted > 0, "Этот логин уже используется.");
    }

    void setAccess(String actor, String username, boolean enabled) {
        ScheduleValidation.require(enabled || !actor.equals(username), "Нельзя отключить собственную учётную запись.");
        ScheduleValidation.require(jdbc.update("UPDATE staff SET enabled=? WHERE username=?", enabled, username) > 0,
            "Учётная запись не найдена.");
    }
}
