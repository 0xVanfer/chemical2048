/**
 * Registry entries: format version, board geometry and the opening board.
 *
 * This is the first group of the ordered registry. Steps that describe the physical board come
 * before everything else because the initial board is dealt as soon as the configuration is
 * applied, and because a reader who wants to know where the digits start has the simplest possible
 * answer: with the format version.
 */

import { enumEntry, intEntry } from '../../entries.js';
import { CELL_SCALES } from '../../options.js';

/** Ordered entries for the format version, the board and the opening board. */
export const FOUNDATION_ENTRIES = [
  intEntry({ key: 'version', label: '配置格式版本', group: '元信息', path: 'version', min: 1, max: 8, fallback: 2 }),

  intEntry({ key: 'board.rows', label: '棋盘行数', group: '棋盘', path: 'board.rows', min: 3, max: 8, fallback: 4 }),
  intEntry({ key: 'board.cols', label: '棋盘列数', group: '棋盘', path: 'board.cols', min: 3, max: 8, fallback: 4 }),
  enumEntry({ key: 'board.cellScale', label: '格子缩放', group: '棋盘', path: 'board.cellScale', values: CELL_SCALES, fallback: 'medium' }),
  intEntry({ key: 'initial.tileCount', label: '初始块数', group: '棋盘', path: 'initial.tileCount', min: 1, max: 8, fallback: 2 }),
];
