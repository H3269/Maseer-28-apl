import test from 'node:test';
import assert from 'node:assert/strict';
import { readAdaptiveViewportMetrics } from '../src/shared/adaptiveViewport.js';
test('adaptive viewport uses visible dimensions and accounts for keyboard overlap', () => {
  assert.deepEqual(readAdaptiveViewportMetrics({innerHeight:800,document:{documentElement:{clientHeight:800}},visualViewport:{height:800,offsetTop:0}}),{layoutHeight:800,visualHeight:800,visualTop:0,bottomGap:0});
  assert.deepEqual(readAdaptiveViewportMetrics({innerHeight:800,document:{documentElement:{clientHeight:800}},visualViewport:{height:520,offsetTop:0}}),{layoutHeight:800,visualHeight:520,visualTop:0,bottomGap:280});
  assert.deepEqual(readAdaptiveViewportMetrics({innerHeight:800,document:{documentElement:{clientHeight:800}},visualViewport:{height:520,offsetTop:40}}),{layoutHeight:800,visualHeight:520,visualTop:40,bottomGap:240});
});
test('adaptive viewport falls back without VisualViewport support', () => {
  assert.deepEqual(readAdaptiveViewportMetrics({innerHeight:640,document:{documentElement:{clientHeight:640}}}),{layoutHeight:640,visualHeight:640,visualTop:0,bottomGap:0});
});
