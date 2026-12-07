package com.munnar.ridecompanion;

import android.app.Activity;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.maplibre.android.MapLibre;
import org.maplibre.android.camera.CameraPosition;
import org.maplibre.android.geometry.LatLng;
import org.maplibre.android.maps.MapView;
import org.maplibre.android.maps.Style;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public class OfflineMapActivity extends Activity {

    private MapView mapView;
    private TextView statusView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        MapLibre.getInstance(getApplicationContext());

        FrameLayout root = new FrameLayout(this);

        mapView = new MapView(this);
        root.addView(mapView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        statusView = new TextView(this);
        statusView.setTextColor(0xFFFFFFFF);
        statusView.setTextSize(15);
        statusView.setPadding(24, 16, 24, 16);
        statusView.setGravity(Gravity.CENTER);
        statusView.setBackgroundColor(0xCC18181B);

        FrameLayout.LayoutParams statusParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
        );
        root.addView(statusView, statusParams);

        setContentView(root);
        mapView.onCreate(savedInstanceState);

        File archive = new File(getFilesDir(), "maps/three-states.pmtiles");

        if (!archive.exists()) {
            statusView.setText("Offline map package not installed yet.");
            return;
        }

        try {
            InputStream input = getAssets().open(
                    "public/offline-map/munnar-style.json"
            );

            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int count;

            while ((count = input.read(buffer)) != -1) {
                output.write(buffer, 0, count);
            }

            input.close();

            String styleJson = output.toString(StandardCharsets.UTF_8.name());

            String archiveUrl =
                    "pmtiles://file://" + archive.getAbsolutePath();

            final String resolvedStyleJson =
                    styleJson.replace("__PMTILES_URL__", archiveUrl);

            mapView.getMapAsync(map -> {
                map.setStyle(
                        new Style.Builder().fromJson(resolvedStyleJson),
                        style -> {
                            map.setCameraPosition(
                                    new CameraPosition.Builder()
                                            .target(new LatLng(10.0889, 77.0595))
                                            .zoom(10.0)
                                            .build()
                            );
                            statusView.setVisibility(View.GONE);
                        }
                );
            });

        } catch (Exception exception) {
            statusView.setText("Unable to load offline map style.");
            exception.printStackTrace();
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (mapView != null) mapView.onStart();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (mapView != null) mapView.onResume();
    }

    @Override
    protected void onPause() {
        if (mapView != null) mapView.onPause();
        super.onPause();
    }

    @Override
    protected void onStop() {
        if (mapView != null) mapView.onStop();
        super.onStop();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (mapView != null) mapView.onSaveInstanceState(outState);
    }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        if (mapView != null) mapView.onLowMemory();
    }

    @Override
    protected void onDestroy() {
        if (mapView != null) mapView.onDestroy();
        super.onDestroy();
    }
}
