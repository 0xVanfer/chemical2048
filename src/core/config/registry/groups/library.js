/**
 * Registry entries: the substance library parameters.
 *
 * Everything that decides which substances exist comes before anything that decides how they
 * behave: the element set and its per element atom limits are stored first, then the derived step
 * that enumerates the library from those parameters. Later steps address substances by their index
 * in the library this group produces, so the order here is what makes those indexes meaningful.
 */

import {
  DEFAULT_ELEMENTS,
  MAX_ELEMENTS,
  MAX_ELEMENT_COUNT,
  elementByCode,
  elementCode,
  validateElementSet,
} from '../../../elements.js?v=76d480c146';
import { customEntry, enumEntry, fromTernary, getPath, intEntry } from '../../entries.js?v=8ee93317e9';
import { LIBRARY_ORDER_MODE_TABLE } from '../../options.js?v=9f2f51bb0b';
import { ELEMENT_DIGIT_COUNT, pushInteger } from '../steps.js?v=40cc5ff124';

/** Ordered entries describing which substances the configuration can address. */
export const LIBRARY_ENTRIES = [
  intEntry({ key: 'library.elementCount', label: '元素种类数', group: '物质库', path: 'library.elements.length', min: 1, max: MAX_ELEMENTS, fallback: 3 }),
  customEntry({
    key: 'library.elements',
    label: '元素种类与顺序',
    group: '物质库',
    kind: 'section',
    digitsOf: (context) => ELEMENT_DIGIT_COUNT * (getPath(context.config, 'library.elements.length', 3) || 3),
    encode(context) {
      const elements = context.config.library.elements ?? DEFAULT_ELEMENTS;
      const digits = [];
      for (const symbol of elements) pushInteger(digits, Math.max(0, elementCode(symbol)), ELEMENT_DIGIT_COUNT);
      return digits;
    },
    decode(context, read) {
      const count = getPath(context.config, 'library.elements.length', DEFAULT_ELEMENTS.length);
      const digits = read(ELEMENT_DIGIT_COUNT * count);
      const symbols = [];
      const problems = [];
      for (let position = 0; position < count; position += 1) {
        const code = fromTernary(digits.slice(position * ELEMENT_DIGIT_COUNT, (position + 1) * ELEMENT_DIGIT_COUNT));
        const symbol = elementByCode(code);
        if (symbol === null) problems.push(`元素编码 ${code} 不存在`);
        else symbols.push(symbol);
      }
      const validation = validateElementSet(symbols);
      if (!validation.ok || problems.length > 0) {
        context.errors.push(...validation.errors, ...problems);
        context.config.library.elements = [...DEFAULT_ELEMENTS];
        return;
      }
      context.config.library.elements = symbols;
    },
    describe(context) {
      return (context.config.library?.elements ?? []).join(' ') || '未定义';
    },
  }),
  customEntry({
    key: 'library.limits',
    label: '各元素原子数上限',
    group: '物质库',
    kind: 'section',
    digitsOf: (context) => ELEMENT_DIGIT_COUNT * ((context.config.library?.elements?.length) || 3),
    encode(context) {
      const elements = context.config.library.elements ?? DEFAULT_ELEMENTS;
      const limits = context.config.library.limits ?? {};
      const digits = [];
      for (const symbol of elements) pushInteger(digits, limits[symbol] ?? 0, ELEMENT_DIGIT_COUNT);
      return digits;
    },
    decode(context, read) {
      const elements = context.config.library.elements ?? DEFAULT_ELEMENTS;
      const digits = read(ELEMENT_DIGIT_COUNT * elements.length);
      const limits = {};
      elements.forEach((symbol, position) => {
        limits[symbol] = fromTernary(digits.slice(position * ELEMENT_DIGIT_COUNT, (position + 1) * ELEMENT_DIGIT_COUNT));
      });
      context.config.library.limits = limits;
    },
    describe(context) {
      const limits = context.config.library?.limits ?? {};
      return Object.entries(limits).map(([symbol, value]) => `${symbol}≤${value}`).join(' ') || '未定义';
    },
  }),
  intEntry({ key: 'library.minAtoms', label: '物质最少原子数', group: '物质库', path: 'library.minAtoms', min: 1, max: MAX_ELEMENT_COUNT, fallback: 1 }),
  intEntry({ key: 'library.maxAtoms', label: '非目标态物质最多原子数', group: '物质库', path: 'library.maxAtoms', min: 1, max: MAX_ELEMENT_COUNT, fallback: 6 }),
  intEntry({ key: 'library.familyMaxX', label: '目标态阶梯枚举深度（列出与哈希的范围）', group: '物质库', path: 'library.familyMaxX', min: 1, max: 6, fallback: 6 }),
  enumEntry({ key: 'library.order', label: '物质库排序', group: '物质库', path: 'library.order', values: LIBRARY_ORDER_MODE_TABLE, fallback: 'complexity' }),
];
