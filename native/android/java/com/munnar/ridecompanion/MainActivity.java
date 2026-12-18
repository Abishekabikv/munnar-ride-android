package com.munnar.ridecompanion;

import android.os.Bundle;
import android.content.Intent;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private boolean pendingNavigationOpen = false;

    public static final String ACTION_REQUEST_STOP_GPS =
        "com.munnar.ridecompanion.REQUEST_STOP_GPS";

    private boolean pendingGpsStop = false;

    private void handleGpsStopIntent(Intent intent) {
        if (intent != null &&
                ACTION_REQUEST_STOP_GPS.equals(intent.getAction())) {

            pendingGpsStop = true;
            intent.setAction(null);
        }
    }

    public boolean consumeGpsStopRequest() {
        boolean pending = pendingGpsStop;
        pendingGpsStop = false;
        return pending;
    }

    private void handleNavigationIntent(Intent intent) {
        if (intent != null &&
                GoogleNavigationPlugin.ACTION_OPEN_NAVIGATION
                    .equals(intent.getAction())) {

            pendingNavigationOpen = true;
        }
    }

    public boolean consumeNavigationOpenRequest() {
        boolean pending = pendingNavigationOpen;
        pendingNavigationOpen = false;
        return pending;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        setIntent(intent);
        handleNavigationIntent(intent);
        handleGpsStopIntent(intent);
        super.onNewIntent(intent);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleNavigationPlugin.class);
        registerPlugin(GooglePlacesPlugin.class);
        registerPlugin(RideLocationPlugin.class);
        super.onCreate(savedInstanceState);
        handleNavigationIntent(getIntent());
        handleGpsStopIntent(getIntent());
        EdgeToEdge.enable(this);
    }
}
