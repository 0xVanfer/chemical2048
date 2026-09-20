/**
 * Double tap detection tests.
 *
 * The board owns the whole touch surface, so the browser does not synthesise a double click
 * there: the gesture has to be recognised by hand. What matters is that it stays easy to hit and
 * impossible to trigger by accident, which is what these tests pin down.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createDoubleTapDetector } from '../../src/ui/double-tap.js';

/**
 * Build a detector with a controllable clock.
 *
 * @param {object} [options] Overrides.
 * @returns {{ detector: object, advance: (ms: number) => void }} Detector and clock.
 */
function build(options = {}) {
  let time = 0;
  const detector = createDoubleTapDetector({
    interval: options.interval ?? 320,
    distance: options.distance ?? 44,
    now: () => time,
  });
  return {
    detector,
    advance: (ms) => {
      time += ms;
    },
  };
}

test('同一位置的两次轻触是一次双击', () => {
  const { detector, advance } = build();
  assert.equal(detector.tap({ x: 100, y: 100 }), false, '第一次轻触只记录位置');
  advance(120);
  assert.equal(detector.tap({ x: 104, y: 96 }), true, '间隔很短、位置很近时算双击');
});

test('间隔过长不构成双击', () => {
  const { detector, advance } = build({ interval: 300 });
  assert.equal(detector.tap({ x: 100, y: 100 }), false);
  advance(420);
  assert.equal(detector.tap({ x: 100, y: 100 }), false, '超过间隔的第二次轻触是新的一次点击');
});

test('位置相距过远不构成双击', () => {
  const { detector, advance } = build({ distance: 30 });
  assert.equal(detector.tap({ x: 100, y: 100 }), false);
  advance(100);
  assert.equal(detector.tap({ x: 160, y: 100 }), false, '换了一个格子的轻触不算双击');
});

test('三次轻触只触发一次双击', () => {
  const { detector, advance } = build();
  assert.equal(detector.tap({ x: 10, y: 10 }), false);
  advance(80);
  assert.equal(detector.tap({ x: 10, y: 10 }), true, '第二下触发');
  advance(80);
  assert.equal(detector.tap({ x: 10, y: 10 }), false, '第三下要从头开始计数');
  advance(80);
  assert.equal(detector.tap({ x: 10, y: 10 }), true, '第四下与第三下配成新的一次双击');
});

test('滑动会清掉待配对的轻触', () => {
  const { detector, advance } = build();
  assert.equal(detector.tap({ x: 200, y: 200 }), false);
  detector.reset();
  advance(60);
  assert.equal(detector.tap({ x: 200, y: 200 }), false, '滑动之后的轻触不应与滑动前的合并');
});

test('默认阈值适用于手指', () => {
  const { detector, advance } = build();
  assert.equal(detector.tap({ x: 0, y: 0 }), false);
  advance(300);
  assert.equal(detector.tap({ x: 40, y: 0 }), true, '默认允许 44 像素以内的抖动');
  advance(500);
  assert.equal(detector.tap({ x: 40, y: 0 }), false);
});
