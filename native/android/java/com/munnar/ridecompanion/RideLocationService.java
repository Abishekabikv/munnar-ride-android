package com.munnar.ridecompanion;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

public class RideLocationService extends Service
        implements LocationListener {

    private static final String TAG = "RideLocationService";

    public static final String ACTION_LOCATION =
        "com.munnar.ridecompanion.LOCATION_UPDATE";

    public static final String ACTION_STOP =
        "com.munnar.ridecompanion.STOP_LOCATION";

    private static final String CHANNEL_ID =
        "ride_location_tracking";

    private static final int NOTIFICATION_ID = 7101;

    private static final long GPS_INTERVAL_MS = 1000L;

    private LocationManager locationManager;

    private boolean tracking = false;

    private static volatile boolean serviceTracking = false;

    public static final String ACTION_STATE =
        "com.munnar.ridecompanion.LOCATION_STATE";

    public static boolean isTracking() {
        return serviceTracking;
    }

    private void publishTrackingState(boolean active) {
        serviceTracking = active;

        Intent state = new Intent(ACTION_STATE);
        state.setPackage(getPackageName());
        state.putExtra("active", active);

        sendBroadcast(state);
    }


    @Override
    public void onCreate() {
        super.onCreate();

        locationManager = (LocationManager)
            getSystemService(LOCATION_SERVICE);

        createNotificationChannel();
    }

    private void createNotificationChannel() {
        NotificationChannel channel =
            new NotificationChannel(
                CHANNEL_ID,
                "Live Ride Tracking",
                NotificationManager.IMPORTANCE_LOW
            );

        channel.setDescription(
            "Keeps GPS tracking active during your ride."
        );

        NotificationManager manager =
            getSystemService(NotificationManager.class);

        manager.createNotificationChannel(channel);
    }

    private Notification createNotification() {
        Intent openApp = new Intent(this, MainActivity.class);

        openApp.setFlags(
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );

        PendingIntent openIntent = PendingIntent.getActivity(
            this,
            0,
            openApp,
            PendingIntent.FLAG_UPDATE_CURRENT |
            PendingIntent.FLAG_IMMUTABLE
        );

        Intent stop = new Intent(this, MainActivity.class);
        stop.setAction(MainActivity.ACTION_REQUEST_STOP_GPS);

        stop.setFlags(
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );

        PendingIntent stopIntent = PendingIntent.getActivity(
            this,
            1,
            stop,
            PendingIntent.FLAG_UPDATE_CURRENT |
            PendingIntent.FLAG_IMMUTABLE
        );

        return new Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Munnar Ride Companion")
            .setContentText("Live GPS tracking is active")
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(
                android.R.drawable.ic_menu_close_clear_cancel,
                "STOP GPS",
                stopIntent
            )
            .build();
    }

    @Override
    public int onStartCommand(
            Intent intent, int flags, int startId) {

        if (intent != null &&
                ACTION_STOP.equals(intent.getAction())) {

            Log.w(TAG, "Ignoring obsolete direct GPS stop action");

            if (!tracking) {
                stopSelf();
            }

            return START_NOT_STICKY;
        }

        if (checkSelfPermission(
                Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {

            Log.w(TAG, "Precise location permission missing");
            stopSelf();
            return START_NOT_STICKY;
        }

        try {
            startForeground(
                NOTIFICATION_ID,
                createNotification()
            );

            startLocationTracking();

        } catch (Exception error) {
            Log.e(TAG, "Unable to start GPS tracking", error);
            stopSelf();
        }

        return START_NOT_STICKY;
    }

    private void startLocationTracking() {
        if (tracking) return;

        if (locationManager == null ||
            !locationManager.isProviderEnabled(
                LocationManager.GPS_PROVIDER)) {

            Log.w(TAG, "GPS provider unavailable");
            stopSelf();
            return;
        }

        locationManager.requestLocationUpdates(
            LocationManager.GPS_PROVIDER,
            GPS_INTERVAL_MS,
            0.0f,
            this,
            Looper.getMainLooper()
        );

        tracking = true;
        publishTrackingState(true);


        Log.i(TAG, "Native GPS tracking started");
    }

    @Override
    public void onLocationChanged(Location location) {
        if (!tracking || location == null) return;

        // Upload fresh GPS fixes independently of WebView.
        RideFirebaseUploader.submit(location);


        Intent update = new Intent(ACTION_LOCATION);
        update.setPackage(getPackageName());

        update.putExtra("latitude", location.getLatitude());
        update.putExtra("longitude", location.getLongitude());

        update.putExtra(
            "accuracy",
            location.hasAccuracy()
                ? (double) location.getAccuracy()
                : Double.NaN
        );

        update.putExtra(
            "speed",
            location.hasSpeed()
                ? (double) location.getSpeed()
                : Double.NaN
        );

        update.putExtra(
            "heading",
            location.hasBearing()
                ? (double) location.getBearing()
                : Double.NaN
        );

        update.putExtra(
            "altitude",
            location.hasAltitude()
                ? location.getAltitude()
                : Double.NaN
        );

        update.putExtra("timestamp", location.getTime());

        sendBroadcast(update);
    }

    @Override
    public void onProviderEnabled(String provider) {
        Log.i(TAG, "Provider enabled: " + provider);
    }

    @Override
    public void onProviderDisabled(String provider) {
        Log.w(TAG, "Provider disabled: " + provider);
    }

    @Override
    public void onStatusChanged(
            String provider, int status, Bundle extras) {
    }

    @Override
    public void onDestroy() {
        tracking = false;
        publishTrackingState(false);


        if (locationManager != null) {
            locationManager.removeUpdates(this);
        }

        stopForeground(STOP_FOREGROUND_REMOVE);

        Log.i(TAG, "Native GPS tracking stopped");




        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
