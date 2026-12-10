package com.munnar.ridecompanion;

import android.location.Location;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONObject;

import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.net.URL;
import java.net.URLEncoder;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

public final class RideFirebaseUploader {

    private static final String TAG = "RideFirebaseUploader";

    private static final long MAX_FIX_AGE_MS = 10000L;
    private static final float MAX_ACCURACY_M = 40.0f;
    private static final int TIMEOUT_MS = 8000;

    private static final ExecutorService worker =
        Executors.newSingleThreadExecutor();

    private static final AtomicBoolean busy =
        new AtomicBoolean(false);

    private static volatile Session session;

    private static volatile long retryAfter = 0L;

    // Process-lifetime diagnostics. Never store credentials.
    private static final AtomicLong fixesReceived = new AtomicLong();
    private static final AtomicLong fixesSkipped = new AtomicLong();
    private static final AtomicLong uploadAttempts = new AtomicLong();
    private static final AtomicLong uploadSuccesses = new AtomicLong();
    private static final AtomicLong uploadFailures = new AtomicLong();

    private static volatile long lastFixAt = 0L;
    private static volatile long lastUploadAt = 0L;
    private static volatile float lastAccuracy = -1f;
    private static volatile int lastHttpStatus = 0;
    private static volatile int lastTokenHttpStatus = 0;
    private static volatile String lastError = "None";
    private static volatile String lastSkipReason = "None";
    private static volatile String lastEvent = "Waiting for GPS";

    private static void skip(String reason) {
        fixesSkipped.incrementAndGet();
        lastSkipReason = reason;
        lastEvent = reason;
    }

    public static JSONObject getDiagnostics() throws Exception {
        JSONObject result = new JSONObject();

        result.put("configured", isConfigured());
        result.put("tracking", RideLocationService.isTracking());
        result.put("uploadBusy", busy.get());
        result.put("fixesReceived", fixesReceived.get());
        result.put("fixesSkipped", fixesSkipped.get());
        result.put("uploadAttempts", uploadAttempts.get());
        result.put("uploadSuccesses", uploadSuccesses.get());
        result.put("uploadFailures", uploadFailures.get());
        result.put("lastFixAt", lastFixAt);
        result.put("lastUploadAt", lastUploadAt);
        result.put("lastAccuracy", lastAccuracy);
        result.put("lastHttpStatus", lastHttpStatus);
        result.put("lastTokenHttpStatus", lastTokenHttpStatus);
        result.put("lastError", lastError);
        result.put("lastSkipReason", lastSkipReason);
        result.put("lastEvent", lastEvent);

        return result;
    }

    private static final class Session {
        String dbUrl;
        String apiKey;
        String group;
        String uid;
        String name;
        String role;
        String idToken;
        String refreshToken;
        long expiresAt;
        long lastPublishedElapsedNanos;
    }

    private RideFirebaseUploader() {}

    private static String encode(String value)
            throws Exception {

        return URLEncoder.encode(value, "UTF-8")
            .replace("+", "%20");
    }

    private static long getFixAgeMs(Location location) {
        long elapsedNanos =
            SystemClock.elapsedRealtimeNanos() -
            location.getElapsedRealtimeNanos();

        if (elapsedNanos < 0) return -1L;

        return elapsedNanos / 1000000L;
    }

    private static boolean validKey(String value) {
        return value != null &&
            !value.isEmpty() &&
            !value.matches(".*[.#$\\[\\]/].*");
    }

    public static synchronized void configure(
            JSONObject config) throws Exception {

        Session next = new Session();

        next.dbUrl = config.getString("dbUrl")
            .replaceAll("/+$", "");

        URL url = new URL(next.dbUrl);

        String host = url.getHost();

        if (!"https".equals(url.getProtocol()) ||
            !(host.endsWith(".firebaseio.com") ||
              host.endsWith(".firebasedatabase.app")) ||
            url.getUserInfo() != null ||
            url.getQuery() != null ||
            url.getRef() != null ||
            url.getPort() != -1 ||
            !url.getPath().isEmpty()) {

            throw new IllegalArgumentException(
                "Invalid Firebase database URL."
            );
        }

        next.apiKey = config.getString("apiKey");
        next.group = config.getString("group");
        next.uid = config.getString("uid");
        next.name = config.getString("name");
        next.role = config.getString("role");
        next.idToken = config.getString("idToken");
        next.refreshToken = config.getString("refreshToken");
        next.expiresAt = config.getLong("expiresAt");

        if (!validKey(next.group) ||
            !validKey(next.uid) ||
            !("leader".equals(next.role) ||
              "crew".equals(next.role))) {

            throw new IllegalArgumentException(
                "Invalid crew configuration."
            );
        }

        session = next;
        retryAfter = 0L;
        lastEvent = "Firebase session configured";
        Log.i(TAG, "Crew sharing configured successfully");
    }

    public static synchronized void clearSession() {
        session = null;
    }

    public static synchronized void clearSessionAndDrain(Runnable completed) {
        session = null;

        worker.execute(completed);
    }

    public static boolean isConfigured() {
        return session != null;
    }

    public static synchronized void submit(Location location) {

        fixesReceived.incrementAndGet();

        if (location != null) {
            lastFixAt = location.getTime();
            lastAccuracy = location.hasAccuracy() &&
                Float.isFinite(location.getAccuracy())
                ? location.getAccuracy() : -1f;
        }

        Session current = session;

        if (current == null || location == null) {
            skip(current == null
                ? "Firebase session not configured"
                : "GPS location missing");
            Log.w(TAG, "GPS upload skipped: no session or location");
            return;
        }

        double lat = location.getLatitude();
        double lon = location.getLongitude();

        if (!Double.isFinite(lat) ||
            !Double.isFinite(lon) ||
            lat < -90.0 || lat > 90.0 ||
            lon < -180.0 || lon > 180.0) {
            skip("Invalid GPS coordinates");
            return;
        }

        if (!location.hasAccuracy() ||
            !Float.isFinite(location.getAccuracy()) ||
            location.getAccuracy() > MAX_ACCURACY_M ||
            location.getAccuracy() < 0) {
            skip("GPS accuracy outside accepted range");
            return;
        }

        long age =
            getFixAgeMs(location);

        if (age < 0 || age > MAX_FIX_AGE_MS) {
            skip("GPS fix age rejected: " + age + " ms");
            Log.w(TAG, "GPS upload skipped: invalid fix age=" + age);
            return;
        }

        if (SystemClock.elapsedRealtime() < retryAfter) {
            skip("Waiting for upload retry");
            return;
        }

        if (!busy.compareAndSet(false, true)) {
            skip("Previous upload still running");
            return;
        }

        Location fix = new Location(location);

        worker.execute(() -> {

            try {

                if (session != current ||
                    !RideLocationService.isTracking()) {
                    skip("Session changed or GPS stopped");
                    return;
                }

                publish(current, fix);

                retryAfter = 0L;

            } catch (Exception error) {

                retryAfter =
                    SystemClock.elapsedRealtime() + 5000L;

                uploadFailures.incrementAndGet();
                lastError = error.getClass().getSimpleName();
                lastEvent = "Upload failed";

                // Never log credentials or authenticated URLs.
                Log.w(TAG, "Location upload failed: " +
            error.getClass().getSimpleName());

            } finally {
                busy.set(false);
            }
        });
    }

    public interface TokenCallback {
        void success(JSONObject tokens);
        void failure();
    }

    public static synchronized void getValidTokens(
            String uid,
            String group,
            String dbUrl,
            TokenCallback callback) {

        Session current = session;

        if (current == null ||
            !current.uid.equals(uid) ||
            !current.group.equals(group) ||
            !current.dbUrl.equals(dbUrl.replaceAll("/+$", ""))) {

            callback.failure();
            return;
        }

        worker.execute(() -> {
            try {
                if (session != current) {
                    callback.failure();
                    return;
                }

                if (System.currentTimeMillis() >=
                        current.expiresAt) {

                    refreshToken(current);
                }

                if (session != current) {
                    callback.failure();
                    return;
                }

                JSONObject tokens = new JSONObject();

                tokens.put("idToken", current.idToken);
                tokens.put("refreshToken", current.refreshToken);
                tokens.put("expiresAt", current.expiresAt);

                callback.success(tokens);

            } catch (Exception error) {
                callback.failure();
            }
        });
    }

    private static void refreshToken(Session current)
            throws Exception {

        String endpoint =
            "https://securetoken.googleapis.com/v1/token?key=" +
            encode(current.apiKey);

        String body =
            "grant_type=refresh_token&refresh_token=" +
            encode(current.refreshToken);

        JSONObject response = request(
            endpoint,
            "POST",
            "application/x-www-form-urlencoded",
            body,
            false
        );

        if (session != current) return;

        current.idToken = response.getString("id_token");

        current.refreshToken =
            response.optString(
                "refresh_token",
                current.refreshToken
            );

        current.expiresAt =
            System.currentTimeMillis() +
            response.optLong("expires_in", 3600L) * 1000L
            - 60000L;
    }

    private static void publish(
            Session current, Location fix) throws Exception {

        uploadAttempts.incrementAndGet();
        lastHttpStatus = 0;
        lastEvent = "Preparing Firebase upload";

        if (System.currentTimeMillis() >= current.expiresAt) {
            refreshToken(current);
        }

        if (session != current ||
            !RideLocationService.isTracking()) {
            skip("Session changed before upload");
            return;
        }

        long age =
            getFixAgeMs(fix);

        if (age < 0 || age > MAX_FIX_AGE_MS ||
            fix.getElapsedRealtimeNanos() <= current.lastPublishedElapsedNanos) {
            skip("Expired or duplicate GPS fix");
            return;
        }

        JSONObject rider = new JSONObject();

        rider.put("uid", current.uid);
        rider.put("name", current.name);
        rider.put("role", current.role);
        rider.put("lat", fix.getLatitude());
        rider.put("lon", fix.getLongitude());

        rider.put(
            "speed",
            fix.hasSpeed() &&
                Float.isFinite(fix.getSpeed()) &&
                fix.getSpeed() >= 0
                ? Math.round(fix.getSpeed() * 3.6)
                : JSONObject.NULL
        );

        rider.put("status", "online");
        rider.put("updatedAt", new JSONObject().put(".sv", "timestamp"));

        String endpoint =
            current.dbUrl +
            "/groups/" + encode(current.group) +
            "/riders/" + encode(current.uid) +
            ".json?auth=" + encode(current.idToken) +
            "&print=silent";

        request(
            endpoint,
            "POST",
            "application/json",
            rider.toString(),
            true
        );

        current.lastPublishedElapsedNanos = fix.getElapsedRealtimeNanos();

        uploadSuccesses.incrementAndGet();
        lastUploadAt = System.currentTimeMillis();
        lastError = "None";
        lastEvent = "GPS location uploaded successfully";
        Log.i(TAG, "GPS location uploaded successfully");
    }

    private static JSONObject request(
            String endpoint,
            String method,
            String contentType,
            String body,
            boolean patchOverride) throws Exception {

        HttpURLConnection connection =
            (HttpURLConnection)
                new URL(endpoint).openConnection();

        try {

            connection.setConnectTimeout(TIMEOUT_MS);
            connection.setReadTimeout(TIMEOUT_MS);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod(method);
            connection.setDoOutput(true);

            connection.setRequestProperty(
                "Content-Type",
                contentType
            );

            if (patchOverride) {
                connection.setRequestProperty(
                    "X-HTTP-Method-Override",
                    "PATCH"
                );
            }

            byte[] bytes =
                body.getBytes(StandardCharsets.UTF_8);

            connection.setFixedLengthStreamingMode(
                bytes.length
            );

            try (java.io.OutputStream output =
                    connection.getOutputStream()) {

                output.write(bytes);
            }

            int status = connection.getResponseCode();

            if (patchOverride) {
                lastHttpStatus = status;
            } else {
                lastTokenHttpStatus = status;
            }
            Log.i(TAG, "Firebase HTTP status=" + status +
                ", locationUpload=" + patchOverride);

            if (status < 200 || status >= 300) {
                throw new IllegalStateException(
                    "HTTP " + status
                );
            }

            if (status == 204) return new JSONObject();

            try (
                InputStream input =
                    connection.getInputStream();

                ByteArrayOutputStream output =
                    new ByteArrayOutputStream()
            ) {

                byte[] buffer = new byte[4096];
                int count;

                while ((count = input.read(buffer)) != -1) {
                    output.write(buffer, 0, count);
                }

                String response = new String(
                    output.toByteArray(),
                    StandardCharsets.UTF_8
                );

                return response.isEmpty()
                    ? new JSONObject()
                    : new JSONObject(response);
            }

        } finally {
            connection.disconnect();
        }
    }
}
