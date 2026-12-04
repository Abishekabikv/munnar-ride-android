# Munnar Ride Companion — Android crew APK project

This project packages the existing `munnar-ride-companion-updated.html` inside an Android app using Capacitor. The HTML, CSS and JavaScript UI are kept as the app's web layer; no redesign is applied.

## Requirements

- Node.js and npm
- Android Studio with Android SDK + platform/build tools installed
- A supported JDK for the Capacitor/Gradle version generated on setup
- Android phone or emulator for testing

> This workspace did not have an Android SDK, Android Studio, or Gradle installed, so an APK cannot be compiled here. The project source is prepared; complete the build on a machine with the Android toolchain.

## Build the Android project

```bash
npm install
npm run android:setup
npm run android:open
```

In Android Studio, allow Gradle sync to finish, connect an Android device or start an emulator, then use **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

Or build a debug APK from a terminal after Android Studio has generated/synced the Android project:

```bash
npm run android:sync
npm run android:build
```

The debug APK will be at:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

## Updating the existing app

Replace `www/index.html` with the next approved version of the Munnar Ride Companion HTML, then run:

```bash
npm run android:sync
```

## Current app behavior and important limitations

- The existing app uses browser GPS APIs, localStorage, Google Maps links, Open-Meteo weather, Nominatim reverse geocoding, and optional Firebase Realtime Database REST calls.
- The app needs internet for the existing Tailwind CDN, Google Fonts, weather/geocoding requests, and Firebase crew sync. The UI is bundled locally, but some styling/fonts and live data still depend on network access.
- GPS permission is declared in the Android manifest. Android will still ask the user to grant location permission at runtime.
- A WebView-based GPS watch is not a guaranteed background ride tracker when Android suspends the app. Reliable background tracking needs a native foreground location service, persistent notification, and additional lifecycle handling. Do not advertise background tracking until that is implemented and tested.
- Crew live-location sharing is only as secure as the configured Firebase database. Use Firebase Authentication and restrictive Realtime Database Security Rules before inviting riders. Never make rider data publicly readable/writable.
- Emergency sharing opens the phone's share flow with location details when GPS is available; it does not call emergency services automatically.
- Test GPS, downloads/GPX export, share intents, external map links, notifications, and permission denial on real Android devices before a group ride.

## Package identity

- App name: Munnar Ride Companion
- Android application ID: `com.munnar.ridecompanion`
