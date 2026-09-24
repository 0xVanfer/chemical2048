/**
 * Substance status policy.
 *
 * Stability is a property of chemistry, not a setting. The library enumerates every formula the
 * element limits allow, which is far more than chemistry has names for, so the policy grants a
 * stable status in exactly three cases:
 *
 * 1. an element on its own (a single atom) uses `singleAtomStatus`;
 * 2. a member of the (CH2O)x family uses `targetFamilyStatus`;
 * 3. a composition listed in `known-structures.js` uses `knownStructureStatus`.
 *
 * Everything else is combinatorial spill-over: HO3, H8O4, C2H8O2 and the rest have no structure,
 * so they can neither stay on the board nor be assembled into anything. They use `otherStatus`,
 * which is restricted to a status that leaves the board on its own: an unstable tier or disabled.
 * `enforceStructureStatus` makes that restriction hold for every path a status can arrive through:
 * library generation, a stored configuration, an imported configuration ID, the substance editor
 * and user generated content. A configuration therefore cannot silently turn a substance that does
 * not exist into a tile that never leaves.
 *
 * "Leaves the board on its own" is what the restriction is about, so the list of allowed statuses
 * cannot be derived from the stable whitelist alone: `EXPERIMENTAL` is not whitelisted, but it
 * carries no countdown either, and a spill-over substance given that status would stay forever.
 * `isSpillOverStatus` is that list, and it is the single definition of it.
 *
 * A conditional status ("stable until marked unstable") is deliberately never the default for
 * spill-over, because a tile born from two quiet reactants would stay stable forever.
 *
 * Stability is also the game's notion of existence. A rule that narrows what a round may bring into
 * being asks a simpler question than chemistry does — can the board hold this? — and treats an
 * unstable composition as absent, which is what `existsInGame` answers.
 */

import { formatFormula, isTargetFamily, totalAtoms } from './formula.js?v=82bd000a2c';
import { isKnownStructure, KNOWN_STRUCTURE_LIMIT_ATOMS } from './known-structures.js?v=ee1783c7df';
import { STATUS, isWhitelisted, normalizeStatus, statusTicks } from './status.js?v=2c87e4a3bc';

/** Default status per substance category. Keys are what a config file stores. */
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

/**
 * Check whether a status is one a substance without a real structure may take.
 *
 * A composition the library enumerates but chemistry does not name has to leave the board by
 * itself: either its countdown runs out or it is not on the board at all. Every other status keeps
 * the tile alive for as long as the board is played, which is exactly what must not happen, so this
 * predicate — and not the stable whitelist — is what the policy and the structure rule test against.
 *
 * @param {unknown} code Status code or policy key.
 * @returns {boolean} True for the unstable tiers and for disabled.
 */
export function isSpillOverStatus(code) {
  const status = resolvePolicyStatus(code, STATUS.STABLE);
  if (status === STATUS.DISABLED) return true;
  return statusTicks(status) > 0 && !isWhitelisted(status);
}

/**
 * Statuses a substance without a real structure may take.
 *
 * Every status that would keep such a composition on the board forever is filtered out, so selecting
 * one of these can never keep a structure that does not exist on the board.
 */
export const UNSTABLE_STATUS_POLICIES = Object.freeze(
  STATUS_POLICIES.filter((entry) => isSpillOverStatus(entry.status)),
);

/** Status used for spill-over when a configuration asks for a stable one. */
export const SPILL_OVER_FALLBACK_STATUS = STATUS.UNSTABLE_3;

/** Default policy values, used when a configuration omits the policy block. */
export const DEFAULT_STATUS_POLICY = Object.freeze({
  singleAtomStatus: 'stable',
  targetFamilyStatus: 'stable',
  knownStructureStatus: 'stable',
  otherStatus: 'unstable3',
});

/**
 * Resolve a policy status field into a status code.
 *
 * The field may hold either a policy key such as "unstable3" or a raw status code, so that a
 * configuration file written by hand and a decoded configuration hash behave the same way.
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
 * Resolve a stored policy block into concrete statuses.
 *
 * `otherStatus` is clamped to a status that leaves the board on its own: spill-over must decay, no
 * matter what the stored configuration asks for.
 *
 * @param {object} [policy] Stored policy block.
 * @param {number|string} [policy.singleAtomStatus] Status of a single atom.
 * @param {number|string} [policy.targetFamilyStatus] Status of a (CH2O)x substance.
 * @param {number|string} [policy.knownStructureStatus] Status of a known stable structure.
 * @param {number|string} [policy.otherStatus] Status of a substance with no real structure.
 * @returns {{ singleAtomStatus: number, targetFamilyStatus: number, knownStructureStatus: number,
 *   otherStatus: number }} Resolved policy.
 */
export function resolveStatusPolicy(policy = {}) {
  const merged = { ...DEFAULT_STATUS_POLICY, ...policy };
  const other = resolvePolicyStatus(merged.otherStatus, SPILL_OVER_FALLBACK_STATUS);
  return {
    singleAtomStatus: resolvePolicyStatus(merged.singleAtomStatus, STATUS.STABLE),
    targetFamilyStatus: resolvePolicyStatus(merged.targetFamilyStatus, STATUS.STABLE),
    knownStructureStatus: resolvePolicyStatus(merged.knownStructureStatus, STATUS.STABLE),
    otherStatus: isSpillOverStatus(other) ? other : SPILL_OVER_FALLBACK_STATUS,
  };
}

/**
 * Check whether a composition has a structure that really exists.
 *
 * @param {number[]} counts Atom count per element.
 * @param {string[]} elements Active element set in canonical order.
 * @returns {boolean} True for an element, a (CH2O)x member or a listed known structure.
 */
export function hasRealStructure(counts, elements) {
  const total = totalAtoms(counts);
  if (total <= 1) return true;
  if (isTargetFamily(counts, elements)) return true;
  if (total <= KNOWN_STRUCTURE_LIMIT_ATOMS && isKnownStructure(formatFormula(counts, elements))) {
    return true;
  }
  return false;
}

/**
 * Check whether a status means the substance cannot stay on the board.
 *
 * Only the countdown statuses count: a substance that leaves on a timer is one the board cannot
 * hold, while a disabled substance is not on the board at all and an experimental one has no
 * countdown to run out of.
 *
 * @param {number} code Status code.
 * @returns {boolean} True for the unstable statuses.
 */
export function isUnstableStatus(code) {
  return statusTicks(code) > 0 && !isWhitelisted(code);
}

/**
 * Check whether a substance exists in the game.
 *
 * The game has one notion of existence and it is not the chemist's: a composition the board cannot
 * hold does not exist, so an unstable substance is treated as absent by every rule that asks what a
 * round may bring into being. Chemistry is a different question and the lessons answer it — hydroxyl,
 * a radical and a ketene are real species, and a level whose rule reads "nothing unstable is produced"
 * refuses them along with the counting artifacts, because what the rule asks is what the board can
 * hold and the answer is the same for all of them.
 *
 * @param {object} substance Substance record.
 * @returns {boolean} True when the substance exists in the game.
 */
export function existsInGame(substance) {
  if (!substance) return false;
  if (substance.status === STATUS.DISABLED) return false;
  return !isUnstableStatus(substance.status);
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
  if (total <= 1) return resolved.singleAtomStatus;
  if (isTargetFamily(counts, elements)) return resolved.targetFamilyStatus;
  if (total <= KNOWN_STRUCTURE_LIMIT_ATOMS && isKnownStructure(formatFormula(counts, elements))) {
    return resolved.knownStructureStatus;
  }
  return resolved.otherStatus;
}

/**
 * Clamp a requested status so that a substance without a real structure never becomes stable.
 *
 * This is the single guard behind the "no structure, no stable tile" rule. It is applied wherever
 * a status is written onto a substance record, so a generated substance, a configured one, an
 * imported one, a user generated one and one edited by hand all end up with the same answer.
 *
 * A request that keeps such a tile alive forever is replaced by the policy's spill-over status, and
 * that is the question `isSpillOverStatus` answers rather than "is it stable": the only statuses such
 * a composition may hold are the ones the board can let go of.
 *
 * @param {unknown} status Requested status code or policy key.
 * @param {number[]} counts Atom count per element.
 * @param {string[]} elements Active element set in canonical order.
 * @param {object} [policy] Stored or resolved policy block.
 * @returns {number} Status code that respects the structure rule.
 */
export function enforceStructureStatus(status, counts, elements, policy = {}) {
  const normalized = normalizeStatus(resolvePolicyStatus(status, STATUS.STABLE), STATUS.STABLE);
  if (hasRealStructure(counts, elements)) return normalized;
  if (isSpillOverStatus(normalized)) return normalized;
  return resolveStatusPolicy(policy).otherStatus;
}
