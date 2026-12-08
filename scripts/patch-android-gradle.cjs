const fs = require('fs');
const path = require('path');

const appGradle = path.join(__dirname, '..', 'android', 'app', 'build.gradle');
if (!fs.existsSync(appGradle)) {
  throw new Error('Android app Gradle file not found. Run npx cap add android first.');
}

let gradle = fs.readFileSync(appGradle, 'utf8');

function insertAfterOnce(source, anchor, addition, label) {
  if (source.includes(label)) return source;
  const index = source.indexOf(anchor);
  if (index < 0) throw new Error(`Missing Gradle insertion point: ${anchor}`);
  const end = index + anchor.length;
  return source.slice(0, end) + addition + source.slice(end);
}

gradle = insertAfterOnce(
  gradle,
  '    compileSdk = rootProject.ext.compileSdkVersion\n',
  '    compileOptions {\n        sourceCompatibility JavaVersion.VERSION_21\n        targetCompatibility JavaVersion.VERSION_21\n        coreLibraryDesugaringEnabled true\n    }\n',
  'sourceCompatibility JavaVersion.VERSION_21'
);

gradle = insertAfterOnce(
  gradle,
  '        applicationId "com.munnar.ridecompanion"\n',
  '        manifestPlaceholders = [MAPS_API_KEY: (System.getenv("GOOGLE_MAPS_API_KEY") ?: "")]\n',
  'manifestPlaceholders = [MAPS_API_KEY:'
);

gradle = insertAfterOnce(
  gradle,
  "    implementation project(':capacitor-android')\n",
  "    implementation('com.google.android.libraries.navigation:navigation:8.1.0') {\n        exclude group: 'com.google.android.gms', module: 'play-services-maps'\n    }\n",
  'com.google.android.libraries.navigation:navigation:8.1.0'
);

gradle = insertAfterOnce(
  gradle,
  "    implementation('com.google.android.libraries.navigation:navigation:8.1.0') {\n        exclude group: 'com.google.android.gms', module: 'play-services-maps'\n    }\n",
  "    coreLibraryDesugaring 'com.android.tools:desugar_jdk_libs_nio:2.1.5'\n",
  'desugar_jdk_libs_nio:2.1.5'
);

gradle = insertAfterOnce(
  gradle,
  "    implementation project(':capacitor-android')\n",
  "    implementation('com.google.android.libraries.places:places:6.1.0') {\n        exclude group: 'com.google.android.gms', module: 'play-services-maps'\n    }\n",
  'com.google.android.libraries.places:places:6.1.0'
);

fs.writeFileSync(appGradle, gradle);
console.log('Google Navigation SDK Gradle configuration installed.');
