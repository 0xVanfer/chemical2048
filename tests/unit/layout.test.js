/**
 * Board sizing tests.
 *
 * The board has to be fully visible on a phone and on a desktop, which is the whole point of
 * deriving the cell size from measurements instead of a viewport guess. These tests therefore
 * check the property that matters rather than a table of constants: the drawn board must fit in
 * the area it was given, for every combination of viewport and board shape.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { boardExtent, CELL_GAP, CELL_LIMITS, computeCellSize, measureBox } from '../../src/ui/layout.js';

/** Viewports that must all work: two phones, a tablet and two desktops. */
const VIEWPORTS = Object.freeze([
  { name: 'iPhone SE 竖屏', width: 320, height: 568 },
  { name: 'iPhone 14 竖屏', width: 390, height: 844 },
  { name: 'iPhone 14 横屏', width: 844, height: 390 },
  { name: 'iPad 竖屏', width: 768, height: 1024 },
  { name: '笔记本', width: 1280, height: 800 },
  { name: '桌面宽屏', width: 1680, height: 1050 },
]);

/**
 * Board shapes to measure.
 *
 * The board is fixed at four by four, so only the second entry is a shape a configuration can produce;
 * the rest exercise the calculation itself, which takes a row and a column count. Keeping them costs
 * nothing and covers the degenerate shapes that a future board would land on.
 */
const SHAPES = Object.freeze([
  { rows: 3, cols: 3 },
  { rows: 4, cols: 4 },
  { rows: 5, cols: 5 },
  { rows: 4, cols: 6 },
]);

/** Board zoom levels. */
const SCALES = Object.freeze(['small', 'medium', 'large']);

test('任意视口与棋盘形状下棋盘都不会溢出可用区域', () => {
  for (const viewport of VIEWPORTS) {
    for (const shape of SHAPES) {
      for (const scale of SCALES) {
        // The board only gets part of the stage height: the top info area and the bottom toolbar live here too.
        const width = viewport.width - 24;
        const height = Math.max(80, viewport.height * 0.6);
        const cell = computeCellSize({ ...shape, scale, width, height, gap: CELL_GAP });
        const drawnWidth = boardExtent(cell, shape.cols);
        const drawnHeight = boardExtent(cell, shape.rows);
        assert.ok(
          drawnWidth <= width + 0.001,
          `${viewport.name} ${shape.rows}x${shape.cols} ${scale}：棋盘宽 ${drawnWidth} 超过可用 ${width}`,
        );
        assert.ok(
          drawnHeight <= height + 0.001,
          `${viewport.name} ${shape.rows}x${shape.cols} ${scale}：棋盘高 ${drawnHeight} 超过可用 ${height}`,
        );
      }
    }
  }
});

test('手机竖屏下格子仍然足够大可读', () => {
  const cell = computeCellSize({ rows: 4, cols: 4, scale: 'medium', width: 366, height: 520, gap: CELL_GAP });
  assert.ok(cell >= 60, `iPhone 宽度下格子应当不小于 60px，实际 ${cell}`);
});

test('格子尺寸始终落在允许范围内', () => {
  const tiny = computeCellSize({ rows: 4, cols: 4, width: 40, height: 40, gap: CELL_GAP });
  assert.equal(tiny, CELL_LIMITS.min);
  const huge = computeCellSize({ rows: 2, cols: 2, width: 4000, height: 4000, gap: CELL_GAP });
  assert.equal(huge, CELL_LIMITS.max);
});

test('尺寸无法测量时返回最小格子而不是非法值', () => {
  for (const input of [
    { width: 0, height: 400, rows: 4, cols: 4 },
    { width: 400, height: 0, rows: 4, cols: 4 },
    { width: Number.NaN, height: 400, rows: 4, cols: 4 },
  ]) {
    const cell = computeCellSize(input);
    assert.ok(Number.isInteger(cell) && cell > 0, `非法测量值必须给出整数格子，实际 ${cell}`);
  }
});

test('小号缩放不会超过中号与大号', () => {
  // The area must be small enough not to trigger the upper clamp, otherwise all three zooms hit the maximum cell at once.
  const base = { rows: 4, cols: 4, width: 400, height: 400, gap: CELL_GAP };
  const small = computeCellSize({ ...base, scale: 'small' });
  const medium = computeCellSize({ ...base, scale: 'medium' });
  const large = computeCellSize({ ...base, scale: 'large' });
  assert.ok(small < medium, `小号 ${small} 应当小于中号 ${medium}`);
  assert.ok(medium < large, `中号 ${medium} 应当小于大号 ${large}`);
});

test('测量优先使用布局尺寸，缺失时回落到矩形与默认值', () => {
  assert.deepEqual(measureBox({ clientWidth: 300, clientHeight: 200 }), { width: 300, height: 200 });
  assert.deepEqual(
    measureBox({ getBoundingClientRect: () => ({ width: 320, height: 240 }) }, { width: 10, height: 10 }),
    { width: 320, height: 240 },
  );
  assert.deepEqual(measureBox(null, { width: 375, height: 667 }), { width: 375, height: 667 });
  assert.deepEqual(
    measureBox({ clientWidth: 0, getBoundingClientRect: () => ({ width: 0, height: 0 }) }, { width: 5, height: 6 }),
    { width: 5, height: 6 },
  );
});

test('棋盘总尺寸按格子与间隙累加', () => {
  assert.equal(boardExtent(60, 4, 10), 270);
  assert.equal(boardExtent(60, 1, 10), 60);
});
