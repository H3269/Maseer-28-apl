import test from 'node:test';
import assert from 'node:assert/strict';
import { getDailySafetyMode } from '../src/features/content/dailySafety.js';

test('T31 migrated day key without context defaults to caution', () => {
  assert.equal(getDailySafetyMode({ topic_id: 'T31-D01', day: 1 }), 'caution');
  assert.equal(getDailySafetyMode({ topic_id: 'T31', day: 1 }), 'caution');
});

test('T31 complete routine context remains routine', () => {
  assert.equal(getDailySafetyMode({
    topic_id: 'T31',
    id: 'T31-D01',
    day: 1,
    subtopic_ids: ['T31-S01'],
    control_context: 'self_control_need',
    risk_level: 'routine',
  }), 'routine');
});

test('T31 elevated risk produces caution, not a full block', () => {
  for (const risk_level of ['moderate', 'high', 'caution']) {
    assert.equal(getDailySafetyMode({
      topic_id: 'T31',
      id: 'T31-D01',
      day: 1,
      subtopic_ids: ['T31-S01'],
      control_context: 'self_control_need',
      risk_level,
    }), 'caution');
  }
});

test('T31 urgent support requirement blocks prepared guidance', () => {
  assert.equal(getDailySafetyMode({
    topic_id: 'T31',
    id: 'T31-D01',
    day: 1,
    subtopic_ids: ['T31-S01'],
    control_context: 'self_control_need',
    risk_level: 'urgent_support_required',
  }), 'blocked');
});

test('T31 mismatched subtopic and control context defaults to caution', () => {
  assert.equal(getDailySafetyMode({
    topic_id: 'T31',
    id: 'T31-D01',
    day: 1,
    subtopic_ids: ['T31-S02'],
    control_context: 'self_control_need',
    risk_level: 'routine',
  }), 'caution');
});
