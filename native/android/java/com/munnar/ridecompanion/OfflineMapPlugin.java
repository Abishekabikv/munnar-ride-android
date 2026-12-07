package com.munnar.ridecompanion;

import android.content.Intent;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "OfflineMap")
public class OfflineMapPlugin extends Plugin {

    @PluginMethod
    public void openMap(PluginCall call) {
        Intent intent = new Intent(getContext(), OfflineMapActivity.class);
        getActivity().startActivity(intent);
        call.resolve();
    }
}
