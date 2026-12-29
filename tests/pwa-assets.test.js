'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const manifest = JSON.parse(read('manifest.json'));
const index = read('index.html');
const worker = read('sw.js');
const styles = read('styles.css');
assert.equal(manifest.start_url, './');
assert.equal(manifest.display, 'standalone');
for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(root, icon.src)), `manifest icon exists: ${icon.src}`);
for (const file of ['./index.html', './styles.css', './manifest.json', './js/storage.js', './js/calculations.js', './js/app.js', './vendor/chart.umd.min.js']) {
  assert.ok(worker.includes(`'${file}'`), `service worker precaches ${file}`);
}
assert.ok(index.includes('<link rel="manifest" href="manifest.json">'), 'app links its install manifest');
assert.ok(index.includes('<script src="js/app.js"></script>'), 'the app entry point is loaded');
assert.ok(!index.includes('vendor/chart.umd.min.js'), 'Chart.js is loaded lazily by the Insights screen');
assert.ok(!styles.includes('@import url('), 'the app has no remote font dependency');
assert.ok(fs.statSync(path.join(root, 'vendor/chart.umd.min.js')).size > 100000, 'local Chart.js bundle is present for offline use');
for (const size of [192, 512]) {
  const file = fs.readFileSync(path.join(root, `icons/icon-${size}.png`));
  assert.equal(file.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `icon-${size}.png is a PNG`);
}
console.log('TickTrack PWA asset checks passed: manifest, icons, lazy chart bundle, and offline precache.');
