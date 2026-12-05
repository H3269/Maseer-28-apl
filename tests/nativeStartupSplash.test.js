import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createNativeSplashSvg } from '../scripts/prepare-native-splash.mjs';

test('native Android launch artwork centers the Shafa Center logo on the app background', () => {
  const svg = createNativeSplashSvg('c2hhZmEtY2VudGVyLWxvZ28=');
  assert.match(svg, /width="432" height="432"/);
  assert.ok(svg.includes('data:image/png;base64,c2hhZmEtY2VudGVyLWxvZ28='));
  assert.match(svg, /<image x="86" y="86" width="260" height="260"/);
  assert.match(svg, /#F8F7F0/);
  assert.match(svg, /#E9EEE6/);
  assert.match(svg, /#DFE8E0/);
  assert.match(svg, /#40E0D0/);
  assert.match(svg, /#4096C8/);
  assert.match(svg, /stroke="url\(#splashAccent\)"/);
  assert.match(svg, /<path d="M-42 92/);
  assert.match(svg, /<path d="M-30 52/);
  assert.doesNotMatch(svg, /progress/i, 'native handoff must not show a frozen progress bar');
});

test('Android native splash uses Shafa artwork and keeps Path 28 launcher identity separate', async () => {
  const workflow = await fs.promises.readFile(new URL('../.github/workflows/android-debug-apk.yml', import.meta.url), 'utf8');
  const nativeScript = await fs.promises.readFile(new URL('../scripts/neutralize-android-system-splash.py', import.meta.url), 'utf8');
  const generator = await fs.promises.readFile(new URL('../scripts/prepare-native-splash.mjs', import.meta.url), 'utf8');
  assert.match(workflow, /test -s public\/Label\.png/);
  assert.match(workflow, /path28_splash_icon\.png/);
  assert.match(workflow, /ic_launcher_art\.png/);
  assert.match(generator, /const logoPath = 'public\/Label\.png'/);
  assert.match(nativeScript, /windowSplashScreenAnimatedIcon/);
  assert.match(nativeScript, /@drawable\/path28_splash_icon/);
  assert.match(nativeScript, /branded_splash\.stat\(\)\.st_size < 256/);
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
