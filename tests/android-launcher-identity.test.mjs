import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const capacitor = JSON.parse(readFileSync(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
const workflow = readFileSync(new URL('../.github/workflows/android-debug-apk.yml', import.meta.url), 'utf8');

test('Android launcher label uses the approved app name', () => {
  assert.equal(capacitor.appName, 'مسیر ۲۸ من');
});

test('Android build generates adaptive launcher icons from the original logo', () => {
  assert.match(workflow, /ic_launcher_foreground\.png/);
  assert.match(workflow, /mipmap-anydpi-v26\/ic_launcher\.xml/);
  assert.match(workflow, /mipmap-anydpi-v26\/ic_launcher_round\.xml/);
  assert.match(workflow, /Logo m24\.webp/);
  assert.doesNotMatch(workflow, /rm -f android\/app\/src\/main\/res\/mipmap-anydpi-v26\/ic_launcher/);
});
