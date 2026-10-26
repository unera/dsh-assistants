import test from 'node:test';
import assert from 'node:assert/strict';

import { revealOffset, scrollState, scrollStep } from '../src/client/scroll.js';

test('no arrows when the tabs fit', () => {
  assert.deepEqual(scrollState({ scrollLeft: 0, scrollWidth: 300, clientWidth: 300, contentWidth: 300 }), {
    overflow: false,
    left: false,
    right: false
  });
});

test('arrows appear when the content is wider, and both start disabled/enabled correctly', () => {
  const state = scrollState({ scrollLeft: 0, scrollWidth: 600, clientWidth: 300, contentWidth: 600 });
  assert.deepEqual(state, { overflow: true, left: false, right: true });
});

test('at the right end only the left arrow is active', () => {
  const state = scrollState({ scrollLeft: 300, scrollWidth: 600, clientWidth: 300, contentWidth: 600 });
  assert.deepEqual(state, { overflow: true, left: true, right: false });
});

test('a sub-pixel difference does not toggle the arrows', () => {
  const state = scrollState({ scrollLeft: 0, scrollWidth: 300.4, clientWidth: 300, contentWidth: 300.4 });
  assert.equal(state.overflow, false);
});

test('the step is three quarters of the strip, but never a nudge', () => {
  assert.equal(scrollStep(400), 300);
  assert.equal(scrollStep(60), 80);
  assert.equal(scrollStep(0), 80);
});

test('revealing a tab moves just enough, and not at all when it is already visible', () => {
  const strip = { left: 100, right: 400, scrollLeft: 0 };
  assert.equal(revealOffset(strip, { left: 120, right: 180 }), 0, 'already visible');
  assert.equal(revealOffset(strip, { left: 60, right: 120 }), -40, 'hidden on the left');
  assert.equal(revealOffset(strip, { left: 380, right: 460 }), 60, 'hidden on the right');
});
