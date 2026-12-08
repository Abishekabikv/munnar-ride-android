ALTER TABLE route_requests ADD COLUMN latitude REAL;
ALTER TABLE route_requests ADD COLUMN longitude REAL;

CREATE TRIGGER IF NOT EXISTS enforce_minimum_movement
BEFORE INSERT ON route_requests
WHEN NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL
BEGIN
    SELECT CASE WHEN (
        SELECT
            12742000 * asin(min(1.0, sqrt(
                pow(sin((NEW.latitude - latitude) * pi() / 360), 2)
                + cos(latitude * pi() / 180)
                * cos(NEW.latitude * pi() / 180)
                * pow(sin((NEW.longitude - longitude) * pi() / 360), 2)
            )))
        FROM route_requests
        WHERE rider_uid = NEW.rider_uid
          AND latitude IS NOT NULL
          AND longitude IS NOT NULL
          AND request_day = NEW.request_day
        ORDER BY id DESC
        LIMIT 1
    ) < 50
    THEN RAISE(ABORT, 'INSUFFICIENT_MOVEMENT')
    END;
END;
