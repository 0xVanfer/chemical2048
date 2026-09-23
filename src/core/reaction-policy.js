/**
 * Reaction policy.
 *
 * Whether a substance may take part in a combination is part of the substance itself, which is why
 * the configuration stores the two permissions per substance — may it react, and may it be produced —
 * and the substance editor can flip either of them. A finite level uses those same switches to
 * describe itself: "what this level can and cannot make" is one of the things a level varies, and it
 * is a narrowing of the general rule rather than a second mechanism. Nothing new is stored — the level
 * writes the per substance flags like any other configuration edit, and the hash carries them the way
 * it carries every other substance state.
 *
 * Four policies are defined, each naming a class of substances and what stops happening to it:
 *
 * - `all`: nothing is narrowed, every substance behaves as its status says;
 * - `spillOverUnproducible`: a composition chemistry does not have at all cannot be produced. A
 *   combination into mere spill-over — H8O4, HO3, C2H8O2 and the rest of what enumerating the
 *   element limits produces — simply does not happen, so the tiles involved stay where they are and
 *   keep their atoms. A reactive species is a different case and is not touched: hydroxyl, a radical
 *   or a ketene is a real species, so it can be produced, and it is unstable, so it has to be folded
 *   into something else before it runs out;
 * - `spillOverInert`: such a composition can still be produced, but cannot react. It appears, it runs
 *   out of steps, and it leaves, and it can never be folded into anything else, so the atoms on it are
 *   lost. This is the harshest of the four: the supply is spent whether or not anything is built;
 * - `knownMoleculeInert`: the named small molecules cannot react either. The sugar ladder and the
 *   single atoms are untouched, so such a level can only be built through compositions that have no
 *   structure of their own, and the molecules that make ordinary play easy sit on the board instead.
 *
 * Single atoms are never touched by any policy: they are the raw material every level hands out, and
 * a policy that made them unusable would describe a board that cannot move at all.
 */

import { isRealSpecies } from './status-policy.js';
import { isKnownStructure } from './known-structures.js';
import { canBeProductWithStatus, STATUS } from './status.js';

/**
 * Level policies a level may ask for.
 *
 * The key is what a level record stores; the label is what the catalogue shows, and it is derived
 * back from the stored substance flags rather than read out of the record, so the catalogue can never
 * claim a policy the configuration does not actually play.
 */
export const LEVEL_POLICIES = Object.freeze([
  {
    key: 'all',
    label: '全部物质可合成',
    summary: '所有物质都能参与合成，产物也能继续参与合成',
    effect: 'none',
    target: 'none',
  },
  {
    key: 'spillOverUnproducible',
    label: '不存在的组成合不出来',
    summary: '化学上没有的组成不能作为产物出现；自由基这类真实但短暂的物种可以出现，只是留不住',
    effect: 'product',
    target: 'spillOver',
  },
  {
    key: 'spillOverInert',
    label: '不存在的组成不可合成',
    summary: '化学上没有的组成不能参与合成，只能留在棋盘上等到过期',
    effect: 'react',
    target: 'spillOver',
  },
  {
    key: 'knownMoleculeInert',
    label: '已知小分子不可合成',
    summary: '与糖链无关的已知分子不能参与合成，只能通过无结构的中间体搭建',
    effect: 'react',
    target: 'knownMolecule',
  },
]);

/** Policy keys in declaration order, for validation. */
export const LEVEL_POLICY_KEYS = Object.freeze(LEVEL_POLICIES.map((entry) => entry.key));

/**
 * Look up a policy.
 *
 * @param {string} key Policy key.
 * @returns {object|null} Policy entry, or null when the key is unknown.
 */
export function levelPolicy(key) {
  return LEVEL_POLICIES.find((entry) => entry.key === key) ?? null;
}

/**
 * Check whether a policy wants a specific substance to change.
 *
 * The question is asked about the composition, not about the record's current flags, so it answers
 * the same way before and after a policy has been applied and can therefore be used to recognise a
 * policy from the flags it produced.
 *
 * The two spill-over policies ask whether chemistry has the composition at all rather than whether it
 * can be stored. A radical is a real species that cannot be kept, so it is left alone by both; what
 * they narrow is the compositions enumeration produces and chemistry does not have.
 *
 * @param {string} policy Policy key.
 * @param {object} substance Substance record.
 * @param {string[]} elements Active element set.
 * @returns {boolean} True when the policy changes this substance.
 */
export function isTargetedBy(policy, substance, elements) {
  const entry = levelPolicy(policy);
  if (!entry || entry.effect === 'none') return false;
  if (!substance) return false;
  // A single atom is the raw material of every level, so no policy touches it.
  if (substance.atoms <= 1) return false;
  if (entry.target === 'spillOver') return !isRealSpecies(substance.counts, elements);
  if (entry.target === 'knownMolecule') {
    if (substance.familyX > 0) return false;
    return isKnownStructure(substance.key);
  }
  return false;
}

/**
 * Apply a level policy to an assembled library, in place.
 *
 * Only one permission is written per policy: a policy says what stops happening, not how the rest of
 * the game behaves, so an inert substance can still be produced and an unproducible one can still
 * react if it is on the board.
 *
 * @param {object} library Library object produced by generateLibrary.
 * @param {string} [policy] Policy key, "all" when omitted.
 * @returns {string[]} Keys of the substances the policy changed.
 */
export function applyLevelPolicy(library, policy = 'all') {
  const entry = levelPolicy(policy);
  if (!entry) throw new Error(`未知的关卡策略：${policy}`);
  if (entry.effect === 'none') return [];
  const changed = [];
  for (const substance of library.substances) {
    if (!isTargetedBy(policy, substance, library.elements)) continue;
    if (entry.effect === 'react') {
      if (substance.canReact === false) continue;
      substance.canReact = false;
    } else {
      if (substance.canBeProduct === false) continue;
      substance.canBeProduct = false;
    }
    changed.push(substance.key);
  }
  return changed;
}

/**
 * Recognise which policy a library was built with.
 *
 * The configuration stores substance flags, not a policy name, so the catalogue has to read the
 * answer back out of the library it assembled. A library whose changed substances match one of the
 * named policies exactly is reported as that policy; anything else is reported by count, because that
 * is what can honestly be said about it.
 *
 * @param {object} library Library object whose permissions are already final.
 * @returns {string} Label of the matching policy, or a count description.
 */
export function levelPolicyKeyOf(library) {
  // Only a flag that goes against what the status already says counts as an edit: a disabled
  // substance cannot be produced either, and that is the status talking, not a level policy.
  const flagged = library.substances.filter((substance) => {
    if (substance.status === STATUS.DISABLED) return false;
    if (substance.canReact === false) return true;
    return canBeProductWithStatus(substance.status) && substance.canBeProduct === false;
  });
  if (flagged.length === 0) return LEVEL_POLICIES[0].key;
  for (const policy of LEVEL_POLICIES) {
    if (policy.effect === 'none') continue;
    const expected = library.substances.filter(
      (substance) => isTargetedBy(policy.key, substance, library.elements),
    );
    const matches = expected.length === flagged.length && expected.every((substance) => {
      if (policy.effect === 'react') return substance.canReact === false;
      return substance.canBeProduct === false;
    });
    if (expected.length > 0 && matches) return policy.key;
  }
  return null;
}

export function describeLevelPolicy(library) {
  // Only a flag that goes against what the status already says counts as an edit: a disabled
  // substance cannot be produced either, and that is the status talking, not a level policy.
  const key = levelPolicyKeyOf(library);
  if (key) return levelPolicy(key).label;
  const flagged = library.substances.filter(
    (substance) => substance.status !== STATUS.DISABLED && substance.canReact === false,
  ).length;
  return `${flagged} 种物质的合成权限被改动`;
}
