import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('Android native splash handoff is blank and transparent while launcher identity remains separate', async () => {
  const workflow = await fs.promises.readFile(new URL('../.github/workflows/android-debug-apk.yml', import.meta.url), 'utf8');
  const nativeScript = await fs.promises.readFile(new URL('../scripts/neutralize-android-system-splash.py', import.meta.url), 'utf8');
  assert.match(workflow, /ic_launcher_art\.png/);
  assert.match(workflow, /public\/assets\/splash-logo\.webp/);
  assert.match(workflow, /neutralize-android-system-splash\.py/);
  assert.doesNotMatch(workflow, /prepare-native-splash\.mjs|public\/Label\.png/);
  assert.match(nativeScript, /windowSplashScreenAnimatedIcon/);
  assert.match(nativeScript, /@null/);
  assert.match(nativeScript, /@android:color\/transparent/);
  assert.match(nativeScript, /path28_splash\*\.png/);
  assert.match(nativeScript, /splash\.png/);
});

test('Android native splash handoff remains blank while Path 28 launcher identity stays separate', async () => {
  const workflow = await fs.promises.readFile(new URL('../.github/workflows/android-debug-apk.yml', import.meta.url), 'utf8');
  const nativeScript = await fs.promises.readFile(new URL('../scripts/neutralize-android-system-splash.py', import.meta.url), 'utf8');
  assert.doesNotMatch(workflow, /test -s public\/Label\.png|path28_splash_icon\.png/);
  assert.match(workflow, /ic_launcher_art\.png/);
  assert.match(nativeScript, /windowSplashScreenAnimatedIcon/);
  assert.match(nativeScript, /@null/);
  assert.match(nativeScript, /@android:color\/transparent/);
  assert.match(nativeScript, /path28_splash\*\.png/);
});

test('the redundant HTML preboot splash is removed while the React loading screen remains', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /path28-preboot-splash|path28PrebootLogoBloom|path28PrebootProgress|PATH28_SPLASH_DURATION_MS/);
  assert.doesNotMatch(html, /assets\/splash-logo\.webp/);
  assert.match(html, /<div id="root"><\/div>/);
  assert.match(html, /<script type="module" src="\/src\/main\.jsx"><\/script>/);
  assert.match(html, /path28-boot-recovery/,
    'startup recovery must remain available when the React entry module fails');
});
