package com.munnar.ridecompanion;

import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import com.google.android.gms.maps.model.LatLng;
import com.google.android.libraries.places.api.Places;
import com.google.android.libraries.places.api.model.AutocompletePrediction;
import com.google.android.libraries.places.api.model.AutocompleteSessionToken;
import com.google.android.libraries.places.api.model.Place;
import com.google.android.libraries.places.api.model.RectangularBounds;
import com.google.android.libraries.places.api.net.FindAutocompletePredictionsRequest;
import com.google.android.libraries.places.api.net.FetchPlaceRequest;
import com.google.android.libraries.places.api.net.PlacesClient;

import java.util.Arrays;

@CapacitorPlugin(name = "GooglePlaces")
public class GooglePlacesPlugin extends Plugin {

    private PlacesClient placesClient;
    private AutocompleteSessionToken sessionToken;

    private void ensureInitialized() throws Exception {
        if (placesClient != null) return;

        ApplicationInfo info = getContext()
            .getPackageManager()
            .getApplicationInfo(
                getContext().getPackageName(),
                PackageManager.GET_META_DATA
            );

        String apiKey = info.metaData.getString(
            "com.google.android.geo.API_KEY"
        );

        if (apiKey == null || apiKey.trim().isEmpty()) {
            throw new IllegalStateException(
                "Google Places API key is unavailable."
            );
        }

        if (!Places.isInitialized()) {
            Places.initializeWithNewPlacesApiEnabled(
                getContext().getApplicationContext(),
                apiKey
            );
        }

        placesClient = Places.createClient(getContext());
    }

    @PluginMethod
    public void autocomplete(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                ensureInitialized();

                String query = call.getString("query", "").trim();

                if (query.length() < 3) {
                    JSObject result = new JSObject();
                    result.put("results", new JSArray());
                    call.resolve(result);
                    return;
                }

                if (sessionToken == null) {
                    sessionToken =
                        AutocompleteSessionToken.newInstance();
                }

                FindAutocompletePredictionsRequest.Builder builder =
                    FindAutocompletePredictionsRequest.builder()
                        .setQuery(query)
                        .setCountries("IN")
                        .setSessionToken(sessionToken);

                Double lat = call.getDouble("lat");
                Double lon = call.getDouble("lon");

                if (lat != null && lon != null &&
                    Double.isFinite(lat) && Double.isFinite(lon) &&
                    Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {

                    LatLng southwest = new LatLng(
                        Math.max(-90, lat - 0.5),
                        Math.max(-180, lon - 0.5)
                    );

                    LatLng northeast = new LatLng(
                        Math.min(90, lat + 0.5),
                        Math.min(180, lon + 0.5)
                    );

                    builder.setLocationBias(
                        RectangularBounds.newInstance(
                            southwest, northeast
                        )
                    );
                }

                FindAutocompletePredictionsRequest request =
                    builder.build();

                placesClient.findAutocompletePredictions(request)
                    .addOnSuccessListener(response -> {
                        JSArray results = new JSArray();

                        for (AutocompletePrediction prediction :
                                response.getAutocompletePredictions()) {

                            JSObject item = new JSObject();

                            item.put("placeId",
                                prediction.getPlaceId());

                            item.put("name",
                                prediction.getPrimaryText(null)
                                    .toString());

                            item.put("display_name",
                                prediction.getFullText(null)
                                    .toString());

                            results.put(item);
                        }

                        JSObject result = new JSObject();
                        result.put("results", results);
                        call.resolve(result);
                    })
                    .addOnFailureListener(error ->
                        call.reject(
                            "Google Places search failed: " +
                            error.getMessage(), error
                        )
                    );

            } catch (Exception error) {
                call.reject("Unable to search Google Places.", error);
            }
        });
    }

    @PluginMethod
    public void fetchPlace(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                ensureInitialized();

                String placeId = call.getString("placeId");

                if (placeId == null || placeId.isEmpty()) {
                    call.reject("Place ID is required.");
                    return;
                }

                FetchPlaceRequest.Builder builder =
                    FetchPlaceRequest.builder(
                        placeId,
                        Arrays.asList(Place.Field.LOCATION)
                    );

                if (sessionToken != null) {
                    builder.setSessionToken(sessionToken);
                }

                sessionToken = null;

                placesClient.fetchPlace(builder.build())
                    .addOnSuccessListener(response -> {
                        Place place = response.getPlace();
                        LatLng location = place.getLocation();

                        if (location == null) {
                            call.reject("Place coordinates unavailable.");
                            return;
                        }

                        JSObject result = new JSObject();
                        result.put("lat", location.latitude);
                        result.put("lon", location.longitude);

                        call.resolve(result);
                    })
                    .addOnFailureListener(error ->
                        call.reject(
                            "Unable to retrieve place: " +
                            error.getMessage(), error
                        )
                    );

            } catch (Exception error) {
                call.reject("Google Place retrieval failed.", error);
            }
        });
    }

    @PluginMethod
    public void resetSession(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            sessionToken = null;
            call.resolve();
        });
    }
}
