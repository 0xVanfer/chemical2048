/**
 * Direct combination judgement.
 *
 * A combination takes a run of adjacent cells and makes one substance out of it: the atoms are
 * conserved, so the product is the element wise sum of the run, and that single fact decides
 * everything. No reaction table exists because the product is not looked up, it is computed, and a
 * run can combine exactly when every one of its cells may react and the sum can come into being.
 *
 * The run is judged as a whole, in one step. Nothing asks about the intermediate compositions of a
 * longer run, because in this game a composition that cannot stay on the board is treated as if it
 * did not exist: H + O + H is water because the sum is water, and not because hydroxyl exists on the
 * way there. A judgement that walked the run two cells at a time would refuse that path — the very
 * path this rule is here to allow — so the sum is the only question asked, and it is asked once.
 *
 * What "can come into being" means is where the target family is special. A composition that the
 * library already holds is allowed when it may be produced. Above the enumerated range only a
 * (CH2O)x composition is allowed, and it comes into being at that moment: the ladder is the spine
 * of the game, it has no depth limit, and every other large combination stays impossible. That is
 * one decision, made in `combineRunOutcome`, and the callers below differ only in what they do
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
 * How long a run one move may fold is decided by the merge layer, not here.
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
 * Decide what a run of adjacent substances produces, in one step.
 *
 * This is the only place that answers the question, so every caller agrees on it. The run is summed
 * as a whole and the sum is looked up once: a run of three cells is not three questions but one, and
 * the compositions in between are never consulted. The returned index is null when the sum is not in
 * the library yet but is allowed to come into being, which is the case for a target ladder member
 * deeper than the enumerated range.
 *
 * @param {object} library Library object.
 * @param {number[]} indexes Substance indexes of the run, from two cells upwards.
 * @returns {{ counts: number[], key: string, index: number|null }|null} Outcome, or null when the
 *   run cannot combine.
 */
export function combineRunOutcome(library, indexes) {
  if (!Array.isArray(indexes) || indexes.length < 2) return null;
  let counts = null;
  for (const index of indexes) {
    const substance = library.substances[index];
    if (!canReactAsReactant(substance)) return null;
    counts = counts === null ? [...substance.counts] : addCounts(counts, substance.counts);
  }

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
 * Combine a run the way a move does, bringing the product into being when needed.
 *
 * @param {object} library Library object, extended in place when the product is a new ladder member.
 * @param {number[]} indexes Substance indexes of the run, from two cells upwards.
 * @returns {number|null} Index of the product, or null when the run cannot combine.
 */
export function combineRun(library, indexes) {
  const outcome = combineRunOutcome(library, indexes);
  if (!outcome) return null;
  if (outcome.index !== null) return outcome.index;
  return materializeSubstance(library, outcome.counts);
}

/**
 * Decide what two substances produce.
 *
 * A pair is the shortest run there is, so this is the same judgement as `combineRunOutcome` with two
 * cells. It is kept apart because the questions that ask about a pair — may this direction change the
 * board, is there anything left to combine — are about neighbouring cells rather than about a run.
 *
 * @param {object} library Library object.
 * @param {number} firstIndex Index of the first reactant.
 * @param {number} secondIndex Index of the second reactant.
 * @returns {{ counts: number[], key: string, index: number|null }|null} Outcome, or null when the
 *   pair cannot combine.
 */
export function combineOutcome(library, firstIndex, secondIndex) {
  return combineRunOutcome(library, [firstIndex, secondIndex]);
}

/**
 * Combine two substances that are both already in the library.
 *
 * Used where a combination is only being considered, never performed: reachability analysis, and the
 * synthesis paths a lesson lists. A ladder member that has not come into being yet is not reported
 * here, because it is not part of the library those callers speak about.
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
 * List the pairs that produce a given substance.
 *
 * This is the model's query entry: it answers how a substance could be built without changing
 * anything, which is what a caller needs when it is asking a question rather than resolving a move.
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
