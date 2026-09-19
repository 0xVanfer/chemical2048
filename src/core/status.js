/**
 * Substance status model.
 *
 * Every substance, including the single atoms C, H and O, owns an independent status.
 * A status is encoded with two ternary digits, so the value range is exactly 0 to 8 and
 * the nine documented statuses fill the range without gaps.
 *
 * Status semantics used across the engine:
 * - DISABLED substances cannot be spawned, cannot be produced and cannot appear on the
 *   initial board.
 * - STABLE substances are whitelisted and never carry a countdown.
 * - UNSTABLE_n substances carry an n step countdown from the moment they appear.
 * - STABLE_UNSTABLE_n substances behave like STABLE by default and use the n step
 *   countdown only when a marking rule marks them unstable.
 * - EXPERIMENTAL is reserved for user generated content and future extension: such a
 *   substance never spawns on its own but may exist as a reaction product.
 */

/** Status value range size (two ternary digits). */
export const STATUS_DIGITS = 2;

/** Status value range size. */
export const STATUS_COUNT = 9;

/** Canonical status codes. The numeric order is part of the hash format. */
export const STATUS = Object.freeze({
  DISABLED: 0,
  STABLE: 1,
  UNSTABLE_1: 2,
  UNSTABLE_3: 3,
  UNSTABLE_5: 4,
  STABLE_UNSTABLE_1: 5,
  STABLE_UNSTABLE_3: 6,
  STABLE_UNSTABLE_5: 7,
  EXPERIMENTAL: 8,
});

/** Placeholder status used when a UGC or extension slot is not filled. */
export const STATUS_UNUSED = Object.freeze({
  stable: false,
  ticks: 0,
  conditional: false,
  spawnable: false,
  producible: false,
  usable: false,
  label: '未使用',
});

/**
 * Full status metadata table indexed by status code.
 *
 * `stable` marks membership of the dynamically derived stable whitelist, `ticks` is the
 * countdown length in steps, `conditional` marks statuses whose countdown only starts
 * when a marking rule fires, `spawnable` marks statuses allowed in the generation pool
 * and `producible` marks statuses allowed as a reaction product.
 */
export const STATUS_TABLE = Object.freeze([
  {
    code: 0, key: 'DISABLED', label: '禁用', stable: false, ticks: 0,
    conditional: false, spawnable: false, producible: false, reserved: false,
  },
  {
    code: 1, key: 'STABLE', label: '稳定', stable: true, ticks: 0,
    conditional: false, spawnable: true, producible: true, reserved: false,
  },
  {
    code: 2, key: 'UNSTABLE_1', label: '不稳定 1 步', stable: false, ticks: 1,
    conditional: false, spawnable: true, producible: true, reserved: false,
  },
  {
    code: 3, key: 'UNSTABLE_3', label: '不稳定 3 步', stable: false, ticks: 3,
    conditional: false, spawnable: true, producible: true, reserved: false,
  },
  {
    code: 4, key: 'UNSTABLE_5', label: '不稳定 5 步', stable: false, ticks: 5,
    conditional: false, spawnable: true, producible: true, reserved: false,
  },
  {
    code: 5, key: 'STABLE_UNSTABLE_1', label: '稳定加不稳定 1 步', stable: true, ticks: 1,
    conditional: true, spawnable: true, producible: true, reserved: false,
  },
  {
    code: 6, key: 'STABLE_UNSTABLE_3', label: '稳定加不稳定 3 步', stable: true, ticks: 3,
    conditional: true, spawnable: true, producible: true, reserved: false,
  },
  {
    code: 7, key: 'STABLE_UNSTABLE_5', label: '稳定加不稳定 5 步', stable: true, ticks: 5,
    conditional: true, spawnable: true, producible: true, reserved: false,
  },
  {
    code: 8, key: 'EXPERIMENTAL', label: '实验保留', stable: false, ticks: 0,
    conditional: false, spawnable: false, producible: true, reserved: true,
  },
]);

/** Human readable labels used by editors and the debug panel. */
export const STATUS_LABELS = Object.freeze(STATUS_TABLE.map((entry) => entry.label));

/** Machine readable keys, aligned with the status code order. */
export const STATUS_KEYS = Object.freeze(STATUS_TABLE.map((entry) => entry.key));

/**
 * Normalise any incoming value into a valid status code.
 *
 * @param {unknown} value Candidate value.
 * @param {number} [fallback] Status code used when the candidate is not a valid code.
 * @returns {number} Status code inside 0 to 8.
 */
export function normalizeStatus(value, fallback = STATUS.STABLE) {
  const numeric = typeof value === 'string' ? Number.parseInt(value, 10) : value;
  if (!Number.isInteger(numeric) || numeric < 0 || numeric >= STATUS_COUNT) return fallback;
  return numeric;
}

/**
 * Fetch status metadata.
 *
 * @param {number} code Status code.
 * @returns {typeof STATUS_TABLE[number]} Metadata entry.
 */
export function statusMeta(code) {
  return STATUS_TABLE[normalizeStatus(code)] ?? STATUS_UNUSED;
}

/**
 * Check whether a status belongs to the dynamic stable whitelist.
 *
 * The whitelist is never a hand written list: it is derived from all substance statuses
 * at runtime and contains every substance whose status is STABLE or STABLE_UNSTABLE_n.
 *
 * @param {number} code Status code.
 * @returns {boolean} True when the status is stable or conditionally unstable.
 */
export function isWhitelisted(code) {
  return statusMeta(code).stable;
}

/**
 * Check whether a status may be generated by the generation pool.
 *
 * @param {number} code Status code.
 * @returns {boolean} True when the substance may spawn.
 */
export function canSpawnWithStatus(code) {
  return statusMeta(code).spawnable;
}

/**
 * Check whether a status may appear as a reaction product.
 *
 * @param {number} code Status code.
 * @returns {boolean} True when the substance may be produced.
 */
export function canBeProductWithStatus(code) {
  return statusMeta(code).producible;
}

/**
 * Countdown length in steps carried by a status.
 *
 * @param {number} code Status code.
 * @returns {number} 0, 1, 3 or 5.
 */
export function statusTicks(code) {
  return statusMeta(code).ticks;
}

/**
 * Check whether the countdown of a status only starts after a marking rule fires.
 *
 * @param {number} code Status code.
 * @returns {boolean} True for STABLE_UNSTABLE_n statuses.
 */
export function isConditionalStatus(code) {
  return statusMeta(code).conditional;
}

/**
 * Check whether a status fills an extension slot and is therefore in use.
 *
 * @param {number} code Status code.
 * @returns {boolean} True when the status is a real status.
 */
export function isUsableStatus(code) {
  const numeric = typeof code === 'string' ? Number.parseInt(code, 10) : code;
  return Number.isInteger(numeric) && numeric >= 0 && numeric < STATUS_COUNT;
}
