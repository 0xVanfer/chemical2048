/**
 * Direct combination judgement.
 *
 * A combination is two into one: two substances on adjacent cells become a single new substance,
 * and the atoms are conserved, so the product is the element wise sum of its two reactants. That
 * single fact decides everything, which is why no reaction table exists: the product of a pair is
 * not looked up in a list, it is computed. A pair can combine exactly when both reactants may
 * react and the sum can come into being.
 *
 * What "can come into being" means is where the target family is special. A composition that the
 * library already holds is allowed when it may be produced. Above the enumerated range only a
 * (CH2O)x composition is allowed, and it comes into being at that moment: the ladder is the spine
 * of the game, it has no depth limit, and every other large combination stays impossible. That is
 * one decision, made in `combineOutcome`, and the three callers below differ only in what they do
 * with it — dry runs ask, the merge layer makes it exist.
 *
 * Two consequences follow from computing the product instead of storing it, and both are wanted:
 *
 * - a combination can never reduce a substance, because the sum has strictly more atoms than
 *   either reactant, so the game can never run backwards and the combination graph can never
 *   contain a cycle;
 * - the set of possible combinations follows the world. Every composition either exists in the
 *   library or is a ladder member, so a substance can no longer be unreachable because a derived
 *   rule list stopped short of it.
 *
 * A run of several adjacent cells is reduced by folding it from the sliding edge inwards: the
 * first two become a product, that product combines with the next cell, and so on. How many cells
 * one move may fold is decided by the merge layer, not here.
 */

import { addCounts, isTargetFamily } from './formula.js';
import { materializeSubstance } from './library.js';
import { STATUS } from './status.js';
import { substanceKey } from './substance.js';

/**
 * Check whether a substance may take part in a combination as a reactant.
 *
 * @param {object} substance Substance record.
 * @returns {boolean} True when the substance may react.
 */
export function canReactAsReactant(substance) {
  if (!substance) return false;
  if (substance.status === STATUS.DISABLED) return false;
  return substance.canReact !== false;
}

/**
 * Check whether a substance may appear as the product of a combination.
 *
 * @param {object} substance Substance record.
 * @returns {boolean} True when the substance may be produced.
 */
export function canActAsProduct(substance) {
  if (!substance) return false;
  if (substance.status === STATUS.DISABLED) return false;
  return substance.canBeProduct !== false;
}

/**
 * Decide what a pair of substances produces.
 *
 * This is the only place that answers the question, so every caller agrees on it. The returned
 * index is null when the composition is not in the library yet but is allowed to come into being,
 * which is the case for a target ladder member deeper than the enumerated range.
 *
 * @param {object} library Library object.
 * @param {number} firstIndex Index of the first reactant.
 * @param {number} secondIndex Index of the second reactant.
 * @returns {{ counts: number[], key: string, index: number|null }|null} Outcome, or null when the
 *   pair cannot combine.
 */
export function combineOutcome(library, firstIndex, secondIndex) {
  const first = library.substances[firstIndex];
  const second = library.substances[secondIndex];
  if (!canReactAsReactant(first) || !canReactAsReactant(second)) return null;

  const counts = addCounts(first.counts, second.counts);
  const key = substanceKey(counts, library.elements);
  const existing = library.index.get(key);
  if (existing !== undefined) {
    if (!canActAsProduct(library.substances[existing])) return null;
    return { counts, key, index: existing };
  }

  // Beyond the enumerated range a composition may only come into being as a target ladder member.
  // Nothing else is allowed to exist that large, which is what keeps the world's chemistry finite
  // in every direction except the one the game is about.
  if (!isTargetFamily(counts, library.elements)) return null;
  return { counts, key, index: null };
}

/**
 * Combine two substances that are both already in the library.
 *
 * Used where a combination is only being considered, never performed: reachability analysis, the
 * legality of a slide, and the synthesis paths a lesson lists. A ladder member that has not come
 * into being yet is not reported here, because it is not part of the library those callers speak
 * about.
 *
 * @param {object} library Library object.
 * @param {number} firstIndex Index of the first reactant.
 * @param {number} secondIndex Index of the second reactant.
 * @returns {number|null} Index of the product, or null when the pair cannot combine.
 */
export function combineProduct(library, firstIndex, secondIndex) {
  const outcome = combineOutcome(library, firstIndex, secondIndex);
  return outcome ? outcome.index : null;
}

/**
 * Combine two substances the way a move does, bringing the product into being when needed.
 *
 * @param {object} library Library object, extended in place when the product is a new ladder member.
 * @param {number} firstIndex Index of the first reactant.
 * @param {number} secondIndex Index of the second reactant.
 * @returns {number|null} Index of the product, or null when the pair cannot combine.
 */
export function combineForPlay(library, firstIndex, secondIndex) {
  const outcome = combineOutcome(library, firstIndex, secondIndex);
  if (!outcome) return null;
  if (outcome.index !== null) return outcome.index;
  return materializeSubstance(library, outcome.counts);
}

/**
 * Fold a run of adjacent cells into one product.
 *
 * The run is folded in line order, which the caller has already oriented so that the first entry
 * is the cell nearest the sliding edge: the product therefore always lands on that side, exactly
 * where a 2048 style merge puts it.
 *
 * @param {object} library Library object.
 * @param {number[]} indexes Substance indexes of the run, nearest the sliding edge first.
 * @param {(library: object, first: number, second: number) => number|null} [combine] Pair function
 *   to use, the play path by default.
 * @returns {number|null} Index of the final product, or null when the run cannot be folded.
 */
export function foldRun(library, indexes, combine = combineForPlay) {
  if (indexes.length < 2) return null;
  let accumulated = indexes[0];
  for (let position = 1; position < indexes.length; position += 1) {
    const next = combine(library, accumulated, indexes[position]);
    if (next === null) return null;
    accumulated = next;
  }
  return accumulated;
}

/**
 * List every substance a given substance can combine with.
 *
 * Used by the lesson texts and the debug panel, where the point is to show which routes exist
 * rather than to resolve a move.
 *
 * @param {object} library Library object.
 * @param {number} index Substance index.
 * @param {object} [options] Listing options.
 * @param {number} [options.limit] Maximum number of partners.
 * @returns {Array<{partner: number, product: number}>} Combinations, partner ascending.
 */
export function listCombinations(library, index, options = {}) {
  const limit = options.limit ?? Number.MAX_SAFE_INTEGER;
  const results = [];
  for (let other = 0; other < library.substances.length; other += 1) {
    if (results.length >= limit) break;
    const product = combineProduct(library, index, other);
    if (product === null) continue;
    results.push({ partner: other, product });
  }
  return results;
}

/**
 * List the pairs that produce a given substance.
 *
 * The product of a combination is computed rather than stored, so its producers are found by
 * scanning the compositions below it: for every substance small enough to be a reactant, the
 * complement is subtracted and looked up.
 *
 * @param {object} library Library object.
 * @param {number} productIndex Index of the wanted substance.
 * @param {object} [options] Listing options.
 * @param {number} [options.limit] Maximum number of pairs.
 * @returns {Array<[number, number]>} Reactant index pairs, first reactant ascending.
 */
export function listProducerPairs(library, productIndex, options = {}) {
  const limit = options.limit ?? Number.MAX_SAFE_INTEGER;
  const product = library.substances[productIndex];
  if (!product || !canActAsProduct(product)) return [];
  const results = [];
  for (let first = 0; first < library.substances.length; first += 1) {
    if (results.length >= limit) break;
    const complemented = complementCounts(product.counts, library.substances[first].counts);
    if (!complemented) continue;
    const secondIndex = library.index.get(substanceKey(complemented, library.elements));
    if (secondIndex === undefined) continue;
    if (combineProduct(library, first, secondIndex) !== productIndex) continue;
    // The pair is symmetric, so the half where the complement sits below the first reactant is the
    // duplicate of the other half; keeping one of the two is what makes the listing stable.
    if (secondIndex < first) continue;
    results.push([first, secondIndex]);
  }
  return results;
}

/**
 * Subtract one composition from another.
 *
 * @param {number[]} whole Composition to subtract from.
 * @param {number[]} part Composition to remove.
 * @returns {number[]|null} The remainder, or null when the part is not contained in the whole.
 */
export function complementCounts(whole, part) {
  const size = Math.max(whole.length, part.length);
  const remainder = [];
  for (let position = 0; position < size; position += 1) {
    const left = whole[position] ?? 0;
    const right = part[position] ?? 0;
    if (right > left) return null;
    remainder.push(left - right);
  }
  return remainder;
}
