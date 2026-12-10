import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
test('Android build applies system-bar, cutout and keyboard insets to the WebView container', async () => {
  const script = await readFile(new URL('../scripts/configure-android-window-insets.mjs', import.meta.url), 'utf8');
  const workflow = await readFile(new URL('../.github/workflows/android-debug-apk.yml', import.meta.url), 'utf8');
  assert.match(script,/WindowCompat\.setDecorFitsSystemWindows\(getWindow\(\), false\)/);
  assert.match(script,/WindowInsetsCompat\.Type\.systemBars\(\)/);
  assert.match(script,/WindowInsetsCompat\.Type\.displayCutout\(\)/);
  assert.match(script,/WindowInsetsCompat\.Type\.ime\(\)/);
  assert.match(script,/Math\.max\(systemBars\.bottom, ime\.bottom\)/);
  assert.match(workflow,/node scripts\/configure-android-window-insets\.mjs/);
});
