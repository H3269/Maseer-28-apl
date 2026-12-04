import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createNativeSplashSvg } from '../scripts/prepare-native-splash.mjs';

test('native launch artwork uses the Path 28 logo and its loading progress bar', () => {
  const svg = createNativeSplashSvg('cGF0aDI4LWxvZ28=');
  assert.match(svg, /width="432" height="432"/);
  assert.match(svg, /data:image\\/webp;base64,cGF0aDI4LWxvZ28=/);
  assert.match(svg, /#E6F7F8/);
  assert.match(svg, /#C7E5E8/);
  assert.match(svg, /#40E0D0/);
  assert.match(svg, /#4096C8/);
  assert.match(svg, /<rect x="53" y="352" width="214" height="8"/);
});

test('the first HTML paint contains the branded splash before React starts', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="path28-preboot-splash"/);
  assert.match(html, /assets\\/splash-logo\\.webp/);
  assert.match(html, /id="path28-preboot-splash"[^>]*role="status"/);
  assert.match(html, /document\\.getElementById\\('path28-preboot-splash'\\)\\?\\.remove\\(\\)/);
  assert.match(html, /path28PrebootProgress/);
});
