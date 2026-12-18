package com.munnar.ridecompanion;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.location.LocationManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

@CapacitorPlugin(
    name = "RideLocation",
    permissions = {
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }
        ),
        @Permission(
            alias = "notifications",
            strings = {
                Manifest.permission.POST_NOTIFICATIONS
            }
        )
    }
)
public class RideLocationPlugin extends Plugin {

    private BroadcastReceiver locationReceiver;

    @Override
    public void load() {

        locationReceiver = new BroadcastReceiver() {

            @Override
            public void onReceive(
                    Context context, Intent intent) {

                if (RideLocationService.ACTION_LOCATION
                        .equals(intent.getAction())) {

                    JSObject data = new JSObject();

                    putNumber(data, "latitude", intent);
                    putNumber(data, "longitude", intent);
                    putNumber(data, "accuracy", intent);
                    putNumber(data, "speed", intent);
                    putNumber(data, "heading", intent);
                    putNumber(data, "altitude", intent);

                    data.put(
                        "timestamp",
                        intent.getLongExtra(
                            "timestamp",
                            System.currentTimeMillis()
                        )
                    );

                    notifyListeners("locationUpdate", data);

                } else if (
                    RideLocationService.ACTION_STATE
                        .equals(intent.getAction())) {

                    JSObject data = new JSObject();
                    data.put(
                        "active",
                        intent.getBooleanExtra("active", false)
                    );

                    notifyListeners("trackingState", data);
                }
            }
        };

        IntentFilter filter = new IntentFilter();

        filter.addAction(
            RideLocationService.ACTION_LOCATION
        );

        filter.addAction(
            RideLocationService.ACTION_STATE
        );

        ContextCompat.registerReceiver(
            getContext(),
            locationReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    private void putNumber(
            JSObject data, String key, Intent intent) {

        double value = intent.getDoubleExtra(
            key, Double.NaN
        );

        data.put(
            key,
            Double.isFinite(value)
                ? value : JSONObject.NULL
        );
    }

    @PluginMethod
    public void startTracking(PluginCall call) {

        if (getPermissionState("location")
                != PermissionState.GRANTED) {

            requestPermissionForAlias(
                "location",
                call,
                "locationPermissionCallback"
            );

            return;
        }

        checkNotificationPermission(call);
    }

    @PermissionCallback
    private void locationPermissionCallback(
            PluginCall call) {

        if (getPermissionState("location")
                != PermissionState.GRANTED) {

            call.reject(
                "Precise location permission is required."
            );

            return;
        }

        checkNotificationPermission(call);
    }

    private void checkNotificationPermission(
            PluginCall call) {

        if (Build.VERSION.SDK_INT >=
                Build.VERSION_CODES.TIRAMISU &&
            getPermissionState("notifications")
                != PermissionState.GRANTED) {

            requestPermissionForAlias(
                "notifications",
                call,
                "notificationPermissionCallback"
            );

            return;
        }

        startNativeService(call);
    }

    @PermissionCallback
    private void notificationPermissionCallback(
            PluginCall call) {

        // Notification denial must not prevent GPS tracking.
        startNativeService(call);
    }

    private void startNativeService(PluginCall call) {

        getActivity().runOnUiThread(() -> {

            try {

                LocationManager manager =
                    (LocationManager) getContext()
                        .getSystemService(
                            Context.LOCATION_SERVICE
                        );

                if (manager == null ||
                    !manager.isProviderEnabled(
                        LocationManager.GPS_PROVIDER)) {

                    call.reject(
                        "Enable GPS in Android settings."
                    );

                    return;
                }

                Intent intent = new Intent(
                    getContext(),
                    RideLocationService.class
                );

                ContextCompat.startForegroundService(
                    getContext(),
                    intent
                );

                JSObject result = new JSObject();
                result.put("startRequested", true);

                call.resolve(result);

            } catch (Exception error) {

                call.reject(
                    "Unable to start native GPS tracking.",
                    error
                );
            }
        });
    }

    @PluginMethod
    public void configureCrewSharing(PluginCall call) {

        try {
            RideFirebaseUploader.configure(call.getData());

            JSObject result = new JSObject();
            result.put("configured", true);

            call.resolve(result);

        } catch (Exception error) {
            call.reject("Invalid native crew configuration.");
        }
    }

    @PluginMethod
    public void stopCrewSharing(PluginCall call) {

        RideFirebaseUploader.clearSessionAndDrain(() -> {
            JSObject result = new JSObject();
            result.put("configured", false);

            call.resolve(result);
        });
    }

    @PluginMethod
    public void getCrewTokens(PluginCall call) {

        String uid = call.getString("uid", "");
        String group = call.getString("group", "");
        String dbUrl = call.getString("dbUrl", "");

        RideFirebaseUploader.getValidTokens(
            uid,
            group,
            dbUrl,
            new RideFirebaseUploader.TokenCallback() {

                @Override
                public void success(JSONObject tokens) {

                    JSObject result = new JSObject();

                    result.put(
                        "idToken",
                        tokens.optString("idToken")
                    );

                    result.put(
                        "refreshToken",
                        tokens.optString("refreshToken")
                    );

                    result.put(
                        "expiresAt",
                        tokens.optLong("expiresAt")
                    );

                    call.resolve(result);
                }

                @Override
                public void failure() {
                    call.reject(
                        "Native crew token unavailable."
                    );
                }
            }
        );
    }

    @PluginMethod
    public void getFirebaseDiagnostics(PluginCall call) {
        try {
            JSObject result = new JSObject(
                RideFirebaseUploader.getDiagnostics().toString()
            );

            call.resolve(result);

        } catch (Exception error) {
            call.reject("Unable to read Firebase diagnostics.");
        }
    }

    @PluginMethod
    public void getCrewSharingState(PluginCall call) {

        JSObject result = new JSObject();

        result.put(
            "configured",
            RideFirebaseUploader.isConfigured()
        );

        result.put(
            "tracking",
            RideLocationService.isTracking()
        );

        call.resolve(result);
    }

    @PluginMethod
    public void consumeGpsStopRequest(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            boolean pending = false;

            if (getActivity() instanceof MainActivity) {
                pending = ((MainActivity) getActivity())
                    .consumeGpsStopRequest();
            }

            JSObject result = new JSObject();
            result.put("pending", pending);
            call.resolve(result);
        });
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);

        notifyListeners(
            "gpsActivityResumed",
            new JSObject(),
            true
        );
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();

        notifyListeners(
            "gpsActivityResumed",
            new JSObject(),
            true
        );
    }

    @PluginMethod
    public void getTrackingState(PluginCall call) {
        JSObject result = new JSObject();

        result.put(
            "active",
            RideLocationService.isTracking()
        );

        call.resolve(result);
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {

        try {

            getContext().stopService(
                new Intent(
                    getContext(),
                    RideLocationService.class
                )
            );

            JSObject result = new JSObject();
            result.put("active", false);

            call.resolve(result);

        } catch (Exception error) {

            call.reject(
                "Unable to stop GPS tracking.",
                error
            );
        }
    }

    @Override
    protected void handleOnDestroy() {

        if (locationReceiver != null) {

            try {
                getContext().unregisterReceiver(
                    locationReceiver
                );
            } catch (IllegalArgumentException ignored) {
            }

            locationReceiver = null;
        }

        super.handleOnDestroy();
    }
}
