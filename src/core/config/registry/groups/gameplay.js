/**
 * Registry entries: how a countdown runs.
 *
 * The resolution order of a slide is not configured: a combination is decided by the substances
 * involved, and the order follows from the sliding direction, so the behaviour is a property of the
 * model rather than a dial. What is left to configure is the countdown, which is an independent
 * decision about the tiles that survive a slide.
 */

import { boolEntry, enumEntry, intEntry } from '../../entries.js?v=8ee93317e9';
import { UNSTABLE_MARKINGS } from '../../options.js?v=9f2f51bb0b';

/** Ordered entries describing countdown decay. */
export const GAMEPLAY_ENTRIES = [
  intEntry({ key: 'countdown.decayPerStep', label: '每步衰减', group: '倒计时', path: 'countdown.decayPerStep', min: 1, max: 3, fallback: 1 }),
  boolEntry({ key: 'countdown.newTileImmune', label: '新块当步不倒计时', group: '倒计时', path: 'countdown.newTileImmune', fallback: true }),
  enumEntry({ key: 'countdown.marking', label: '稳定加不稳定的标记规则', group: '倒计时', path: 'countdown.marking', values: UNSTABLE_MARKINGS, fallback: 'inherit' }),
];
