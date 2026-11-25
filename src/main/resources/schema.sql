CREATE TABLE IF NOT EXISTS schedule_version (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    effective_from date NOT NULL UNIQUE,
    label text NOT NULL,
    source text NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT now(),
    imported_by text NOT NULL
);

CREATE TABLE IF NOT EXISTS stop (
    version_id bigint NOT NULL REFERENCES schedule_version(id),
    code text NOT NULL,
    name text NOT NULL,
    latitude double precision,
    longitude double precision,
    PRIMARY KEY (version_id, code),
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
    CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
);

CREATE TABLE IF NOT EXISTS route (
    version_id bigint NOT NULL REFERENCES schedule_version(id),
    code text NOT NULL,
    name text NOT NULL,
    source text NOT NULL,
    PRIMARY KEY (version_id, code)
);

CREATE TABLE IF NOT EXISTS trip_template (
    version_id bigint NOT NULL,
    code text NOT NULL,
    route_code text NOT NULL,
    headsign text NOT NULL,
    days_mask integer NOT NULL CHECK (days_mask BETWEEN 1 AND 127),
    PRIMARY KEY (version_id, code),
    FOREIGN KEY (version_id, route_code) REFERENCES route(version_id, code)
);
CREATE INDEX IF NOT EXISTS trip_template_route_idx ON trip_template(version_id, route_code);

CREATE TABLE IF NOT EXISTS stop_call (
    version_id bigint NOT NULL,
    trip_code text NOT NULL,
    sequence integer NOT NULL CHECK (sequence >= 0),
    stop_code text NOT NULL,
    minute integer NOT NULL CHECK (minute BETWEEN 0 AND 2879),
    PRIMARY KEY (version_id, trip_code, sequence),
    FOREIGN KEY (version_id, trip_code) REFERENCES trip_template(version_id, code),
    FOREIGN KEY (version_id, stop_code) REFERENCES stop(version_id, code)
);
CREATE INDEX IF NOT EXISTS stop_call_stop_idx ON stop_call(version_id, stop_code);

CREATE TABLE IF NOT EXISTS staff (
    username text PRIMARY KEY,
    password_hash text NOT NULL,
    role text NOT NULL CHECK (role IN ('ADMIN', 'DISPATCH')),
    enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS trip_record (
    version_id bigint NOT NULL,
    trip_code text NOT NULL,
    service_date date NOT NULL,
    departure timestamp,
    arrival timestamp,
    outcome text CHECK (outcome IN ('CANCELLED', 'INTERRUPTED')),
    reason text,
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    PRIMARY KEY (version_id, trip_code, service_date),
    FOREIGN KEY (version_id, trip_code) REFERENCES trip_template(version_id, code),
    CHECK (arrival IS NULL OR (departure IS NOT NULL AND arrival >= departure)),
    CHECK ((outcome IS NULL) = (reason IS NULL)),
    CHECK (outcome IS DISTINCT FROM 'CANCELLED' OR departure IS NULL),
    CHECK (outcome IS DISTINCT FROM 'INTERRUPTED' OR (departure IS NOT NULL AND arrival IS NULL))
);
CREATE INDEX IF NOT EXISTS trip_record_date_idx ON trip_record(service_date);

CREATE TABLE IF NOT EXISTS trip_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    version_id bigint NOT NULL,
    trip_code text NOT NULL,
    service_date date NOT NULL,
    actor text NOT NULL REFERENCES staff(username),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    departure timestamp,
    arrival timestamp,
    outcome text,
    reason text,
    comment text,
    FOREIGN KEY (version_id, trip_code, service_date)
        REFERENCES trip_record(version_id, trip_code, service_date)
);
CREATE INDEX IF NOT EXISTS trip_audit_record_idx ON trip_audit(version_id, trip_code, service_date, id DESC);
