package com.munnar.ridecompanion;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Color;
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
    private boolean mapReady = false;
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

                        navigationFragment.setHeaderEnabled(false);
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
    public void hideMap(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            View container = getActivity().findViewById(
                R.id.native_navigation_container
            );

            if (container != null) {
                container.setVisibility(View.GONE);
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

        JSArray destinations = call.getArray("destinations");

        if (destinations == null || destinations.length() == 0) {
            call.reject("At least one destination is required.");
            return;
        }

        List<Waypoint> waypoints = new ArrayList<>();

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
            }
        } catch (Exception error) {
            call.reject("Could not read destination coordinates.", error);
            return;
        }

        RoutingOptions options = new RoutingOptions();
        options.travelMode(RoutingOptions.TravelMode.TWO_WHEELER);

        navigator.setDestinations(
            waypoints,
            options,
            routeDescription -> getActivity().runOnUiThread(() -> {
                if (routeDescription.getRouteStatus()
                        == Navigator.RouteStatus.OK) {
                    applyAudioSettings();
                    navigator.startGuidance();

                    if (navigationFragment != null) {
                        navigationFragment.getMapAsync(
                            map -> map.followMyLocation(
                                CameraPerspective.TILTED
                            )
                        );
                    }

                    JSObject result = new JSObject();
                    result.put("success", true);
                    result.put("destinationCount", waypoints.size());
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
    public void stopGuidance(PluginCall call) {
        if (navigator != null) {
            navigator.stopGuidance();
        }
        call.resolve();
    }

    @PluginMethod
    public void setMuted(PluginCall call) {
        voiceEnabled = !call.getBoolean("muted", false);
        applyAudioSettings();
        call.resolve();
    }

    private void applyAudioSettings() {
        if (navigator == null) return;

        AudioGuidanceSettings.GuidanceMode mode = voiceEnabled
            ? AudioGuidanceSettings.GuidanceMode.VOICE_ALERTS_AND_GUIDANCE
            : AudioGuidanceSettings.GuidanceMode.SILENT;

        navigator.setAudioGuidanceSettings(
            AudioGuidanceSettings.builder()
                .setGuidanceMode(mode)
                .build()
        );
    }

    @PluginMethod
    public void recenter(PluginCall call) {
        if (navigationFragment != null) {
            navigationFragment.getMapAsync(
                map -> map.followMyLocation(CameraPerspective.TILTED)
            );
        }
        call.resolve();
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
