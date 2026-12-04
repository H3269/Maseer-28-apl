import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createNativeSplashSvg } from '../scripts/prepare-native-splash.mjs';

test('native Android launch artwork centers the Shafa Center logo on the app background', () => {
  const svg = createNativeSplashSvg('c2hhZmEtY2VudGVyLWxvZ28=');
  assert.match(svg, /width="432" height="432"/);
  assert.ok(svg.includes('data:image/png;base64,c2hhZmEtY2VudGVyLWxvZ28='));
  assert.match(svg, /<image x="96" y="96" width="240" height="240"/);
  assert.match(svg, /#F8F7F0/);
  assert.match(svg, /#E9EEE6/);
  assert.match(svg, /#DFE8E0/);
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

test('the first HTML paint retains the animated Path 28 logo and progress bar', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="path28-preboot-splash"'));
  assert.ok(html.includes('assets/splash-logo.webp'));
  assert.ok(html.includes('id="path28-preboot-splash" role="status"'));
  assert.ok(html.includes("document.getElementById('path28-preboot-splash')?.remove()"));
  assert.ok(html.includes('path28PrebootProgress'));
  const splashMarkup = html.indexOf('<div id="path28-preboot-splash"');
  const moduleScript = html.indexOf('<script type="module" src="/src/main.jsx"></script>');
  assert.ok(splashMarkup >= 0 && moduleScript > splashMarkup);
  assert.match(html, /#path28-preboot-splash\s*\{[^}]*position:fixed/s);
  assert.match(html, /#path28-preboot-splash img\s*\{[^}]*animation:path28PrebootLogoBloom/s);
  assert.match(html, /#path28-preboot-splash \.loadingProgressFill\s*\{[^}]*animation:path28PrebootProgress/s);
  assert.match(html, /src="\.\/assets\/splash-logo\.webp"/);
});
