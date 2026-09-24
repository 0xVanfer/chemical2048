/**
 * Element-count formula parsing, validation and formatting.
 *
 * Every substance in the game is written with an element-count formula: element symbol
 * followed by its atom count, elements in the order declared by the active element set,
 * counts of 1 and counts of 0 omitted. The parser here is strict on purpose: it rejects
 * functional group notation, condensed structural notation and abbreviated notation such
 * as COOH, CH3OH, CH3COOH or HCHO, because those notations are not element counts. A
 * combination adds up the notation of its cells to get the composition of the product, so a
 * text that does not say how many atoms of each element it holds cannot be played.
 */

import {
  DEFAULT_ELEMENTS,
  MAX_ELEMENT_COUNT,
  TARGET_CORE_SYMBOLS,
  TARGET_STOICHIOMETRY,
} from './elements.js?v=76d480c146';

/** Error raised when a formula cannot be interpreted as an element-count formula. */
export class FormulaError extends Error {
  /**
   * @param {string} code Stable machine readable error code.
   * @param {string} message Human readable Chinese description.
   * @param {string} [input] Original input text.
   */
  constructor(code, message, input = '') {
    super(message);
    this.name = 'FormulaError';
    this.code = code;
    this.input = input;
  }
}

const TOKEN_PATTERN = /([A-Z][a-z]?)|(\d+)/g;

/**
 * Parse a strict element-count formula into per-element atom counts.
 *
 * @param {string} formula Formula text, for example "C2H4O2".
 * @param {string[]} [elements] Active element set in canonical order.
 * @returns {number[]} Atom count per element, aligned with the element set order.
 * @throws {FormulaError} When the text is empty, malformed, out of order, not canonical
 *   or uses an unknown element symbol.
 */
export function parseFormulaStrict(formula, elements = DEFAULT_ELEMENTS) {
  if (typeof formula !== 'string') {
    throw new FormulaError('TYPE', '元素计数式必须是字符串', String(formula));
  }
  const text = formula.trim();
  if (text.length === 0) {
    throw new FormulaError('EMPTY', '元素计数式不能为空', formula);
  }
  if (text !== formula || /\s/.test(text)) {
    throw new FormulaError('SPACE', '元素计数式不允许包含空白字符', formula);
  }
  if (!/^[A-Za-z0-9]+$/.test(text)) {
    throw new FormulaError('CHAR', '元素计数式只允许字母和数字', formula);
  }
  if (/^[0-9]/.test(text)) {
    throw new FormulaError('LEADING_DIGIT', '元素计数式必须以元素符号开头', formula);
  }

  const counts = elements.map(() => 0);
  let lastElementIndex = -1;
  let cursor = 0;
  TOKEN_PATTERN.lastIndex = 0;

  let match = TOKEN_PATTERN.exec(text);
  while (match !== null) {
    if (match.index !== cursor) {
      const skip = text.slice(cursor, match.index);
      if (/[a-z]/.test(skip)) {
        throw new FormulaError(
          'CASE',
          `元素符号必须大写开头，不接受小写缩写写法：${skip}`,
          formula,
        );
      }
      throw new FormulaError('MALFORMED', `元素计数式格式错误：${text}`, formula);
    }
    cursor = match.index + match[0].length;

    if (match[1]) {
      // Element symbol token: must be known and in canonical element order. A repeated symbol
      // always violates the strictly increasing order, so the order check covers duplicates too.
      const symbol = match[1];
      const index = elements.indexOf(symbol);
      if (index < 0) {
        throw new FormulaError('UNKNOWN_ELEMENT', `不支持的元素符号：${symbol}`, formula);
      }
      if (index <= lastElementIndex) {
        throw new FormulaError(
          'ORDER',
          `元素顺序错误：${elements.join('')} 是固定顺序，${symbol} 出现位置不正确或重复出现`,
          formula,
        );
      }
      lastElementIndex = index;
      const next = TOKEN_PATTERN.exec(text);
      if (next === null) {
        counts[index] = 1;
        break;
      }
      if (next[2]) {
        cursor = next.index + next[0].length;
        counts[index] = parseCount(next[2], symbol, formula);
        match = TOKEN_PATTERN.exec(text);
        continue;
      }
      counts[index] = 1;
      match = next;
      continue;
    }

    // A number token without a preceding element symbol.
    throw new FormulaError('ORPHAN_COUNT', `数字 ${match[2]} 前缺少元素符号`, formula);
  }

  if (cursor !== text.length) {
    throw new FormulaError('MALFORMED', `元素计数式格式错误：${text}`, formula);
  }

  const total = counts.reduce((sum, value) => sum + value, 0);
  if (total === 0) {
    throw new FormulaError('EMPTY_SUBSTANCE', '元素计数式至少要包含一个原子', formula);
  }
  return counts;
}

/**
 * Parse a single count token.
 *
 * @param {string} digits Raw digit text.
 * @param {string} symbol Owning element symbol, used for error messages.
 * @param {string} formula Original formula text, used for error messages.
 * @returns {number} Parsed atom count.
 * @throws {FormulaError} When the count is zero, non canonical or too large.
 */
function parseCount(digits, symbol, formula) {
  if (digits.length > 1 && digits.startsWith('0')) {
    throw new FormulaError('LEADING_ZERO', `元素 ${symbol} 的数量不允许前导零`, formula);
  }
  const value = Number.parseInt(digits, 10);
  if (value === 0) {
    throw new FormulaError('ZERO_COUNT', `元素 ${symbol} 的数量为 0 时应省略该元素`, formula);
  }
  if (value === 1) {
    throw new FormulaError('EXPLICIT_ONE', `元素 ${symbol} 的数量为 1 时应省略数量`, formula);
  }
  if (value > MAX_ELEMENT_COUNT) {
    throw new FormulaError(
      'COUNT_RANGE',
      `元素 ${symbol} 的数量不能超过 ${MAX_ELEMENT_COUNT}`,
      formula,
    );
  }
  return value;
}

/**
 * Non-throwing wrapper around parseFormulaStrict.
 *
 * @param {string} formula Formula text.
 * @param {string[]} [elements] Active element set.
 * @returns {{ ok: true, counts: number[] } | { ok: false, error: FormulaError }} Result union.
 */
export function tryParseFormula(formula, elements = DEFAULT_ELEMENTS) {
  try {
    return { ok: true, counts: parseFormulaStrict(formula, elements) };
  } catch (error) {
    if (error instanceof FormulaError) return { ok: false, error };
    throw error;
  }
}

/**
 * Format per-element atom counts back into canonical element-count notation.
 *
 * @param {number[]} counts Atom count per element, aligned with the element set order.
 * @param {string[]} [elements] Active element set in canonical order.
 * @returns {string} Canonical formula text.
 */
export function formatFormula(counts, elements = DEFAULT_ELEMENTS) {
  let text = '';
  for (let index = 0; index < elements.length; index += 1) {
    const count = counts[index] ?? 0;
    if (count <= 0) continue;
    text += count === 1 ? elements[index] : `${elements[index]}${count}`;
  }
  return text;
}

/**
 * Check whether a formula is already written in canonical element-count notation.
 *
 * @param {string} formula Formula text.
 * @param {string[]} [elements] Active element set.
 * @returns {boolean} True when the text parses and equals its canonical rendering.
 */
export function isCanonicalFormula(formula, elements = DEFAULT_ELEMENTS) {
  const parsed = tryParseFormula(formula, elements);
  return parsed.ok && formatFormula(parsed.counts, elements) === formula;
}

/**
 * Best effort canonicalisation of a loose input text.
 *
 * Symbols are collected in any order, duplicates are merged and the result is rendered
 * in canonical order. Unknown symbols, malformed counts and empty input yield null.
 * This helper is meant for the "auto correct" action inside the editors, it is never
 * used when validating stored configuration values.
 *
 * @param {string} input Loose text, for example "CH3OH".
 * @param {string[]} [elements] Active element set.
 * @returns {string|null} Canonical formula, or null when the text cannot be repaired.
 */
export function normalizeFormula(input, elements = DEFAULT_ELEMENTS) {
  if (typeof input !== 'string') return null;
  const text = input.replace(/[\s:：·*()\[\]{}]/g, '');
  if (text.length === 0) return null;
  const totals = elements.map(() => 0);
  TOKEN_PATTERN.lastIndex = 0;
  let cursor = 0;
  let lastIndex = null;
  let match = TOKEN_PATTERN.exec(text);
  if (match === null) return null;
  while (match !== null) {
    if (match.index !== cursor) return null;
    cursor = match.index + match[0].length;
    if (match[1]) {
      const index = elements.indexOf(match[1]);
      if (index < 0) return null;
      lastIndex = index;
      match = TOKEN_PATTERN.exec(text);
      if (match !== null && match[2] && match.index === cursor) {
        cursor = match.index + match[0].length;
        const value = Number.parseInt(match[2], 10);
        if (!Number.isInteger(value) || value <= 0 || value > MAX_ELEMENT_COUNT) return null;
        totals[index] += value;
        lastIndex = null;
        match = TOKEN_PATTERN.exec(text);
        continue;
      }
      totals[index] += 1;
      lastIndex = null;
      continue;
    }
    // Orphan number: cannot be attributed to an element.
    if (lastIndex === null) return null;
  }
  if (totals.every((value) => value === 0)) return null;
  if (totals.some((value) => value > MAX_ELEMENT_COUNT)) return null;
  return formatFormula(totals, elements);
}

/**
 * Sum two atom count vectors element by element.
 *
 * @param {number[]} left Left operand counts.
 * @param {number[]} right Right operand counts.
 * @returns {number[]} Summed counts.
 */
export function addCounts(left, right) {
  const size = Math.max(left.length, right.length);
  const result = new Array(size).fill(0);
  for (let index = 0; index < size; index += 1) {
    result[index] = (left[index] ?? 0) + (right[index] ?? 0);
  }
  return result;
}

/**
 * Total atom count of a formula.
 *
 * @param {number[]} counts Atom count per element.
 * @returns {number} Sum of all atom counts.
 */
export function totalAtoms(counts) {
  return counts.reduce((sum, value) => sum + value, 0);
}

/**
 * Check whether a substance belongs to the winning (CH2O)x family.
 *
 * A substance belongs to the family when every element outside C, H and O has count 0,
 * carbon and oxygen counts are equal and hydrogen equals twice the carbon count. The
 * single atom carbon, hydrogen or oxygen formulas never belong to the family.
 *
 * @param {number[]} counts Atom count per element.
 * @param {string[]} [elements] Active element set.
 * @returns {boolean} True when the formula is CxH2xOx with x at least 1.
 */
export function isTargetFamily(counts, elements = DEFAULT_ELEMENTS) {
  return targetFamilyIndex(counts, elements) >= 1;
}

/**
 * Family index x of a (CH2O)x substance.
 *
 * @param {number[]} counts Atom count per element.
 * @param {string[]} [elements] Active element set.
 * @returns {number} x for CxH2xOx, or 0 when the substance is not in the family.
 */
export function targetFamilyIndex(counts, elements = DEFAULT_ELEMENTS) {
  const seen = new Map();
  for (let index = 0; index < elements.length; index += 1) {
    seen.set(elements[index], counts[index] ?? 0);
  }
  for (const [symbol, value] of seen.entries()) {
    if (!TARGET_CORE_SYMBOLS.includes(symbol) && value > 0) return 0;
  }
  const carbon = seen.get('C') ?? 0;
  const hydrogen = seen.get('H') ?? 0;
  const oxygen = seen.get('O') ?? 0;
  if (carbon < 1) return 0;
  if (carbon !== oxygen) return 0;
  if (hydrogen !== TARGET_STOICHIOMETRY.H * carbon) return 0;
  return carbon;
}

/**
 * Compare two count vectors in the canonical library order.
 *
 * Ordering is by total atom count first, then by element counts in element order.
 * This ordering is the stable substance library order used by the configuration hash.
 *
 * @param {number[]} left Left counts.
 * @param {number[]} right Right counts.
 * @returns {number} Negative when left sorts first, positive when right sorts first.
 */
export function compareCounts(left, right) {
  const leftTotal = totalAtoms(left);
  const rightTotal = totalAtoms(right);
  if (leftTotal !== rightTotal) return leftTotal - rightTotal;
  const size = Math.max(left.length, right.length);
  for (let index = 0; index < size; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (a !== b) return a - b;
  }
  return 0;
}
