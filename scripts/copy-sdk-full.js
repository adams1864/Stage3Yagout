const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'src', 'sdk-full');
const dest = path.join(__dirname, '..', 'lib-full');

if (!fs.existsSync(src)) {
  console.error('SDK-full source not found at', src);
  process.exit(1);
}

function copyDir(srcDir, destDir) {
  for (const name of fs.readdirSync(srcDir)) {
    const srcPath = path.join(srcDir, name);
    const destPath = path.join(destDir, name);
    const stat = fs.statSync(srcPath);
    if (stat.isDirectory()) {
      fs.mkdirSync(destPath, { recursive: true });
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

if (fs.existsSync(dest)) {
  fs.rmSync(dest, { recursive: true, force: true });
}
fs.mkdirSync(dest, { recursive: true });
copyDir(src, dest);
console.log('SDK-full copied to', dest);
