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
  'android.permission.POST_NOTIFICATIONS'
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
fs.writeFileSync(manifest, xml);
console.log('Added internet, location, wake-lock, vibration and notification permissions.');
