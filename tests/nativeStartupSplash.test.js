import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createNativeSplashSvg } from '../scripts/prepare-native-splash.mjs';

test('native launch artwork uses the Path 28 logo and its loading progress bar', () => {
  const svg = createNativeSplashSvg('cGF0aDI4LWxvZ28=');
  assert.match(svg, /width="432" height="432"/);
  assert.ok(svg.includes('data:image/webp;base64,cGF0aDI4LWxvZ28='));
  assert.ok(svg.includes('#E6F7F8'));
  assert.ok(svg.includes('#C7E5E8'));
  assert.ok(svg.includes('#40E0D0'));
  assert.ok(svg.includes('#4096C8'));
  assert.ok(svg.includes('<rect x="53" y="352" width="214" height="8"'));
});

test('the first HTML paint contains the branded splash before React starts', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="path28-preboot-splash"'));
  assert.ok(html.includes('assets/splash-logo.webp'));
  assert.ok(html.includes('id="path28-preboot-splash" role="status"'));
  assert.ok(html.includes("document.getElementById('path28-preboot-splash')?.remove()"));
  assert.ok(html.includes('path28PrebootProgress'));
  const splashMarkup = html.indexOf('<div id="path28-preboot-splash"');
  const moduleScript = html.indexOf('<script type="module" src="/src/main.jsx"></script>');
  assert.ok(splashMarkup >= 0 && moduleScript > splashMarkup,
    'the branded splash must be in the initial document before React is requested');
  assert.match(html, /#path28-preboot-splash\s*\{[^}]*position:fixed/s);
  assert.match(html, /#path28-preboot-splash img\s*\{[^}]*animation:path28PrebootLogoBloom/s);
  assert.match(html, /#path28-preboot-splash \.loadingProgressFill\s*\{[^}]*animation:path28PrebootProgress/s);
  assert.match(html, /src="\.\/assets\/splash-logo\.webp"/);
});
