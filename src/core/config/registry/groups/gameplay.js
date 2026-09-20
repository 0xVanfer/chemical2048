/**
 * Registry entries: how a slide resolves, and how countdowns run.
 *
 * These two groups sit next to each other because they describe the same moment from two sides: the
 * merge settings decide which pairs react during a slide, and the countdown settings decide what
 * happens to the tiles that survive it. Neither depends on the library, so both are plain scalars.
 */

import { boolEntry, enumEntry, intEntry } from '../../entries.js';
import { MERGE_MODES, SCAN_ORDERS, UNSTABLE_MARKINGS } from '../../options.js';

/** Ordered entries describing merge resolution and countdown decay. */
export const GAMEPLAY_ENTRIES = [
  enumEntry({ key: 'merge.mode', label: '连续合并模式', group: '合并规则', path: 'merge.mode', values: MERGE_MODES, fallback: 'chain' }),
  enumEntry({ key: 'merge.scanOrder', label: '扫描顺序', group: '合并规则', path: 'merge.scanOrder', values: SCAN_ORDERS, fallback: 'head' }),
  boolEntry({ key: 'merge.allowSkip', label: '允许跳位匹配', group: '合并规则', path: 'merge.allowSkip', fallback: false }),
  intEntry({ key: 'merge.maxChainDepth', label: '最大链式深度', group: '合并规则', path: 'merge.maxChainDepth', min: 1, max: 8, fallback: 8 }),
  boolEntry({ key: 'merge.chainOnlyRespectRuns', label: '仅限连续相邻规则按原始连续段判定', group: '合并规则', path: 'merge.chainOnlyRespectRuns', fallback: true }),

  intEntry({ key: 'countdown.decayPerStep', label: '每步衰减', group: '倒计时', path: 'countdown.decayPerStep', min: 1, max: 3, fallback: 1 }),
  boolEntry({ key: 'countdown.newTileImmune', label: '新块当步不倒计时', group: '倒计时', path: 'countdown.newTileImmune', fallback: true }),
  enumEntry({ key: 'countdown.marking', label: '稳定加不稳定的标记规则', group: '倒计时', path: 'countdown.marking', values: UNSTABLE_MARKINGS, fallback: 'inherit' }),
];
