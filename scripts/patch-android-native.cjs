const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const android = path.join(root, 'android');
const javaDir = path.join(
  android,
  'app/src/main/java/com/munnar/ridecompanion'
);
const templateDir = path.join(
  root,
  'native/android/java/com/munnar/ridecompanion'
);

if (!fs.existsSync(path.join(android, 'app/build.gradle'))) {
  console.error('Android project not found. Run npx cap add android first.');
  process.exit(1);
}

// Install native Java source files.
for (const file of [
  'MainActivity.java',
  'OfflineMapActivity.java',
  'OfflineMapPlugin.java'
]) {
  fs.copyFileSync(
    path.join(templateDir, file),
    path.join(javaDir, file)
  );
}

// Add MapLibre dependency once.
const gradlePath = path.join(android, 'app/build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');
const dependency =
  '    implementation "org.maplibre.gl:android-sdk-opengl:13.8.0"';

if (!gradle.includes('org.maplibre.gl:android-sdk-opengl')) {
  gradle = gradle.replace('dependencies {', `dependencies {\n${dependency}`);
  fs.writeFileSync(gradlePath, gradle);
}

// Register the native map Activity once.
const manifestPath = path.join(
  android,
  'app/src/main/AndroidManifest.xml'
);
let manifest = fs.readFileSync(manifestPath, 'utf8');

if (!manifest.includes('android:name=".OfflineMapActivity"')) {
  const activity = `        <activity
            android:name=".OfflineMapActivity"
            android:exported="false"
            android:screenOrientation="unspecified"
            android:theme="@style/AppTheme.NoActionBar" />\n\n`;

  manifest = manifest.replace('        <provider', `${activity}        <provider`);

  if (!manifest.includes('android:name=".OfflineMapActivity"')) {
    manifest = manifest.replace('</application>', `${activity}    </application>`);
  }

  fs.writeFileSync(manifestPath, manifest);
}

console.log('Native MapLibre Android integration installed.');
