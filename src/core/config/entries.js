/**
 * Configuration entry factories.
 *
 * Every configurable item of the game is described by one entry. An entry knows how many
 * ternary digits it occupies, how to read its value out of a configuration object, how to
 * fold that value into ternary digits and how to write it back during decoding. The
 * entries created here are purely mechanical; the ordered list of entries lives in
 * registry/entries.js, and that order is what makes a configuration hash reproducible.
 *
 * Digit conventions:
 * - a value with width w occupies exactly w ternary digits, most significant digit first;
 * - an entry able to hold n distinct values needs the smallest w with 3^w >= n digits;
 * - dynamically sized entries ask the context for their width, which allows variable
 *   length sections such as the per-substance status block to stay reversible.
 */

/**
 * Number of ternary digits needed to address `values` distinct values.
 *
 * @param {number} values Count of distinct values, at least 1.
 * @returns {number} Ternary digit count, possibly 0 for a single valued entry.
 */
export function digitsFor(values) {
  if (!Number.isFinite(values) || values <= 1) return 0;
  let digits = 1;
  let capacity = 3;
  while (capacity < values) {
    capacity *= 3;
    digits += 1;
  }
  return digits;
}

/**
 * Read a dotted path out of an object.
 *
 * @param {object} source Source object.
 * @param {string} path Dotted path, for example "board.rows".
 * @param {unknown} [fallback] Value returned when the path is missing.
 * @returns {unknown} Resolved value.
 */
export function getPath(source, path, fallback = undefined) {
  if (!path) return source;
  const parts = path.split('.');
  let cursor = source;
  for (const part of parts) {
    if (cursor === null || cursor === undefined) return fallback;
    cursor = cursor[part];
  }
  return cursor === undefined ? fallback : cursor;
}

/**
 * Write a dotted path into an object, creating intermediate objects when needed.
 *
 * @param {object} target Target object.
 * @param {string} path Dotted path.
 * @param {unknown} value Value to store.
 * @returns {object} The target object.
 */
export function setPath(target, path, value) {
  const parts = path.split('.');
  let cursor = target;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index];
    if (typeof cursor[part] !== 'object' || cursor[part] === null) cursor[part] = {};
    cursor = cursor[part];
  }
  cursor[parts[parts.length - 1]] = value;
  return target;
}

/**
 * Split an integer into its ternary digits.
 *
 * @param {number} value Non negative integer.
 * @param {number} digits Digit count.
 * @returns {number[]} Digits, most significant first.
 */
export function toTernary(value, digits) {
  const output = new Array(digits).fill(0);
  let rest = Math.max(0, Math.trunc(value));
  for (let index = digits - 1; index >= 0; index -= 1) {
    output[index] = rest % 3;
    rest = Math.floor(rest / 3);
  }
  return output;
}

/**
 * Rebuild an integer from ternary digits.
 *
 * @param {number[]} digits Digits, most significant first.
 * @returns {number} Integer value.
 */
export function fromTernary(digits) {
  let value = 0;
  for (const digit of digits) value = value * 3 + digit;
  return value;
}

/**
 * Look up the index of a configured value inside the value table of an entry.
 *
 * Values may be primitives or objects carrying a `key` field.
 *
 * @param {Array<unknown>} values Value table.
 * @param {unknown} candidate Configured value.
 * @returns {number} Index, or -1 when the value is absent.
 */
export function indexOfValue(values, candidate) {
  for (let index = 0; index < values.length; index += 1) {
    const entry = values[index];
    if (entry !== null && typeof entry === 'object') {
      const key = entry.key;
      if (key === candidate) return index;
      if (candidate !== null && typeof candidate === 'object' && candidate.key === key) return index;
    } else if (entry === candidate) {
      return index;
    }
  }
  return -1;
}

/**
 * Describe a value table entry for the debug panel.
 *
 * @param {unknown} entry Table entry.
 * @returns {string} Text label.
 */
export function valueLabel(entry) {
  if (entry !== null && typeof entry === 'object') {
    return entry.label ?? entry.key ?? String(entry);
  }
  return String(entry);
}

/**
 * Create an enum style entry.
 *
 * The configured value is stored as its index inside the value table, which keeps enum
 * storage stable when labels change.
 *
 * @param {object} input Entry input.
 * @param {string} input.key Unique entry key.
 * @param {string} [input.label] Human readable label.
 * @param {string} [input.group] Group label used by the debug panel.
 * @param {string} input.path Dotted configuration path.
 * @param {Array<unknown>} input.values Value table.
 * @param {unknown} [input.fallback] Value used when the configuration value is unknown.
 * @returns {object} Configuration entry.
 */
export function enumEntry(input) {
  const values = input.values;
  const digits = digitsFor(values.length);
  return {
    key: input.key,
    label: input.label ?? input.key,
    group: input.group ?? '其他',
    kind: 'enum',
    path: input.path,
    digits,
    values,
    encode(context) {
      const value = getPath(context.config, input.path);
      const index = indexOfValue(values, value);
      if (index < 0) {
        context.warnings.push(`配置项 ${input.key} 的取值 ${String(value)} 不在取值表中，已按默认值处理`);
        return toTernary(0, digits);
      }
      return toTernary(index, digits);
    },
    decode(context, read) {
      const index = fromTernary(read(digits));
      const entry = values[index];
      const value = entry !== null && entry !== undefined && typeof entry === 'object'
        ? entry.key
        : entry;
      setPath(context.config, input.path, value ?? input.fallback ?? values[0]);
    },
    describe(context) {
      const value = getPath(context.config, input.path, input.fallback ?? values[0]);
      const index = indexOfValue(values, value);
      return `${valueLabel(value)} [${index < 0 ? '?' : index}]`;
    },
  };
}

/**
 * Create an integer range entry.
 *
 * The stored digits hold `value - min`, so the digit count is derived from the range
 * width rather than from the absolute maximum.
 *
 * @param {object} input Entry input.
 * @param {string} input.key Unique entry key.
 * @param {string} [input.label] Human readable label.
 * @param {string} [input.group] Group label.
 * @param {string} input.path Dotted configuration path.
 * @param {number} input.min Inclusive lower bound.
 * @param {number} input.max Inclusive upper bound.
 * @param {number} [input.fallback] Value used when the configuration value is missing.
 * @returns {object} Configuration entry.
 */
export function intEntry(input) {
  const span = input.max - input.min + 1;
  const digits = digitsFor(span);
  return {
    key: input.key,
    label: input.label ?? input.key,
    group: input.group ?? '其他',
    kind: 'int',
    path: input.path,
    digits,
    min: input.min,
    max: input.max,
    encode(context) {
      const raw = getPath(context.config, input.path, input.fallback ?? input.min);
      const numeric = Number.isFinite(raw) ? Math.trunc(raw) : (input.fallback ?? input.min);
      const clamped = Math.min(Math.max(numeric, input.min), input.max);
      if (clamped !== numeric) {
        context.warnings.push(`配置项 ${input.key} 的取值 ${numeric} 超出范围，已收敛到 ${clamped}`);
      }
      return toTernary(clamped - input.min, digits);
    },
    decode(context, read) {
      const value = fromTernary(read(digits)) + input.min;
      setPath(context.config, input.path, value);
    },
    describe(context) {
      const value = getPath(context.config, input.path, input.fallback ?? input.min);
      return `${String(value)} (${input.min} 至 ${input.max})`;
    },
  };
}

/**
 * Create a boolean entry occupying a single ternary digit.
 *
 * @param {object} input Entry input.
 * @param {string} input.key Unique entry key.
 * @param {string} [input.label] Human readable label.
 * @param {string} [input.group] Group label.
 * @param {string} input.path Dotted configuration path.
 * @param {boolean} [input.fallback] Value used when the configuration value is missing.
 * @returns {object} Configuration entry.
 */
export function boolEntry(input) {
  return {
    key: input.key,
    label: input.label ?? input.key,
    group: input.group ?? '其他',
    kind: 'bool',
    path: input.path,
    digits: 1,
    encode(context) {
      const raw = getPath(context.config, input.path, input.fallback ?? false);
      return [raw ? 1 : 0];
    },
    decode(context, read) {
      const value = read(1)[0] === 1;
      setPath(context.config, input.path, value);
    },
    describe(context) {
      const value = getPath(context.config, input.path, input.fallback ?? false);
      return value ? '是' : '否';
    },
  };
}

/**
 * Create a fully custom entry for sections whose layout depends on other entries.
 *
 * Custom entries receive the shared context so they can read freshly decoded values,
 * rebuild derived data such as the substance library, and consume or produce an arbitrary
 * number of ternary digits. A `digits` value of 0 marks a purely derived step that is
 * executed for its side effects only.
 *
 * @param {object} input Entry input.
 * @param {string} input.key Unique entry key.
 * @param {string} [input.label] Human readable label.
 * @param {string} [input.group] Group label.
 * @param {number} [input.digits] Fixed digit count.
 * @param {(context: object) => number} [input.digitsOf] Dynamic digit count.
 * @param {(context: object) => number[]} input.encode Digit producer.
 * @param {(context: object, read: (count: number) => number[]) => void} input.decode Digit consumer.
 * @param {(context: object) => string} [input.describe] Debug text producer.
 * @returns {object} Configuration entry.
 */
export function customEntry(input) {
  return {
    key: input.key,
    label: input.label ?? input.key,
    group: input.group ?? '其他',
    kind: input.kind ?? 'custom',
    digits: input.digits ?? 0,
    digitsOf: input.digitsOf,
    encode: input.encode,
    decode: input.decode,
    describe: input.describe ?? (() => '由上下文决定'),
  };
}
