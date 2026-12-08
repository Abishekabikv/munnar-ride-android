const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

function copyDirectory(source, target) {
  if (!fs.existsSync(source)) {
    throw new Error(`Native source directory missing: ${source}`);
  }

  fs.mkdirSync(target, { recursive: true });

  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);

    if (entry.isDirectory()) {
      copyDirectory(from, to);
    } else if (entry.isFile() && !entry.name.endsWith('.original') && !entry.name.endsWith('.backup')) {
      fs.copyFileSync(from, to);
    }
  }
}

copyDirectory(
  path.join(root, 'native/android/java'),
  path.join(root, 'android/app/src/main/java')
);

copyDirectory(
  path.join(root, 'native/android/res/layout'),
  path.join(root, 'android/app/src/main/res/layout')
);

console.log('Native Android Java sources and layouts installed.');
