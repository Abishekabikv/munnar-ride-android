package com.munnar.ridecompanion;

import android.os.Bundle;
import android.content.Intent;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private boolean pendingNavigationOpen = false;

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
        super.onNewIntent(intent);
        setIntent(intent);
        handleNavigationIntent(intent);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleNavigationPlugin.class);
        registerPlugin(GooglePlacesPlugin.class);
        registerPlugin(RideLocationPlugin.class);
        super.onCreate(savedInstanceState);
        handleNavigationIntent(getIntent());
        EdgeToEdge.enable(this);
    }
}
