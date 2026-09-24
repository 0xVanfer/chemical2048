/**
 * Registry entries: the generation system.
 *
 * The scalar settings come first because the two section steps below them store library indexes,
 * and the index width is derived from the library built earlier. The pool and the bag both store
 * indexes rather than formulas so that renaming a substance cannot change the hash.
 */

import { boolEntry, enumEntry, fromTernary, intEntry, toTernary } from '../../entries.js?v=8ee93317e9';
import { RATE_LEVELS, SPAWN_POOL_MODES, SPAWN_TIMINGS } from '../../options.js?v=9f2f51bb0b';
import { buildBagItems, buildPoolItems } from '../collectors.js?v=864d1d3906';
import { pushInteger, sectionStep, substanceIndexDigits } from '../steps.js?v=40cc5ff124';

/** Ordered entries describing which substances the game may generate on its own. */
export const SPAWN_ENTRIES = [
  enumEntry({ key: 'spawn.timing', label: '生成时机', group: '生成系统', path: 'spawn.timing', values: SPAWN_TIMINGS, fallback: 'afterMove' }),
  enumEntry({ key: 'spawn.poolMode', label: '生成池模式', group: '生成系统', path: 'spawn.poolMode', values: SPAWN_POOL_MODES, fallback: 'bag' }),
  intEntry({ key: 'spawn.bagCycleLength', label: '袋抽周期长度', group: '生成系统', path: 'spawn.bagCycleLength', min: 2, max: 9, fallback: 4 }),
  intEntry({ key: 'spawn.ratioC', label: '碳的长期比例', group: '生成系统', path: 'spawn.ratio.C', min: 0, max: 6, fallback: 1 }),
  intEntry({ key: 'spawn.ratioH', label: '氢的长期比例', group: '生成系统', path: 'spawn.ratio.H', min: 0, max: 6, fallback: 2 }),
  intEntry({ key: 'spawn.ratioO', label: '氧的长期比例', group: '生成系统', path: 'spawn.ratio.O', min: 0, max: 6, fallback: 1 }),
  intEntry({ key: 'spawn.variation', label: '局部随机波动', group: '生成系统', path: 'spawn.variation', min: 0, max: 3, fallback: 1 }),
  boolEntry({ key: 'spawn.allowUnstable', label: '允许生成不稳定态', group: '生成系统', path: 'spawn.allowUnstable', fallback: false }),
  boolEntry({ key: 'spawn.allowNonMonatomic', label: '允许生成非单原子', group: '生成系统', path: 'spawn.allowNonMonatomic', fallback: false }),
  enumEntry({ key: 'spawn.ch2Rate', label: 'CH2 类中间体生成概率', group: '生成系统', path: 'spawn.ch2Rate', values: RATE_LEVELS, fallback: 'none' }),
  enumEntry({ key: 'spawn.c2c3Rate', label: 'C2/C3 不稳定态生成概率', group: '生成系统', path: 'spawn.c2c3Rate', values: RATE_LEVELS, fallback: 'none' }),

  sectionStep({
    key: 'spawn.customPool',
    label: '自定义生成池',
    group: '生成系统',
    collect: (context) => (context.mode === 'encode' ? buildPoolItems(context) : []),
    encodeItem(context, item) {
      const digits = [];
      pushInteger(digits, item.index, substanceIndexDigits(context));
      pushInteger(digits, item.weight, 2);
      return digits;
    },
    decodeItem(context, read) {
      const index = fromTernary(read(substanceIndexDigits(context)));
      const weight = fromTernary(read(2));
      return { index, weight };
    },
    apply(context, items) {
      const pool = items
        .map((item) => ({
          formula: context.library.substances[item.index]?.key ?? '',
          weight: item.weight,
        }))
        .filter((item) => item.formula);
      if (context.mode === 'decode') {
        context.config.spawn.customPool = pool;
      }
      context.customPool = pool;
    },
    summary: (context) => `${(context.config.spawn?.customPool ?? []).length} 项`,
  }),
  sectionStep({
    key: 'spawn.bagSequence',
    label: '自定义袋序列',
    group: '生成系统',
    collect: (context) => (context.mode === 'encode' ? buildBagItems(context) : []),
    encodeItem(context, item) {
      return toTernary(item.index, substanceIndexDigits(context));
    },
    decodeItem(context, read) {
      return { index: fromTernary(read(substanceIndexDigits(context))) };
    },
    apply(context, items) {
      const sequence = items
        .map((item) => context.library.substances[item.index]?.key ?? '')
        .filter((formula) => formula);
      if (context.mode === 'decode') {
        context.config.spawn.bagSequence = sequence;
      }
      context.bagSequence = sequence;
    },
    summary: (context) => `${(context.config.spawn?.bagSequence ?? []).length} 项`,
  }),
];
