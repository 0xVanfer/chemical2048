/**
 * Registry execution: encoding, decoding and the two reporting passes.
 *
 * All four passes walk the same ordered list with the same context object, which is why they live
 * together: a step is only correct if it behaves identically in an encode pass and in a decode pass,
 * and the reporting passes exist so the debug panel can show what a configuration costs without
 * reimplementing any of that logic.
 *
 * The context is the only state shared between steps. Steps that must talk to each other therefore
 * do it through the context, which keeps the step definitions free of ordering assumptions beyond
 * the order of the list itself.
 */

import { DEFAULT_ELEMENTS } from '../../elements.js';
import { REGISTRY } from './entries.js';

/**
 * Create a codec context.
 *
 * @param {'encode'|'decode'} mode Codec direction.
 * @returns {object} Context object shared by all steps.
 */
export function createContext(mode) {
  return {
    mode,
    config: {},
    elements: DEFAULT_ELEMENTS,
    library: null,
    table: null,
    digits: [],
    cursor: 0,
    warnings: [],
    errors: [],
  };
}

/**
 * Run the registry in encoding direction.
 *
 * @param {object} config Configuration object, never mutated.
 * @returns {{ digits: number[], warnings: string[], errors: string[], context: object }} Result.
 */
export function runEncode(config) {
  const context = createContext('encode');
  context.config = structuredClone(config);
  for (const step of REGISTRY) {
    const produced = step.encode(context) ?? [];
    context.digits.push(...produced);
  }
  return {
    digits: context.digits,
    warnings: context.warnings,
    errors: context.errors,
    context,
  };
}

/**
 * Run the registry in decoding direction.
 *
 * @param {number[]} digits Ternary digits produced by runEncode.
 * @returns {{ config: object, warnings: string[], errors: string[], context: object }} Result.
 */
export function runDecode(digits) {
  const context = createContext('decode');
  const stream = Array.isArray(digits) ? digits : [];
  let cursor = 0;
  const read = (count) => {
    if (count <= 0) return [];
    if (cursor + count > stream.length) {
      context.errors.push(`配置数据不足：还需要 ${count} 位三进制位，但已到达末尾`);
      const missing = new Array(count).fill(0);
      cursor = stream.length;
      return missing;
    }
    const slice = stream.slice(cursor, cursor + count);
    cursor += count;
    return slice;
  };
  for (const step of REGISTRY) {
    step.decode(context, read);
  }
  if (cursor !== stream.length) {
    context.warnings.push(`配置尾部有 ${stream.length - cursor} 位未使用的三进制位，可能来自更高版本的配置`);
  }
  context.consumed = cursor;
  return {
    config: context.config,
    warnings: context.warnings,
    errors: context.errors,
    context,
  };
}

/**
 * Describe every registry entry with its current value, for the debug panel.
 *
 * Derived steps are executed as they are encountered so that the description of a later
 * section sees the same library and reaction table that an encode pass would see.
 *
 * @param {object} config Configuration object.
 * @returns {Array<{key: string, label: string, group: string, digits: number, value: string}>} Rows.
 */
export function describeConfig(config) {
  const context = createContext('encode');
  context.config = structuredClone(config);
  const rows = [];
  for (const step of REGISTRY) {
    let digits = step.digits ?? 0;
    if (typeof step.digitsOf === 'function') {
      try {
        digits = step.digitsOf(context);
      } catch {
        digits = 0;
      }
    }
    if (step.kind === 'derived') {
      try {
        step.encode(context);
      } catch (error) {
        context.warnings.push(`派生步骤 ${step.key} 执行失败：${error.message}`);
      }
    }
    let value = '';
    try {
      value = step.describe ? step.describe(context) : '';
    } catch (error) {
      value = `读取失败：${error.message}`;
    }
    rows.push({ key: step.key, label: step.label, group: step.group, digits, value });
  }
  return rows;
}

/**
 * Count how many ternary digits a configuration occupies, per entry.
 *
 * @param {object} config Configuration object.
 * @returns {{ total: number, sections: Array<{key: string, label: string, group: string, digits: number}> }} Statistics.
 */
export function measureConfig(config) {
  const context = createContext('encode');
  context.config = structuredClone(config);
  const sections = [];
  let total = 0;
  for (const step of REGISTRY) {
    const produced = step.encode(context) ?? [];
    sections.push({
      key: step.key,
      label: step.label,
      group: step.group,
      digits: produced.length,
    });
    total += produced.length;
  }
  return { total, sections };
}
