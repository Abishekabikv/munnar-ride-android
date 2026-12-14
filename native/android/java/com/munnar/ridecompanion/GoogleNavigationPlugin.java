package com.munnar.ridecompanion;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.RectF;
import android.view.View;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.CameraUpdateFactory;
import com.google.android.gms.maps.model.LatLngBounds;
import com.google.android.libraries.navigation.RouteSegment;
import com.google.android.gms.maps.GoogleMap.CameraPerspective;
import com.google.android.gms.maps.model.BitmapDescriptorFactory;
import com.google.android.gms.maps.model.LatLng;
import com.google.android.gms.maps.model.Marker;
import com.google.android.gms.maps.model.MarkerOptions;
import com.google.android.libraries.navigation.AudioGuidanceSettings;
import com.google.android.libraries.navigation.NavigationApi;
import com.google.android.libraries.navigation.NavigationFragment;
import com.google.android.libraries.navigation.Navigator;
import com.google.android.libraries.navigation.RoutingOptions;
import com.google.android.libraries.navigation.TimeAndDistance;
import com.google.android.libraries.navigation.Waypoint;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@CapacitorPlugin(
    name = "GoogleNavigation",
    permissions = {
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }
        )
    }
)
public class GoogleNavigationPlugin extends Plugin {

    private NavigationFragment navigationFragment;
    private Navigator navigator;
    private PluginCall pendingShowCall;
    private boolean voiceEnabled = true;

    private static final String NAV_PREFS = "ride_navigation";
    private static final String PREF_VOICE = "voice_enabled";

    private void restoreVoicePreference() {
        voiceEnabled = getContext()
            .getSharedPreferences(NAV_PREFS, Context.MODE_PRIVATE)
            .getBoolean(PREF_VOICE, true);
    }

    private void saveVoicePreference() {
        getContext()
            .getSharedPreferences(NAV_PREFS, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(PREF_VOICE, voiceEnabled)
            .apply();
    }
    public static final String ACTION_OPEN_NAVIGATION =
        "com.munnar.ridecompanion.OPEN_NAVIGATION";

    private static boolean notificationConfigured = false;

    private void configureNavigationNotification() {
        if (notificationConfigured) return;

        Intent resumeIntent = new Intent(
            getContext(), MainActivity.class
        );

        resumeIntent.setAction(ACTION_OPEN_NAVIGATION);

        resumeIntent.setFlags(
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );

        try {
            NavigationApi.initForegroundServiceManagerMessageAndIntent(
                getActivity().getApplication(),
                null,
                "Munnar Ride Companion",
                resumeIntent
            );

            notificationConfigured = true;

        } catch (Exception error) {
            android.util.Log.w(
                "GoogleNavigation",
                "Navigation notification configuration unavailable",
                error
            );
        }
    }

    private boolean mapReady = false;
    private boolean routeReady = false;
    private int remainingWaypoints = 0;
    private final List<JSONObject> routeDestinations =
        new ArrayList<>();
    private boolean guidanceActive = false;

    private boolean syncGuidanceState() {
        guidanceActive =
            navigator != null && navigator.isGuidanceRunning();
        return guidanceActive;
    }

    private final Navigator.RemainingTimeOrDistanceChangedListener
        routeProgressListener = () -> publishRouteProgress();

    private final Navigator.ArrivalListener arrivalListener = event -> {
        if (!guidanceActive || remainingWaypoints <= 0) return;

        remainingWaypoints--;

        if (!routeDestinations.isEmpty()) {
            routeDestinations.remove(0);
        }

        boolean completed = remainingWaypoints == 0;

        if (completed) {
            guidanceActive = false;
            routeReady = false;

            navigator.removeRemainingTimeOrDistanceChangedListener(
                routeProgressListener
            );

            navigator.stopGuidance();
            navigator.clearDestinations();

            if (navigationFragment != null) {
                navigationFragment.setHeaderEnabled(false);
            }
        } else {
            navigator.continueToNextDestination();
        }

        JSObject data = new JSObject();
        data.put("completed", completed);
        data.put("remainingWaypoints", remainingWaypoints);

        notifyListeners("destinationArrival", data);

        if (!completed) {
            publishRouteProgress();
        }
    };

    private void publishRouteProgress() {
        if (navigator == null || !routeReady) return;

        try {
            List<TimeAndDistance> estimates =
                navigator.getTimeAndDistanceList();

            if (estimates == null || estimates.isEmpty()) return;

            TimeAndDistance total =
                estimates.get(estimates.size() - 1);

            JSObject data = new JSObject();
            data.put("distanceMeters", total.getMeters());
            data.put("durationSeconds", total.getSeconds());

            notifyListeners("routeProgress", data);

        } catch (Exception error) {
            android.util.Log.w(
                "GoogleNavigation",
                "Route progress unavailable",
                error
            );
        }
    }
    private final Map<String, Marker> crewMarkers = new HashMap<>();

    @PluginMethod
    public void showMap(PluginCall call) {
        pendingShowCall = call;

        if (ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias(
                "location", call, "locationPermsCallback"
            );
            return;
        }

        initializeNavigation();
    }

    @PermissionCallback
    private void locationPermsCallback(PluginCall call) {
        if (ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {
            call.reject("Location permission is required for navigation.");
            pendingShowCall = null;
            return;
        }

        initializeNavigation();
    }

    private void initializeNavigation() {
        getActivity().runOnUiThread(() -> {
            View container = getActivity().findViewById(
                R.id.native_navigation_container
            );

            if (container == null) {
                rejectPending("Native navigation container was not found.");
                return;
            }

            container.setVisibility(View.VISIBLE);
            getBridge().getWebView().setBackgroundColor(Color.TRANSPARENT);

            configureNavigationNotification();

            if (navigationFragment == null) {
                navigationFragment = NavigationFragment.newInstance();

                getActivity().getSupportFragmentManager()
                    .beginTransaction()
                    .replace(
                        R.id.native_navigation_container,
                        navigationFragment,
                        "google_navigation"
                    )
                    .commit();
            }

            if (navigator != null) {
                if (mapReady) {
                    navigationFragment.setHeaderEnabled(syncGuidanceState());
                    navigationFragment.setEtaCardEnabled(false);
                    applyAudioSettings();
                    publishRouteProgress();
                    resolvePending();
                } else {
                    waitForNavigationMap();
                }
                return;
            }

            NavigationApi.getNavigator(
                getActivity(),
                new NavigationApi.NavigatorListener() {
                    @Override
                    public void onNavigatorReady(Navigator readyNavigator) {
                        navigator = readyNavigator;
                        restoreVoicePreference();
                        syncGuidanceState();

                        navigationFragment.setHeaderEnabled(guidanceActive);
                        navigationFragment.setEtaCardEnabled(false);
                        navigationFragment.setRecenterButtonEnabled(false);

                        applyAudioSettings();
                        waitForNavigationMap();
                    }

                    @Override
                    public void onError(@NavigationApi.ErrorCode int errorCode) {
                        rejectPending(
                            "Google Navigation initialization failed. Error: "
                                + errorCode
                        );
                    }
                }
            );
        });
    }

    private void waitForNavigationMap() {
        if (navigationFragment == null) {
            rejectPending("Navigation map fragment is unavailable.");
            return;
        }

        navigationFragment.getMapAsync(map -> {
            mapReady = true;
            map.followMyLocation(CameraPerspective.TILTED);
            configureCrewMarkerClicks(map);
            resolvePending();
        });
    }

    @PluginMethod
    public void updateTouchRegions(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                if (!(getBridge().getWebView() instanceof NavigationWebView)) {
                    call.reject("Navigation WebView is unavailable.");
                    return;
                }

                NavigationWebView webView =
                    (NavigationWebView) getBridge().getWebView();

                View container = getActivity().findViewById(
                    R.id.native_navigation_container
                );

                if (container == null ||
                        container.getVisibility() != View.VISIBLE) {
                    call.resolve();
                    return;
                }

                JSArray regions = call.getArray("regions");

                double viewportWidth =
                    call.getDouble("viewportWidth", 0.0);

                if (regions == null || viewportWidth <= 0 ||
                        webView.getWidth() <= 0) {
                    call.reject("Invalid navigation touch regions.");
                    return;
                }

                float scale =
                    (float) (webView.getWidth() / viewportWidth);

                List<RectF> rectangles = new ArrayList<>();

                for (int i = 0; i < regions.length(); i++) {
                    JSONObject region = regions.getJSONObject(i);

                    rectangles.add(new RectF(
                        (float) region.getDouble("left") * scale,
                        (float) region.getDouble("top") * scale,
                        (float) region.getDouble("right") * scale,
                        (float) region.getDouble("bottom") * scale
                    ));
                }

                webView.setControlRegions(rectangles);
                webView.setNavigationTouchEnabled(true);

                double bottomPadding =
                    call.getDouble("bottomPadding", 0.0);

                int paddingBottom = Math.max(
                    0,
                    Math.min(
                        Math.round((float) bottomPadding * scale),
                        webView.getHeight() / 2
                    )
                );

                if (navigationFragment != null && mapReady) {
                    navigationFragment.getMapAsync(map -> {
                        if (container.getVisibility() == View.VISIBLE) {
                            map.setPadding(0, 0, 0, paddingBottom);
                        }
                    });
                }

                call.resolve();

            } catch (Exception error) {
                call.reject("Unable to update touch regions.", error);
            }
        });
    }

    @PluginMethod
    public void hideMap(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            View container = getActivity().findViewById(
                R.id.native_navigation_container
            );

            if (container != null) {
                container.setVisibility(View.GONE);
            }

            if (getBridge().getWebView() instanceof NavigationWebView) {
                ((NavigationWebView) getBridge().getWebView())
                    .setNavigationTouchEnabled(false);
            }

            getBridge().getWebView().setBackgroundColor(
                Color.rgb(5, 5, 7)
            );

            call.resolve();
        });
    }

    @PluginMethod
    public void setDestinations(PluginCall call) {
        if (navigator == null) {
            call.reject("Google Navigation is not initialized. Open the navigation screen first.");
            return;
        }

        if (syncGuidanceState()) {
            call.reject("Stop navigation before modifying destinations.");
            return;
        }

        JSArray destinations = call.getArray("destinations");

        if (destinations == null || destinations.length() == 0) {
            call.reject("At least one destination is required.");
            return;
        }

        List<Waypoint> waypoints = new ArrayList<>();
        List<JSONObject> requestedDestinations =
            new ArrayList<>();

        try {
            for (int i = 0; i < destinations.length(); i++) {
                JSONObject item = destinations.getJSONObject(i);

                double lat = item.getDouble("lat");
                double lon = item.getDouble("lon");

                if (!Double.isFinite(lat) || !Double.isFinite(lon)
                        || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
                    call.reject("Invalid destination coordinates.");
                    return;
                }

                waypoints.add(
                    Waypoint.builder().setLatLng(lat, lon).build()
                );

                JSONObject destination = new JSONObject();
                destination.put("lat", lat);
                destination.put("lon", lon);
                destination.put(
                    "name", item.optString("name", "Destination")
                );
                destination.put(
                    "address", item.optString("address", "")
                );

                requestedDestinations.add(destination);
            }
        } catch (Exception error) {
            call.reject("Could not read destination coordinates.", error);
            return;
        }

        routeReady = false;

        RoutingOptions options = new RoutingOptions();
        options.travelMode(RoutingOptions.TravelMode.TWO_WHEELER);

        navigator.setDestinations(
            waypoints,
            options,
            routeDescription -> getActivity().runOnUiThread(() -> {
                if (routeDescription.getRouteStatus()
                        == Navigator.RouteStatus.OK) {
                    routeReady = true;
                    remainingWaypoints = waypoints.size();
                    routeDestinations.clear();
                    routeDestinations.addAll(requestedDestinations);

                    if (navigationFragment != null) {
                        navigationFragment.getMapAsync(map -> {
                            try {
                                if (syncGuidanceState()) {
                                    map.followMyLocation(
                                        CameraPerspective.TILTED
                                    );
                                } else {
                                    fitFullRoute(map);
                                }
                            } catch (Exception error) {
                                android.util.Log.w(
                                    "GoogleNavigation",
                                    "Route overview unavailable",
                                    error
                                );
                            }
                        });
                    }

                    JSObject result = new JSObject();
                    result.put("success", true);
                    result.put("destinationCount", waypoints.size());

                    try {
                        List<TimeAndDistance> estimates =
                            navigator.getTimeAndDistanceList();

                        if (estimates != null && !estimates.isEmpty()) {
                            TimeAndDistance total =
                                estimates.get(estimates.size() - 1);

                            result.put("distanceMeters", total.getMeters());
                            result.put("durationSeconds", total.getSeconds());
                        }
                    } catch (Exception error) {
                        android.util.Log.w(
                            "GoogleNavigation",
                            "Route estimates unavailable",
                            error
                        );
                    }

                    call.resolve(result);
                } else {
                    call.reject(
                        "Google could not calculate the motorcycle route: "
                            + routeDescription.getRouteStatus()
                    );
                }
            })
        );
    }


    private void configureCrewMarkerClicks(GoogleMap map) {
        map.setOnMarkerClickListener(marker -> {
            Object tag = marker.getTag();
            if (tag instanceof String) {
                JSObject data = new JSObject();
                data.put("uid", (String) tag);
                notifyListeners("crewMarkerClick", data);
                return true;
            }
            return false;
        });
    }

    @PluginMethod
    public void updateCrewMarkers(PluginCall call) {
        JSArray riders = call.getArray("riders");
        if (riders == null) {
            call.reject("Crew rider list is missing.");
            return;
        }

        getActivity().runOnUiThread(() -> {
            if (navigationFragment == null) {
                call.reject("Navigation map is not initialized.");
                return;
            }

            navigationFragment.getMapAsync(map -> {
                configureCrewMarkerClicks(map);
                Set<String> visibleIds = new HashSet<>();

                try {
                    for (int i = 0; i < riders.length(); i++) {
                        JSONObject rider = riders.getJSONObject(i);
                        String uid = rider.getString("uid");
                        double lat = rider.getDouble("lat");
                        double lon = rider.getDouble("lon");

                        if (!Double.isFinite(lat) || !Double.isFinite(lon)
                                || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
                            continue;
                        }

                        boolean leader = rider.optBoolean("leader", false);
                        boolean stale = rider.optBoolean("stale", false);
                        String name = rider.optString("name", "Crew rider");
                        String role = leader ? "LEADER" : "CREW";
                        String status = stale ? "Offline / stale" : "Online";

                        visibleIds.add(uid);
                        Marker marker = crewMarkers.get(uid);

                        if (marker == null) {
                            MarkerOptions options = new MarkerOptions()
                                .position(new LatLng(lat, lon))
                                .title(name)
                                .snippet(role + " · " + status)
                                .icon(BitmapDescriptorFactory.defaultMarker(
                                    leader
                                        ? BitmapDescriptorFactory.HUE_ORANGE
                                        : BitmapDescriptorFactory.HUE_AZURE
                                ))
                                .alpha(stale ? 0.5f : 1.0f);

                            marker = map.addMarker(options);
                            if (marker != null) {
                                marker.setTag(uid);
                                crewMarkers.put(uid, marker);
                            }
                        } else {
                            marker.setPosition(new LatLng(lat, lon));
                            marker.setTitle(name);
                            marker.setSnippet(role + " · " + status);
                            marker.setAlpha(stale ? 0.5f : 1.0f);
                            marker.setIcon(BitmapDescriptorFactory.defaultMarker(
                                leader
                                    ? BitmapDescriptorFactory.HUE_ORANGE
                                    : BitmapDescriptorFactory.HUE_AZURE
                            ));
                        }
                    }

                    Set<String> removedIds = new HashSet<>(crewMarkers.keySet());
                    removedIds.removeAll(visibleIds);

                    for (String uid : removedIds) {
                        Marker marker = crewMarkers.remove(uid);
                        if (marker != null) marker.remove();
                    }

                    call.resolve();
                } catch (Exception error) {
                    call.reject("Could not update native crew markers.", error);
                }
            });
        });
    }

    @PluginMethod
    public void startGuidance(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                if (navigator == null || !routeReady) {
                    call.reject("Calculate a Google route first.");
                    return;
                }

                if (syncGuidanceState()) {
                    applyAudioSettings();
                    call.resolve();
                    return;
                }

                applyAudioSettings();
                navigator.removeRemainingTimeOrDistanceChangedListener(
                    routeProgressListener
                );

                if (navigationFragment != null) {
                    navigationFragment.setHeaderEnabled(true);
                    navigationFragment.setEtaCardEnabled(false);
                }

                navigator.removeArrivalListener(arrivalListener);
                navigator.addArrivalListener(arrivalListener);

                navigator.startGuidance();
                syncGuidanceState();
                applyAudioSettings();

                navigator.addRemainingTimeOrDistanceChangedListener(
                    30,
                    100,
                    routeProgressListener
                );

                publishRouteProgress();

                if (navigationFragment != null) {
                    navigationFragment.getMapAsync(
                        map -> map.followMyLocation(
                            CameraPerspective.TILTED
                        )
                    );
                }

                call.resolve();

            } catch (Exception error) {
                syncGuidanceState();
                call.reject("Unable to start Google guidance.", error);
            }
        });
    }

    @PluginMethod
    public void clearRoute(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                if (navigator == null) {
                    call.reject("Navigation is not ready.");
                    return;
                }

                guidanceActive = false;
                routeReady = false;
                remainingWaypoints = 0;
                routeDestinations.clear();

                navigator.removeArrivalListener(arrivalListener);

                navigator.removeRemainingTimeOrDistanceChangedListener(
                    routeProgressListener
                );

                navigator.stopGuidance();
                navigator.clearDestinations();

                if (navigationFragment != null) {
                    navigationFragment.setHeaderEnabled(false);
                    navigationFragment.setEtaCardEnabled(false);

                    navigationFragment.getMapAsync(map -> {
                        map.followMyLocation(
                            CameraPerspective.TILTED
                        );
                    });
                }

                call.resolve();

            } catch (Exception error) {
                call.reject("Unable to clear route.", error);
            }
        });
    }

    @PluginMethod
    public void stopGuidance(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                guidanceActive = false;

                if (navigator != null) {
                    navigator.removeArrivalListener(arrivalListener);

                    navigator.removeRemainingTimeOrDistanceChangedListener(
                        routeProgressListener
                    );

                    navigator.stopGuidance();
                    syncGuidanceState();

                    if (navigationFragment != null) {
                        navigationFragment.setHeaderEnabled(false);
                    }
                }
                call.resolve();
            } catch (Exception error) {
                call.reject("Unable to stop navigation.", error);
            }
        });
    }

    @PluginMethod
    public void setMuted(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                if (navigator == null) {
                    call.reject("Navigation is not ready.");
                    return;
                }

                boolean previousVoiceEnabled = voiceEnabled;
                voiceEnabled = !call.getBoolean("muted", false);

                try {
                    applyAudioSettings();
                } catch (Exception error) {
                    voiceEnabled = previousVoiceEnabled;
                    throw error;
                }

                JSObject result = new JSObject();
                saveVoicePreference();
                result.put("muted", !voiceEnabled);
                result.put("voiceEnabled", voiceEnabled);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Unable to change voice guidance.", error);
            }
        });
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);

        if (intent != null &&
                ACTION_OPEN_NAVIGATION.equals(intent.getAction())) {
            notifyListeners(
                "navigationOpenRequested", new JSObject(), true
            );
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        notifyListeners("navigationActivityResumed", new JSObject());
    }

    @PluginMethod
    public void consumeNavigationOpenRequest(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            boolean pending = false;

            if (getActivity() instanceof MainActivity) {
                pending = ((MainActivity) getActivity())
                    .consumeNavigationOpenRequest();
            }

            JSObject result = new JSObject();
            result.put("pending", pending);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void getNavigationState(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject result = new JSObject();
            result.put("mapReady", mapReady);
            result.put("routeReady", routeReady);
            result.put("guidanceActive", syncGuidanceState());
            result.put("voiceEnabled", voiceEnabled);
            result.put("remainingWaypoints", remainingWaypoints);

            JSArray destinations = new JSArray();

            for (JSONObject destination : routeDestinations) {
                destinations.put(destination);
            }

            result.put("destinations", destinations);

            if (navigator != null &&
                    (routeReady || guidanceActive)) {
                try {
                    List<TimeAndDistance> estimates =
                        navigator.getTimeAndDistanceList();

                    if (estimates != null && !estimates.isEmpty()) {
                        TimeAndDistance total =
                            estimates.get(estimates.size() - 1);

                        result.put("distanceMeters", total.getMeters());
                        result.put("durationSeconds", total.getSeconds());
                    }
                } catch (Exception error) {
                    android.util.Log.w(
                        "GoogleNavigation",
                        "Route recovery estimates unavailable",
                        error
                    );
                }
            }

            call.resolve(result);
        });
    }

    private void applyAudioSettings() {
        if (navigator == null) return;

        AudioGuidanceSettings.GuidanceMode mode = voiceEnabled
            ? AudioGuidanceSettings.GuidanceMode.VOICE_ALERTS_AND_GUIDANCE
            : AudioGuidanceSettings.GuidanceMode.SILENT;

        navigator.setAudioGuidanceSettings(
            AudioGuidanceSettings.builder()
                .setGuidanceMode(mode)
                .setBluetoothAudioEnabled(voiceEnabled)
                .setVibrationEnabled(voiceEnabled)
                .build()
        );
    }

    private void fitFullRoute(GoogleMap map) {
        if (navigator == null || !routeReady) {
            throw new IllegalStateException("No route available.");
        }

        List<RouteSegment> segments = navigator.getRouteSegments();

        LatLngBounds.Builder bounds = new LatLngBounds.Builder();
        int pointCount = 0;

        if (segments != null) {
            for (RouteSegment segment : segments) {
                if (segment == null) continue;

                List<LatLng> points = segment.getLatLngs();

                if (points == null) continue;

                for (LatLng point : points) {
                    if (point == null) continue;
                    bounds.include(point);
                    pointCount++;
                }
            }
        }

        if (pointCount < 2) {
            navigationFragment.showRouteOverview();
            return;
        }

        int padding = Math.round(
            32 * getContext().getResources()
                .getDisplayMetrics().density
        );

        map.moveCamera(
            CameraUpdateFactory.newLatLngBounds(
                bounds.build(), padding
            )
        );
    }

    @PluginMethod
    public void showFullRoute(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (navigationFragment == null ||
                !mapReady || !routeReady) {
                call.reject("Calculate a route first.");
                return;
            }

            navigationFragment.getMapAsync(map -> {
                try {
                    fitFullRoute(map);
                    call.resolve();
                } catch (Exception error) {
                    call.reject(
                        "Unable to display full route.", error
                    );
                }
            });
        });
    }

    @PluginMethod
    public void recenter(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                if (navigationFragment == null || !mapReady) {
                    call.reject("Navigation map is not ready.");
                    return;
                }

                navigationFragment.getMapAsync(map -> {
                    try {
                        map.followMyLocation(CameraPerspective.TILTED);
                        call.resolve();
                    } catch (Exception error) {
                        call.reject("Unable to recenter map.", error);
                    }
                });
            } catch (Exception error) {
                call.reject("Unable to access navigation map.", error);
            }
        });
    }

    private void resolvePending() {
        if (pendingShowCall != null) {
            pendingShowCall.resolve();
            pendingShowCall = null;
        }
    }

    private void rejectPending(String message) {
        if (pendingShowCall != null) {
            pendingShowCall.reject(message);
            pendingShowCall = null;
        }
    }
}
