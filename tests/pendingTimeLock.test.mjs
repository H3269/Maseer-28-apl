import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canOpenPendingFirstDay,
  reconcilePendingTimeLock,
  isDayUnlockedAt,
} from '../src/features/journey/journeyStore.js';

test('a fresh pending-time journey can open only its first day offline', () => {
  const state = {
    pathId: 'M28-TEST',
    assessment: true,
    startedAt: new Date(1_800_000_000_000).toISOString(),
    timeLockPendingVerification: true,
    completed: [],
    daily: {},
  };
  assert.equal(canOpenPendingFirstDay(state, 1), true);
  assert.equal(canOpenPendingFirstDay(state, 2), false);
  assert.equal(canOpenPendingFirstDay({ ...state, completed: [1] }, 1), false);
});

test('first-day completion is rebased to trusted server time before day 2 can unlock', () => {
  const localStart = 1_800_000_000_000;
  const trustedStart = localStart + 86_400_000;
  const state = {
    pathId: 'M28-TEST',
    assessment: true,
    startedAt: new Date(localStart).toISOString(),
    timeLockPendingVerification: true,
    completed: [1],
    daily: { 1: { score: 4, updatedAt: new Date(localStart + 1000).toISOString() } },
  };
  const rebased = reconcilePendingTimeLock(state, trustedStart);
  assert.equal(rebased.timeLockPendingVerification, false);
  assert.equal(rebased.startedAt, new Date(trustedStart).toISOString());
  assert.equal(rebased.daily[1].updatedAt, new Date(trustedStart).toISOString());
  assert.equal(isDayUnlockedAt(rebased, 2, trustedStart), false);
  assert.equal(isDayUnlockedAt(rebased, 2, trustedStart + 86_400_000), true);
});

test('pending time cannot be reconciled from invalid server time', () => {
  const state = { pathId: 'M28-TEST', timeLockPendingVerification: true, completed: [], daily: {} };
  assert.equal(reconcilePendingTimeLock(state, null), null);
  assert.equal(reconcilePendingTimeLock(state, 0), null);
});
