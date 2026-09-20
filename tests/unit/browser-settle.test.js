/**
 * Browser check settle predicate tests.
 *
 * The browser check measures the board right after changing the device metrics. Waiting for "two
 * identical readings" was not enough: a viewport change first reflows the containers and only then
 * does the resize observer recompute the cell size, so the board spends the first ~110 ms carrying
 * the previous viewport's cell size. On the smallest phone the grid then overflows its own container,
 * which makes the reported box narrower *and* shorter than the viewport, and the old predicate
 * accepted that state — reporting an overflowing, invisible board on a layout that was in fact
 * correct.
 *
 * A race that only shows up in roughly one run out of ten cannot be pinned down by a test that
 * drives a real browser, so the decision itself is tested here against the exact readings the
 * browser produced.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CELL_GAP } from '../../src/ui/layout.js';
import { isSettled, sameGeometry } from '../../scripts/browser/layout.mjs';

/**
 * Cell sizes the check actually measured at each viewport, narrowest first.
 *
 * Recorded from a passing run so a change in how the board is sized shows up here as well as in the
 * browser check.
 */
const MEASURED_CELLS = Object.freeze([
  { name: 'phone-small', width: 320, height: 568, cell: 57 },
  { name: 'phone-portrait', width: 390, height: 844, cell: 73 },
  { name: 'phone-landscape-small', width: 568, height: 320, cell: 58 },
  { name: 'phone-landscape', width: 844, height: 390, cell: 73 },
  { name: 'tablet', width: 768, height: 1024, cell: 132 },
  { name: 'desktop', width: 1680, height: 1050, cell: 132 },
]);

/**
 * Build a reading with the given overrides and the documented defaults.
 *
 * @param {object} [overrides] Fields to override.
 * @returns {object} Reading shaped like the settle probe's output.
 */
function reading(overrides = {}) {
  return {
    cell: 57,
    gap: CELL_GAP,
    columns: 4,
    rows: 4,
    w: 258,
    h: 258,
    x: 31,
    y: 207,
    right: 289,
    bottom: 465,
    vw: 320,
    vh: 568,
    busy: 0,
    ...overrides,
  };
}

test('接受重排完成的棋盘', () => {
  assert.equal(isSettled(reading()), true);
});

test('拒绝尚未重排的旧视口状态', () => {
  // The exact reading the browser produced 8 ms after switching from a 1680x1050 desktop to a
  // 320x568 phone: the cell size still belongs to the desktop, so the grid overflows its container
  // and the box collapses to the container width of 280 while the rows stay 558 tall. The box is
  // therefore narrower *and* shorter than the viewport, and the old predicate accepted it.
  const stale = reading({
    cell: 132, w: 280, h: 558, x: 20, y: 57, right: 300, bottom: 615, vw: 320, vh: 568,
  });
  assert.equal(stale.w <= stale.vw + 1 && stale.h <= stale.vh + 1, true, '旧判据确实会接受这个状态');
  assert.equal(isSettled(stale), false, '新判据必须拒绝');
});

test('拒绝格子尺寸与渲染盒子不一致的状态', () => {
  // A stale cell size always disagrees with the drawn box in at least one direction. Containment is
  // satisfied on purpose so that only the consistency rule can be the reason for the rejection.
  const roomy = { vw: 640, vh: 640 };
  assert.equal(isSettled(reading({ cell: 132, ...roomy })), false, '盒子按 57px 画，格子却是 132px');
  assert.equal(
    isSettled(reading({ w: 558, x: 0, right: 558, ...roomy })),
    false,
    '盒子按 132px 画，格子却是 57px',
  );
  assert.equal(
    isSettled(reading({ h: 558, y: 0, bottom: 558, ...roomy })),
    false,
    '高度方向不一致',
  );
});

test('拒绝位置越界的棋盘', () => {
  // Width and height still fit and still match the cell size; only the position is wrong. A board
  // that has been pushed below the fold has to fail, which is what measuring only width and height
  // used to miss.
  assert.equal(isSettled(reading({ y: 357, bottom: 615 })), false, '下缘超出可视区域');
  assert.equal(isSettled(reading({ x: -40, right: 218 })), false, '左缘越界');
  assert.equal(isSettled(reading({ x: 100, right: 358 })), false, '右缘超出可视区域');
});

test('拒绝仍在播放动画的棋盘', () => {
  // Tiles enter from zero opacity over 180 ms; a reading taken then reports an invisible board.
  assert.equal(isSettled(reading({ busy: 1 })), false);
  assert.equal(isSettled(reading({ busy: 2 })), false);
});

test('拒绝无效的格子尺寸与网格形状', () => {
  assert.equal(isSettled(reading({ cell: 0 })), false);
  assert.equal(isSettled(reading({ columns: 0 })), false);
  assert.equal(isSettled(reading({ rows: 0 })), false);
});

test('检查访问的每个视口上，重排完成的几何都被接受', () => {
  for (const viewport of MEASURED_CELLS) {
    const extent = (count) => viewport.cell * count + CELL_GAP * (count - 1);
    const size = extent(4);
    // Centred inside the viewport: the real board is centred inside the stage rather than the
    // viewport, so the coordinates differ slightly. What matters here is that a settled geometry
    // with this cell size is accepted and lands fully inside the viewport.
    const x = Math.round((viewport.width - size) / 2);
    const y = Math.round((viewport.height - size) / 2);
    const settled = reading({
      cell: viewport.cell,
      w: size,
      h: size,
      x,
      y,
      right: x + size,
      bottom: y + size,
      vw: viewport.width,
      vh: viewport.height,
    });
    assert.ok(settled.right <= settled.vw, `${viewport.name} 横向应当落在视口内`);
    assert.ok(settled.bottom <= settled.vh, `${viewport.name} 纵向应当落在视口内`);
    assert.equal(isSettled(settled), true, `${viewport.name} 应当被接受`);
  }
});

test('两次读数只有在几何完全一致时才算稳定', () => {
  const before = reading();
  assert.equal(sameGeometry(before, reading()), true);
  assert.equal(sameGeometry(before, reading({ cell: 58, w: 262, h: 262 })), false, '格子与盒子都变了');
  assert.equal(sameGeometry(before, reading({ y: 208, bottom: 466 })), false, '只是位置变了也不稳定');
  assert.equal(sameGeometry(before, reading({ x: 30, right: 288 })), false, '只是横向位置变了也不稳定');
});
