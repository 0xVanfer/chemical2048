/**
 * Analysis of a substance library.
 *
 * Two questions are answered here, both of them about a configuration rather than about a round:
 * which substances can ever appear, and how far the target family can be built. Reachability starts
 * from the generation pool and repeatedly combines two reachable substances; a substance is
 * reachable when some pair of reachable substances adds up to it. Board geometry is ignored,
 * because geometry only makes a reachable substance harder to build, never impossible.
 *
 * The walk is a single pass rather than a relaxation loop. A product always holds strictly more
 * atoms than either of its reactants, so deciding substances in ascending atom count settles each
 * one before anything that could depend on it: when a substance is reached, both of the reactants
 * that could build it were already decided. That is also why the combination graph cannot contain a
 * cycle, and why no cycle check exists here any more: a step that can only grow the molecule can
 * never return to where it started.
 */

import { combineProduct, complementCounts } from './combining.js';
import { computeSpawnPool } from './spawn-pool.js';
import { substanceKey } from './substance.js';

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
 *   derivation: Map<string, {a: string, b: string}>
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
    for (const firstIndex of ascending) {
      const first = library.substances[firstIndex];
      // Every reactant holds fewer atoms than the product, so the rest of the list cannot build it.
      if (first.atoms >= product.atoms) break;
      if (!reachable.has(first.key)) continue;
      const complement = complementCounts(product.counts, first.counts);
      if (!complement) continue;
      const secondIndex = library.index.get(substanceKey(complement, library.elements));
      if (secondIndex === undefined) continue;
      if (!reachable.has(library.substances[secondIndex].key)) continue;
      if (combineProduct(library, firstIndex, secondIndex) !== productIndex) continue;
      reachable.add(product.key);
      derivation.set(product.key, {
        a: first.key,
        b: library.substances[secondIndex].key,
      });
      break;
    }
  }

  const unreachable = library.substances
    .filter((substance) => !reachable.has(substance.key))
    .map((substance) => substance.key);

  // A substance that is neither in the pool nor reachable through any combination is inert: its
  // status entry only takes part in the hash.
  const wasted = library.substances
    .filter((substance) => !reachable.has(substance.key) && substance.status !== 0)
    .map((substance) => substance.key);

  return { seed, reachable, unreachable, wasted, pairs: countCombinations(library), derivation };
}

/**
 * Count the combinable pairs of a library.
 *
 * The count is taken over the whole library rather than over the reachable substances, because it
 * answers "does this library hold any way to combine at all": a configuration that forbids its
 * single atoms from reacting is a choice a player is allowed to make, while a library in which no
 * two substances combine is broken.
 *
 * @param {object} library Library object.
 * @returns {number} Number of unordered pairs that combine.
 */
function countCombinations(library) {
  let total = 0;
  for (let first = 0; first < library.substances.length; first += 1) {
    for (let second = first; second < library.substances.length; second += 1) {
      if (combineProduct(library, first, second) !== null) total += 1;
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
    const step = report.derivation.get(key);
    if (!step) return;
    visit(step.a);
    visit(step.b);
    steps.push(`${step.a} + ${step.b} → ${key}`);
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
    },
  };
}
