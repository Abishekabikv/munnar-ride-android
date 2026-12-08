CREATE TABLE IF NOT EXISTS route_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rider_uid TEXT NOT NULL,
    request_day TEXT NOT NULL,
    requested_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_requests_day
ON route_requests(request_day);

CREATE INDEX IF NOT EXISTS idx_requests_rider_day
ON route_requests(rider_uid, request_day);

CREATE INDEX IF NOT EXISTS idx_requests_rider_time
ON route_requests(rider_uid, requested_at);

CREATE TRIGGER IF NOT EXISTS enforce_route_quota
BEFORE INSERT ON route_requests
BEGIN
    SELECT CASE WHEN (
        SELECT COUNT(*)
        FROM route_requests
        WHERE request_day = NEW.request_day
    ) >= 180
    THEN RAISE(ABORT, 'CREW_DAILY_LIMIT')
    END;

    SELECT CASE WHEN (
        SELECT COUNT(*)
        FROM route_requests
        WHERE rider_uid = NEW.rider_uid
        AND request_day = NEW.request_day
    ) >= 30
    THEN RAISE(ABORT, 'RIDER_DAILY_LIMIT')
    END;

    SELECT CASE WHEN EXISTS (
        SELECT 1
        FROM route_requests
        WHERE rider_uid = NEW.rider_uid
        AND requested_at > NEW.requested_at - 120
    )
    THEN RAISE(ABORT, 'REFRESH_TOO_SOON')
    END;
END;
