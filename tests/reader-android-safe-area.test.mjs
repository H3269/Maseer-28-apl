import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Android reader keeps its bottom dock above system navigation', async () => {
  const css = await readFile(new URL('../src/styles/android-review-fixes.css', import.meta.url), 'utf8');
  assert.match(css, /#bookReader\.bookReaderFull\s*\{[^}]*box-sizing:\s*border-box\s*!important/s);
  assert.match(css, /#bookReader\.bookReaderFull\s*\{[^}]*height:\s*100dvh\s*!important/s);
  assert.match(css, /#bookReader\.bookReaderFull\s*\{[^}]*padding-bottom:\s*max\(env\(safe-area-inset-bottom,\s*0px\),\s*28px\)\s*!important/s);
  assert.match(css, /#bookReader\.bookReaderFull \.readerBottombar\s*\{[^}]*margin-bottom:\s*0\s*!important/s);
  assert.match(css, /#bookReader\.bookReaderFull \.readerBottombar\s*\{[^}]*flex:\s*0 0 auto\s*!important/s);
  assert.match(css, /padding-right: clamp\(28px, 7vw, 56px\) !important/);
  assert.match(css, /padding-left: clamp\(28px, 7vw, 56px\) !important/);
  assert.doesNotMatch(css, /clamp\(21px, 6vw, 48px\)/);
});
