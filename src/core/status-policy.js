/**
 * Default status policy.
 *
 * Per-substance statuses are free configuration values, but two situations need a
 * deterministic default: initialising a freshly generated substance library and filling
 * the status of a substance that a player adds later. Both cases are handled by this
 * policy, which is itself configuration driven, so no substance list is ever hard coded.
 *
 * Evaluation order of the policy (first matching rule wins):
 * 1. a substance of the (CH2O)x target family uses `targetFamilyStatus`;
 * 2. a single atom uses `singleAtomStatus`;
 * 3. an off ratio substance with at most `offRatioAtomLimit` atoms uses `offRatioStatus`;
 * 4. a substance with at most `stableAtomLimit` atoms becomes STABLE;
 * 5. everything else uses `largeAtomStatus`.
 */

import { STATUS } from './status.js';
import { isTargetFamily, totalAtoms } from './formula.js';

/** Off ratio and large molecule policy values. The order is part of the hash format. */
export const STATUS_POLICIES = Object.freeze([
  { key: 'stable', label: '稳定', status: STATUS.STABLE },
  { key: 'conditional1', label: '稳定加不稳定 1 步', status: STATUS.STABLE_UNSTABLE_1 },
  { key: 'conditional3', label: '稳定加不稳定 3 步', status: STATUS.STABLE_UNSTABLE_3 },
  { key: 'conditional5', label: '稳定加不稳定 5 步', status: STATUS.STABLE_UNSTABLE_5 },
  { key: 'unstable1', label: '不稳定 1 步', status: STATUS.UNSTABLE_1 },
  { key: 'unstable3', label: '不稳定 3 步', status: STATUS.UNSTABLE_3 },
  { key: 'unstable5', label: '不稳定 5 步', status: STATUS.UNSTABLE_5 },
  { key: 'disabled', label: '禁用', status: STATUS.DISABLED },
  { key: 'experimental', label: '实验保留', status: STATUS.EXPERIMENTAL },
]);

/** Stable whitelist scale presets. `custom` keeps `stableAtomLimit` as configured. */
export const WHITELIST_SCALES = Object.freeze([
  { key: 'small', label: '小', stableAtomLimit: 4 },
  { key: 'medium', label: '中', stableAtomLimit: 6 },
  { key: 'large', label: '大', stableAtomLimit: 26 },
  { key: 'custom', label: '自定义', stableAtomLimit: null },
]);

/** Default policy values, used when a configuration omits the policy block. */
export const DEFAULT_STATUS_POLICY = Object.freeze({
  whitelistScale: 'medium',
  stableAtomLimit: 6,
  offRatioAtomLimit: 4,
  offRatioStatus: 'conditional3',
  largeAtomStatus: 'stable',
  targetFamilyStatus: 'stable',
  singleAtomStatus: 'stable',
});

/**
 * Resolve a policy status field into a status code.
 *
 * The field may hold either a policy key such as "conditional3" or a raw status code, so
 * that a configuration file written by hand and a decoded configuration hash behave the
 * same way.
 *
 * @param {unknown} value Policy key or status code.
 * @param {number} fallback Status code used when the value is unknown.
 * @returns {number} Status code.
 */
export function resolvePolicyStatus(value, fallback = STATUS.STABLE) {
  if (typeof value === 'string') {
    const entry = STATUS_POLICIES.find((candidate) => candidate.key === value);
    return entry ? entry.status : fallback;
  }
  if (Number.isInteger(value) && value >= 0 && value < 9) return value;
  return fallback;
}

/**
 * Resolve a stored policy block into concrete limits and statuses.
 *
 * @param {object} [policy] Stored policy block.
 * @param {number|string} [policy.whitelistScale] Whitelist scale index or key.
 * @param {number} [policy.stableAtomLimit] Custom stable atom limit.
 * @param {number} [policy.offRatioAtomLimit] Atom limit for the off ratio rule.
 * @param {number|string} [policy.offRatioStatus] Status of off ratio substances.
 * @param {number|string} [policy.largeAtomStatus] Status of large substances.
 * @param {number|string} [policy.targetFamilyStatus] Status of target family substances.
 * @param {number|string} [policy.singleAtomStatus] Status of single atoms.
 * @returns {{ stableAtomLimit: number, offRatioAtomLimit: number, offRatioStatus: number,
 *   largeAtomStatus: number, targetFamilyStatus: number, singleAtomStatus: number,
 *   whitelistScale: number }} Resolved policy.
 */
export function resolveStatusPolicy(policy = {}) {
  const merged = { ...DEFAULT_STATUS_POLICY, ...policy };
  let scaleIndex = 1;
  if (typeof merged.whitelistScale === 'string') {
    const found = WHITELIST_SCALES.findIndex((entry) => entry.key === merged.whitelistScale);
    scaleIndex = found >= 0 ? found : 1;
  } else if (Number.isInteger(merged.whitelistScale)) {
    scaleIndex = Math.min(Math.max(merged.whitelistScale, 0), WHITELIST_SCALES.length - 1);
  }
  const scale = WHITELIST_SCALES[scaleIndex];
  const stableAtomLimit = scale.stableAtomLimit ?? merged.stableAtomLimit;
  return {
    whitelistScale: scaleIndex,
    stableAtomLimit,
    offRatioAtomLimit: merged.offRatioAtomLimit,
    offRatioStatus: resolvePolicyStatus(merged.offRatioStatus, STATUS.STABLE_UNSTABLE_3),
    largeAtomStatus: resolvePolicyStatus(merged.largeAtomStatus, STATUS.STABLE),
    targetFamilyStatus: resolvePolicyStatus(merged.targetFamilyStatus, STATUS.STABLE),
    singleAtomStatus: resolvePolicyStatus(merged.singleAtomStatus, STATUS.STABLE),
  };
}

/**
 * Derive the default status of a substance from the resolved policy.
 *
 * @param {number[]} counts Atom count per element.
 * @param {string[]} elements Active element set in canonical order.
 * @param {object} policy Resolved policy from resolveStatusPolicy.
 * @returns {number} Status code.
 */
export function defaultStatusFor(counts, elements, policy) {
  const resolved = resolveStatusPolicy(policy);
  const total = totalAtoms(counts);
  if (isTargetFamily(counts, elements)) return resolved.targetFamilyStatus;
  if (total <= 1) return resolved.singleAtomStatus;
  if (total <= resolved.offRatioAtomLimit) return resolved.offRatioStatus;
  if (total <= resolved.stableAtomLimit) return STATUS.STABLE;
  return resolved.largeAtomStatus;
}

/**
 * Turn an index inside STATUS_POLICIES into a status code.
 *
 * @param {number} index Policy index.
 * @returns {number} Status code, STABLE when the index is out of range.
 */
export function policyStatusByIndex(index) {
  const entry = STATUS_POLICIES[index];
  return entry ? entry.status : STATUS.STABLE;
}

/**
 * Turn a status code into the closest policy index.
 *
 * @param {number} status Status code.
 * @returns {number} Index inside STATUS_POLICIES.
 */
export function policyIndexByStatus(status) {
  const found = STATUS_POLICIES.findIndex((entry) => entry.status === status);
  return found >= 0 ? found : 0;
}
