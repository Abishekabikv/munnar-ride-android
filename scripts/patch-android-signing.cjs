const fs = require('fs');
const path = require('path');

const gradlePath = path.join(__dirname, '..', 'android', 'app', 'build.gradle');

if (!fs.existsSync(gradlePath)) {
  throw new Error('Run android:setup before applying Android signing.');
}

let gradle = fs.readFileSync(gradlePath, 'utf8');

function findBlockEnd(source, openBrace) {
  let depth = 0;
  for (let i = openBrace; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return i;
  }
  throw new Error('Unbalanced Gradle braces.');
}

if (!gradle.includes('def keystoreProperties = new Properties()')) {
  gradle = gradle.replace(
    'android {',
    `def keystoreProperties = new Properties()
def keystorePropertiesFile = rootProject.file("keystore.properties")
if (keystorePropertiesFile.exists()) {
    keystorePropertiesFile.withInputStream { keystoreProperties.load(it) }
}

android {`
  );
}

if (!gradle.includes('signingConfigs {')) {
  gradle = gradle.replace(
    'android {',
    `android {
    signingConfigs {
        release {
            if (keystorePropertiesFile.exists()) {
                storeFile rootProject.file(keystoreProperties["storeFile"])
                storePassword keystoreProperties["storePassword"]
                keyAlias keystoreProperties["keyAlias"]
                keyPassword keystoreProperties["keyPassword"]
            }
        }
    }`
  );
}

const buildTypesMatch = gradle.match(/buildTypes\s*\{/);
if (!buildTypesMatch) throw new Error('buildTypes block not found.');

const buildTypesOpen = gradle.indexOf('{', buildTypesMatch.index);
const buildTypesClose = findBlockEnd(gradle, buildTypesOpen);
let block = gradle.slice(buildTypesOpen + 1, buildTypesClose);

if (!/debug\s*\{/.test(block)) {
  block = `
        debug {
            if (keystorePropertiesFile.exists()) {
                signingConfig signingConfigs.release
            }
        }
${block}`;
}

const releaseMatch = block.match(/release\s*\{/);
if (!releaseMatch) throw new Error('Release build type not found.');

const releaseOpen = block.indexOf('{', releaseMatch.index);
const releaseClose = findBlockEnd(block, releaseOpen);
let releaseBlock = block.slice(releaseOpen + 1, releaseClose);

if (!releaseBlock.includes('signingConfig signingConfigs.release')) {
  releaseBlock = `
            if (keystorePropertiesFile.exists()) {
                signingConfig signingConfigs.release
            }
${releaseBlock}`;
}

block = block.slice(0, releaseOpen + 1) + releaseBlock + block.slice(releaseClose);
gradle = gradle.slice(0, buildTypesOpen + 1) + block + gradle.slice(buildTypesClose);

fs.writeFileSync(gradlePath, gradle);
console.log('Persistent debug and release signing configured.');
