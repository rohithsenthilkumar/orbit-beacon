const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');

test('required source files exist', () => {
  for (const file of ['index.html', 'app.js', 'style.css']) {
    assert.ok(fs.existsSync(path.join(root, 'src', file)), `missing src/${file}`);
  }
});

test('app.js does not use innerHTML (XSS regression check)', () => {
  const appJs = fs.readFileSync(path.join(root, 'src', 'app.js'), 'utf8');
  assert.strictEqual(appJs.includes('.innerHTML'), false);
});

test('build.js copies src files into dist', () => {
  execFileSync(process.execPath, [path.join(root, 'build.js')], { cwd: root });
  for (const file of ['index.html', 'app.js', 'style.css']) {
    const srcContent = fs.readFileSync(path.join(root, 'src', file), 'utf8');
    const distContent = fs.readFileSync(path.join(root, 'dist', file), 'utf8');
    assert.strictEqual(distContent, srcContent);
  }
});
