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


test('T03 day 14 fails closed without explicit caution metadata', () => {
  assert.equal(getDailySafetyMode({ topic_id: 'T03', id: 'ترس-14', day: 14 }), 'blocked');
});

test('T03 day 14 enters caution only with risk level and registered safety rules', () => {
  const cautionDay = {
    topic_id: 'T03',
    id: 'ترس-14',
    day: 14,
    risk_level: 'caution',
    safety_rule_ids: ['T03-D14-CAUTION-TEST'],
  };
  assert.equal(getDailySafetyMode(cautionDay), 'caution');
  assert.equal(getDailySafetyMode({ ...cautionDay, safety_rule_ids: [] }), 'blocked');
  assert.equal(getDailySafetyMode({ ...cautionDay, risk_level: 'routine' }), 'blocked');
});
