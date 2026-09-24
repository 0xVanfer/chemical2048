/**
 * Analysis of a substance library.
 *
 * Two questions are answered here, both of them about a configuration rather than about a round:
 * which substances can ever appear, and how far the target family can be built. Reachability starts
 * from the generation pool and repeatedly combines reachable substances; a substance is reachable
 * when some run of reachable substances adds up to it. Board geometry is ignored, because geometry
 * only makes a reachable substance harder to build, never impossible.
 *
 * The unit of reachability is a *run*, not a pair, because that is what a move folds: a run of two
 * to `MAX_FOLD_CELLS` adjacent cells is summed and judged in one step, so its compositions in
 * between never have to exist. H + H + O is water on the board, and an analysis that walked two
 * substances at a time would refuse that path while the engine allows it — which is how a board
 * that plainly can be played gets reported as one that cannot.
 *
 * The walk is a single pass rather than a relaxation loop. A product always holds strictly more
 * atoms than any reactant, so deciding substances in ascending atom count settles each one before
 * anything that could depend on it: when a substance is reached, every substance that could build it
 * was already decided. That is also why the combination graph cannot contain a cycle, and why no
 * cycle check exists here: a step that can only grow the molecule can never return to where it
 * started.
 */

import { MAX_FOLD_CELLS, canActAsProduct, combineRunOutcome, complementCounts } from './combining.js?v=3ff48ee7bf';
import { totalAtoms } from './formula.js?v=82bd000a2c';
import { familyCounts } from './library.js?v=d102da1212';
import { computeSpawnPool } from './spawn-pool.js?v=eb56e1da5e';
import { substanceKey } from './substance.js?v=21c2b49a35';

/**
 * Find one run of available substances whose compositions add up to a target.
 *
 * The search works downwards from the target: a piece is taken out of what is still missing and the
 * remainder is asked the same question with one slot fewer. Two prunings keep it small. A piece has
 * to be a sub-composition of the remainder, and the pieces are taken in library index order, so the
 * run is enumerated as the set of cells it is rather than as the many orders those cells could be
 * written in. Every run of the target is tried from the shortest length upwards, so the reported
 * run is the one a player would find first.
 *
 * What a piece may be is the caller's question and is answered by the `available` set: the whole
 * library when the caller asks whether anything can combine at all, the reachable substances when
 * the caller is building the reachability closure. Whether the run is *allowed* is not decided here
 * — that is one judgement and it lives in `combineRunOutcome`, which every caller applies to the run
 * this function returns.
 *
 * @param {object} library Library object.
 * @param {number[]} counts Compositions to reach, in element order.
 * @param {Set<string>} available Keys of the substances a piece may be.
 * @returns {string[]|null} Keys of the reactants, or null when no run of at most `MAX_FOLD_CELLS`
 *   available substances adds up to the target.
 */
function findRun(library, counts, available) {
  const pieces = [];

  /**
   * Try to cover a remainder with a fixed number of pieces.
   *
   * @param {number[]} remaining Compositions still to cover.
   * @param {number} slots Pieces still to place.
   * @param {number} startIndex Lowest library index a piece may take, which keeps a run a set.
   * @returns {string[]|null} Reactant keys, or null.
   */
  const search = (remaining, slots, startIndex) => {
    if (slots === 1) {
      const index = library.index.get(substanceKey(remaining, library.elements));
      if (index === undefined) return null;
      const last = library.substances[index];
      if (!available.has(last.key)) return null;
      pieces.push(last.key);
      return [...pieces];
    }
    for (let index = startIndex; index < library.substances.length; index += 1) {
      const candidate = library.substances[index];
      if (!available.has(candidate.key)) continue;
      const rest = complementCounts(remaining, candidate.counts);
      // A piece that takes no atoms would let the run repeat itself without making progress.
      if (!rest || totalAtoms(rest) === 0) continue;
      pieces.push(candidate.key);
      const found = search(rest, slots - 1, index);
      if (found) return found;
      pieces.pop();
    }
    return null;
  };

  for (let length = 2; length <= MAX_FOLD_CELLS; length += 1) {
    pieces.length = 0;
    const found = search(counts, length, 0);
    if (found) return found;
  }
  return null;
}

/**
 * Apply the combination rule to a run found by `findRun`.
 *
 * @param {object} library Library object.
 * @param {string[]|null} run Reactant keys.
 * @returns {object|null} Outcome from combineRunOutcome, or null when the run is not allowed.
 */
function judgeRun(library, run) {
  if (!run) return null;
  return combineRunOutcome(library, run.map((key) => library.index.get(key)));
}

/**
 * Check whether the substances a round opens with contain a run that combines.
 *
 * A round starts with tiles the generation pool produced and nothing else, so "can this
 * configuration be played" is a question about runs of pool substances. It is deliberately not the
 * question "does any pair in the library combine": the library holds substances no round ever hands
 * out, and it is exactly the runs of two or more cells that make an opening board playable.
 *
 * What a run may bring into being is bounded as well: a run of pool substances can only add up to a
 * composition the library holds or to a target ladder member no deeper than the atoms a run has to
 * spend, so the candidates are those and nothing else.
 *
 * @param {object} library Library object.
 * @param {string[]} seed Formulas the generation pool may place.
 * @returns {boolean} True when some run of the opening substances combines.
 */
function hasSeedRun(library, seed) {
  const available = new Set(seed.filter((formula) => library.index.has(formula)));
  if (available.size === 0) return false;
  let widest = 0;
  for (const key of available) {
    const substance = library.byFormula.get(key);
    if (substance) widest = Math.max(widest, substance.atoms);
  }
  const targets = library.substances
    .filter((substance) => canActAsProduct(substance))
    .map((substance) => substance.counts);
  const deepestX = Math.floor((widest * MAX_FOLD_CELLS) / 4);
  for (let depth = library.familyMaxX + 1; depth <= deepestX; depth += 1) {
    const counts = familyCounts(library.elements, depth).at(-1);
    if (counts) targets.push(counts);
  }
  return targets.some((counts) => judgeRun(library, findRun(library, counts, available)) !== null);
}

/**
 * Compute the reachable substance set of a configuration.
 *
 * @param {object} config Configuration object, used to derive the generation pool.
 * @param {object} library Library object.
 * @returns {{
 *   seed: string[],
 *   reachable: Set<string>,
 *   unreachable: string[],
 *   wasted: string[],
 *   pairs: number,
 *   advanceable: boolean,
 *   derivation: Map<string, string[]>
 * }} Reachability report.
 */
export function analyzeReachability(config, library) {
  const pool = computeSpawnPool(config, library);
  const seed = pool.entries.map((entry) => entry.formula);
  const reachable = new Set(seed);
  const derivation = new Map();

  const ascending = library.substances
    .map((substance, index) => ({ index, atoms: substance.atoms }))
    .sort((left, right) => left.atoms - right.atoms || left.index - right.index)
    .map((entry) => entry.index);

  for (const productIndex of ascending) {
    const product = library.substances[productIndex];
    if (reachable.has(product.key)) continue;
    if (!canActAsProduct(product)) continue;
    // A substance is reached by one run of already reachable substances. Every reactant holds fewer
    // atoms than the product, so the ascending pass has already decided all of them.
    const run = findRun(library, product.counts, reachable);
    const outcome = judgeRun(library, run);
    if (!outcome || outcome.index !== productIndex) continue;
    reachable.add(product.key);
    derivation.set(product.key, run);
  }

  const unreachable = library.substances
    .filter((substance) => !reachable.has(substance.key))
    .map((substance) => substance.key);

  // A substance that is neither in the pool nor reachable through any combination is inert: its
  // status entry only takes part in the hash.
  const wasted = library.substances
    .filter((substance) => !reachable.has(substance.key) && substance.status !== 0)
    .map((substance) => substance.key);

  return {
    seed,
    reachable,
    unreachable,
    wasted,
    pairs: countCombinations(library),
    advanceable: hasSeedRun(library, seed),
    derivation,
  };
}

/**
 * Count the combinable pairs of a library.
 *
 * The count describes the library rather than a round: it is how many unordered pairs of substances
 * add up to something that may exist, which is what a reader of the analysis wants to see next to
 * the number of substances. Whether a round can be played is a different question, about runs of the
 * substances it is actually handed, and it is answered by the reachability report's `advanceable`.
 *
 * @param {object} library Library object.
 * @returns {number} Number of unordered pairs that combine.
 */
function countCombinations(library) {
  let total = 0;
  for (let first = 0; first < library.substances.length; first += 1) {
    for (let second = first; second < library.substances.length; second += 1) {
      if (judgeRun(library, [library.substances[first].key, library.substances[second].key])) total += 1;
    }
  }
  return total;
}

/**
 * Describe how far the (CH2O)x target family can be built with the current configuration.
 *
 * The report never decides an outcome: it states whether any member of the family is inside the
 * reachability closure, which one is the shallowest, and one witness chain that builds it. The
 * depth of a member is an internal index and is not part of the message, because the interface
 * names substances instead of numbering them.
 *
 * @param {object} library Library object.
 * @param {object} report Reachability report from analyzeReachability.
 * @returns {{
 *   reachable: boolean,
 *   closest: string,
 *   depth: number,
 *   deepest: string,
 *   witness: string[],
 *   message: string
 * }} Target family analysis.
 */
export function analyzeFamily(library, report) {
  const family = library.substances.filter((substance) => substance.familyX > 0);
  const deepest = family.reduce(
    (best, substance) => (substance.familyX > (best?.familyX ?? 0) ? substance : best),
    null,
  );
  const candidates = family
    .filter((substance) => report.reachable.has(substance.key))
    .sort((left, right) => left.familyX - right.familyX);
  const best = candidates[0] ?? null;
  return {
    reachable: Boolean(best),
    closest: best?.key ?? '',
    depth: best?.familyX ?? 0,
    deepest: deepest?.key ?? '',
    witness: best ? witnessChain(best.key, report) : [],
    message: best
      ? `目标态可达，最近的目标态是 ${best.key}，最深可达 ${deepest?.key ?? best.key}`
      : `目标态不可达：物质库最深处是 ${deepest?.key ?? '（无）'}，但生成池与合成都到不了任何一级`,
  };
}

/**
 * Reconstruct one combination chain that leads to a substance.
 *
 * A step is one move, so it lists every cell of the run it folded: a substance built from three
 * cells is written as three reactants, exactly as the board resolves it. A substance the generation
 * pool hands out is not a step and is not listed, which is why the chain starts at the substances
 * the round is actually given.
 *
 * @param {string} formula Requested formula.
 * @param {object} report Reachability report.
 * @returns {string[]} Steps ordered from the simplest substance to the requested one, each step
 *   written as "A + B → C", for example ["C + H2O → CH2O", "CH2O + CH2O → C2H4O2"].
 */
export function witnessChain(formula, report) {
  const steps = [];
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key)) return;
    seen.add(key);
    const reactants = report.derivation.get(key);
    if (!reactants) return;
    for (const reactant of reactants) visit(reactant);
    steps.push(`${reactants.join(' + ')} → ${key}`);
  };
  visit(formula);
  return steps;
}

/**
 * Run the full analysis suite for a configuration.
 *
 * @param {object} config Configuration object, used to derive the generation pool.
 * @param {object} library Library object.
 * @returns {object} Aggregate analysis report.
 */
export function analyzeConfiguration(config, library) {
  const reachability = analyzeReachability(config, library);
  const family = analyzeFamily(library, reachability);
  const pool = computeSpawnPool(config, library);
  return {
    reachability,
    family,
    pool,
    summary: {
      substances: library.substances.length,
      reachable: reachability.reachable.size,
      unreachable: reachability.unreachable.length,
      seedSize: reachability.seed.length,
      pairs: reachability.pairs,
      advanceable: reachability.advanceable,
    },
  };
}
