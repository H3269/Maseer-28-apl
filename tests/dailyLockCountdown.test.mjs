import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const screen = await readFile(new URL('../src/features/journey/JourneyScreens.jsx', import.meta.url), 'utf8');
const androidCss = await readFile(new URL('../src/styles/android-review-fixes.css', import.meta.url), 'utf8');

test('daily-lock dialog renders a visible Tehran countdown and stops at its captured unlock instant', () => {
  assert.match(screen, /const unlockAtMs = nextCalendarMidnightMs\(trustedNowMs, 'Asia\/Tehran'\)/);
  assert.match(screen, /const remainingMs = Math\.max\(0, unlockAtMs - nowMs\)/);
  assert.match(screen, /setReady\(true\)/);
  assert.match(screen, /زمان باز شدن مرحله بعدی فرا رسیده است/);
  assert.match(androidCss, /#validationModal \.dailyLockCountdown[\s\S]*?border-radius: 18px/);
  assert.match(androidCss, /#validationModal \.dailyLockCountdownValue[\s\S]*?font-variant-numeric: tabular-nums/);
});
