/**
 * Registry entries: the world a round is played in.
 *
 * The mode decides where atoms come from, the stocks are the supply of a finite round, and the
 * target is the ladder member the round is about. All three are plain parameters: the level a
 * player picks is a configuration like any other, which is what makes a level shareable as a hash.
 *
 * The supply is stored per element in element order, so the section is read after the element set
 * and never needs the assembled library.
 */

import { DEFAULT_ELEMENTS } from '../../../elements.js?v=76d480c146';
import { enumEntry, fromTernary, customEntry, intEntry } from '../../entries.js?v=8ee93317e9';
import { WORLD_MODE_TABLE } from '../../options.js?v=9f2f51bb0b';
import { pushInteger } from '../steps.js?v=40cc5ff124';

/**
 * Ternary digits per element of supply.
 *
 * Six digits hold 0 to 728, which is far more than a round can spend on one element while the
 * board only has a few dozen cells.
 */
const STOCK_DIGIT_COUNT = 6;

/** Largest supply one element can hold, derived from the digit width. */
export const MAX_STOCK = 3 ** STOCK_DIGIT_COUNT - 1;

/** Ordered entries describing the world of a round. */
export const WORLD_ENTRIES = [
  enumEntry({ key: 'world.mode', label: '玩法模式', group: '世界', path: 'world.mode', values: WORLD_MODE_TABLE, fallback: 'endless' }),
  customEntry({
    key: 'world.stocks',
    label: '各元素原料库存',
    group: '世界',
    kind: 'section',
    digitsOf: (context) => STOCK_DIGIT_COUNT * ((context.config.library?.elements?.length) || 3),
    encode(context) {
      const elements = context.config.library?.elements ?? DEFAULT_ELEMENTS;
      const stocks = context.config.world?.stocks ?? {};
      const digits = [];
      for (const symbol of elements) {
        pushInteger(digits, Math.min(Math.max(stocks[symbol] ?? 0, 0), MAX_STOCK), STOCK_DIGIT_COUNT);
      }
      return digits;
    },
    decode(context, read) {
      const elements = context.config.library?.elements ?? DEFAULT_ELEMENTS;
      const digits = read(STOCK_DIGIT_COUNT * elements.length);
      const stocks = {};
      elements.forEach((symbol, position) => {
        stocks[symbol] = fromTernary(
          digits.slice(position * STOCK_DIGIT_COUNT, (position + 1) * STOCK_DIGIT_COUNT),
        );
      });
      context.config.world = context.config.world ?? {};
      context.config.world.stocks = stocks;
    },
    describe(context) {
      const stocks = context.config.world?.stocks ?? {};
      return Object.entries(stocks).map(([symbol, value]) => `${symbol} ${value}`).join(' · ') || '未定义';
    },
  }),
  intEntry({ key: 'world.targetX', label: '通关目标（糖链深度）', group: '世界', path: 'world.targetX', min: 1, max: 26, fallback: 6 }),
];
