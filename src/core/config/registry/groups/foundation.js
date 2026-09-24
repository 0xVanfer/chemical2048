/**
 * Registry entries: format version, board appearance and the opening board.
 *
 * This is the first group of the ordered registry. Steps that describe the physical board come
 * before everything else because the initial board is dealt as soon as the configuration is
 * applied, and because a reader who wants to know where the digits start has the simplest possible
 * answer: with the format version, followed by how the board is drawn.
 *
 * The shape of the board owns no digits: it is the four by four grid of `core/board-shape.js`, the
 * same grid in every configuration. Only how the cells are scaled to the window stays a setting,
 * because it is a drawing preference rather than a rule of the game.
 */

import { CONFIG_FORMAT_VERSION } from '../../codec.js?v=b33392ea8b';
import { enumEntry, intEntry } from '../../entries.js?v=8ee93317e9';
import { CELL_SCALES } from '../../options.js?v=9f2f51bb0b';

/** Ordered entries for the format version, the board appearance and the opening board. */
export const FOUNDATION_ENTRIES = [
  // The stored version is the one this build writes, so a configuration built without an explicit
  // version still carries the current format.
  intEntry({ key: 'version', label: '配置格式版本', group: '元信息', path: 'version', min: 1, max: 9, fallback: CONFIG_FORMAT_VERSION }),

  enumEntry({ key: 'board.cellScale', label: '格子缩放', group: '棋盘', path: 'board.cellScale', values: CELL_SCALES, fallback: 'medium' }),
  intEntry({ key: 'initial.tileCount', label: '初始块数', group: '棋盘', path: 'initial.tileCount', min: 1, max: 8, fallback: 2 }),
];
