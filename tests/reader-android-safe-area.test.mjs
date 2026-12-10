import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Android reader uses measured viewport dimensions instead of a fixed safe-area floor', async () => {
  const css = await readFile(new URL('../src/styles/android-review-fixes.css', import.meta.url), 'utf8');
  const reader = await readFile(new URL('../src/features/library/Reader.jsx', import.meta.url), 'utf8');
  assert.match(reader, /visualViewport/);
  assert.doesNotMatch(reader, /new ResizeObserver\(onResize\)/);
  assert.match(css, /#bookReader\.bookReaderFull\s*\{[^}]*box-sizing:\s*border-box\s*!important/s);
  assert.match(css, /#bookReader\.bookReaderFull\s*\{[^}]*height:\s*var\(--m28-viewport-height,\s*100dvh\)\s*!important/s);
  assert.match(css, /#bookReader\.bookReaderFull\s*\{[^}]*padding-bottom:\s*env\(safe-area-inset-bottom,\s*0px\)\s*!important/s);
  assert.match(css, /--m28-bottom-dock-clearance:\s*136px/);
  assert.match(css, /--m28-visual-viewport-bottom-gap/);
  assert.match(css, /html\.path28-native-android body \.app \.appBottomDock/);
  assert.match(css, /html body \.app:not\(\.appLoading\):has\(#books\.libraryShell\)/);
  assert.match(css, /#bookReader\.bookReaderFull \.readerBottombar\s*\{[^}]*margin-bottom:\s*0\s*!important/s);
  assert.match(css, /#bookReader\.bookReaderFull \.readerBottombar\s*\{[^}]*flex:\s*0 0 auto\s*!important/s);
  assert.match(css, /padding-right: clamp\(28px, 7vw, 56px\) !important/);
  assert.match(css, /padding-left: clamp\(28px, 7vw, 56px\) !important/);
  assert.doesNotMatch(css, /padding-bottom:\s*max\(env\(safe-area-inset-bottom,[^}]*28px/);
  assert.match(css, /#bookReader\\.bookReaderFull\\s*\\{[^}]*padding-top:\\s*max\\(clamp\\(14px, 2\\.2vh, 22px\\), env\\(safe-area-inset-top, 0px\\)\\) !important/s);
  assert.match(css, /#bookReader\\.bookReaderFull\\s*\\{[^}]*padding-bottom:\\s*max\\(clamp\\(14px, 2\\.2vh, 22px\\), env\\(safe-area-inset-bottom, 0px\\)\\) !important/s);
  assert.match(css, /html\\.path28-native-android #bookReader\\.bookReaderFull\\s*\\{[^}]*padding-top:/s);
  assert.match(css, /html\\.path28-native-android #bookReader\\.bookReaderFull\\s*\\{[^}]*padding-bottom:/s);
});
