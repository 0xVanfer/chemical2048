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
 * - `spillOverUnproducible`: a composition the board cannot hold cannot be produced. The rule reads
 *   the game's notion of existence, in which an unstable substance does not exist, so what it
 *   refuses is every unstable composition — the counting artifacts enumeration produces and the real
 *   species that cannot be stored alike. Nothing is lost by that: a combination is judged on the
 *   whole run at once, so H + O + H still becomes water even though H + O on its own does nothing;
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

import { existsInGame } from './status-policy.js?v=8b83b16e8a';
import { isKnownStructure } from './known-structures.js?v=ee1783c7df';
import { canBeProductWithStatus, STATUS } from './status.js?v=2c87e4a3bc';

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
    label: '什么都能合',
    summary: '任何组合都能合成，凑不成分子的那些也一样',
    effect: 'none',
    target: 'none',
  },
  {
    key: 'spillOverUnproducible',
    label: '只合得出真实分子',
    summary: '凑不成分子的组合根本合不出来，棋盘上只有真实存在的分子',
    effect: 'product',
    target: 'spillOver',
  },
  {
    key: 'spillOverInert',
    label: '凑不成分子不能再合',
    summary: '这类方块会出现，但不能再用它去合，只能等到点消失，原子跟着一起没了',
    effect: 'react',
    target: 'spillOver',
  },
  {
    key: 'knownMoleculeInert',
    label: '小分子不再参与合成',
    summary: '水、二氧化碳这类分子不能参与，只能靠凑不成分子的方块铺路',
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
 * The question is asked about the composition's standing in the game, not about the record's current
 * flags, so it answers the same way before and after a policy has been applied and can therefore be
 * used to recognise a policy from the flags it produced.
 *
 * The two spill-over policies ask whether the game has the substance at all, and in this game a
 * substance the board cannot hold does not exist: instability is what absence looks like, so a
 * radical is narrowed by them exactly like a counting artifact is.
 *
 * @param {string} policy Policy key.
 * @param {object} substance Substance record.
 * @returns {boolean} True when the policy changes this substance.
 */
export function isTargetedBy(policy, substance) {
  const entry = levelPolicy(policy);
  if (!entry || entry.effect === 'none') return false;
  if (!substance) return false;
  // A single atom is the raw material of every level, so no policy touches it.
  if (substance.atoms <= 1) return false;
  if (entry.target === 'spillOver') return !existsInGame(substance);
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
    if (!isTargetedBy(policy, substance)) continue;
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
 * List the substances whose permissions a level policy changed.
 *
 * Only a flag that goes against what the status already says counts as an edit: a disabled substance
 * cannot be produced either, and that is the status talking, not a level policy. Recognition and the
 * description of an unrecognised library both ask this, so a library that cannot be named is always
 * described by the same set of substances it was counted from.
 *
 * @param {object} library Library object whose permissions are already final.
 * @returns {object[]} Substances whose permission was written by a policy.
 */
function editedSubstances(library) {
  return library.substances.filter((substance) => {
    if (substance.status === STATUS.DISABLED) return false;
    if (substance.canReact === false) return true;
    return canBeProductWithStatus(substance.status) && substance.canBeProduct === false;
  });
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
 * @returns {string|null} Key of the matching policy, or null when the library matches none.
 */
export function levelPolicyKeyOf(library) {
  const flagged = editedSubstances(library);
  if (flagged.length === 0) return LEVEL_POLICIES[0].key;
  for (const policy of LEVEL_POLICIES) {
    if (policy.effect === 'none') continue;
    const expected = library.substances.filter(
      (substance) => isTargetedBy(policy.key, substance),
    );
    const matches = expected.length === flagged.length && expected.every((substance) => {
      if (policy.effect === 'react') return substance.canReact === false;
      return substance.canBeProduct === false;
    });
    if (expected.length > 0 && matches) return policy.key;
  }
  return null;
}

/**
 * Describe what a library can and cannot make.
 *
 * @param {object} library Library object whose permissions are already final.
 * @returns {string} Label of the matching policy, or a count description.
 */
export function describeLevelPolicy(library) {
  const key = levelPolicyKeyOf(library);
  if (key) return levelPolicy(key).label;
  return `${editedSubstances(library).length} 种物质的合成权限被改动`;
}
