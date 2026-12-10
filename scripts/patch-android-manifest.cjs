const fs = require('fs');
const path = require('path');
const manifest = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifest)) {
  console.error('Android platform not found. Run: npx cap add android');
  process.exit(1);
}
let xml = fs.readFileSync(manifest, 'utf8');
const permissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_LOCATION'
];
for (const permission of permissions) {
  const tag = `  <uses-permission android:name="${permission}" />`;
  if (!xml.includes(`android:name="${permission}"`)) {
    xml = xml.replace('<application', `${tag}\n  <application`);
  }
}
if (!xml.includes('android.hardware.location.gps')) {
  xml = xml.replace('<application', '  <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n  <application');
}
// Google Navigation SDK API key (injected securely by Gradle).
if (!xml.includes('com.google.android.geo.API_KEY')) {
  xml = xml.replace(
    '</application>',
    '    <meta-data android:name="com.google.android.geo.API_KEY" android:value="${MAPS_API_KEY}" />\n  </application>'
  );
}

// Native ride location foreground service.
if (!xml.includes('android:name=".RideLocationService"')) {
  xml = xml.replace(
    '</application>',
    '    <service android:name=".RideLocationService" android:exported="false" android:foregroundServiceType="location" android:stopWithTask="true" />\n  </application>'
  );
}

fs.writeFileSync(manifest, xml);

// Navigation SDK 8.1.0 R8 compatibility workaround.
const proguard = path.join(__dirname, '..', 'android', 'app', 'proguard-rules.pro');
const rules = `
# Google Navigation SDK 8.1.0 R8 compatibility workaround.
-keep class com.google.android.libraries.navigation.internal.anr.av { *; }
-keepnames class * extends com.google.android.libraries.navigation.internal.anr.ba
`;
if (fs.existsSync(proguard)) {
  let config = fs.readFileSync(proguard, 'utf8');
  if (!config.includes('com.google.android.libraries.navigation.internal.anr.av')) {
    fs.appendFileSync(proguard, rules);
  }
}

console.log('Added internet, location, wake-lock, vibration and notification permissions.');
