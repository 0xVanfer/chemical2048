/**
 * Graph analysis of a substance library and its reaction table.
 *
 * Four questions are answered here, all of them required before a configuration can be
 * called playable:
 * - reachability: which substances can ever appear, starting from the generation pool and
 *   repeatedly combining two reachable substances;
 * - target reachability: whether the configured victory target is inside that closure, and
 *   one witness chain that shows how to build it;
 * - cycle detection: whether the reaction graph contains a cycle, which conservation makes
 *   impossible, so a cycle means a rule was written incorrectly;
 * - deadlock detection: whether a board state still contains any legal reaction.
 *
 * Reachability treats a substance as reachable when it can be produced by a rule whose two
 * reactants are reachable, which is the standard relaxation: the analysis ignores board
 * geometry because geometry only makes a reachable substance harder, never impossible.
 */

import { MAX_ELEMENT_COUNT } from './elements.js';
import { targetFamilyIndex } from './formula.js';
import { computeSpawnPool } from './spawn-pool.js';

/**
 * Compute the reachable substance set of a configuration.
 *
 * @param {object} library Library object.
 * @param {object} table Reaction table.
 * @param {object} config Configuration object.
 * @returns {{
 *   seed: string[],
 *   reachable: Set<string>,
 *   unreachable: string[],
 *   wasted: string[],
 *   derivation: Map<string, {a: string, b: string}>
 * }} Reachability report.
 */
export function analyzeReachability(library, table, config) {
  const pool = computeSpawnPool(config, library);
  const seed = pool.entries.map((entry) => entry.formula);
  const reachable = new Set(seed);
  const derivation = new Map();

  let changed = true;
  while (changed) {
    changed = false;
    for (const rule of table.rules) {
      if (!rule.enabled || rule.experimental) continue;
      const a = library.substances[rule.a];
      const b = library.substances[rule.b];
      const product = library.substances[rule.product];
      if (!a || !b || !product) continue;
      if (!reachable.has(a.key) || !reachable.has(b.key)) continue;
      if (reachable.has(product.key)) continue;
      reachable.add(product.key);
      derivation.set(product.key, { a: a.key, b: b.key });
      changed = true;
    }
  }

  const unreachable = library.substances
    .filter((substance) => !reachable.has(substance.key))
    .map((substance) => substance.key);

  // A substance that is neither in the pool nor reachable through any rule is inert: its
  // status entry only takes part in the hash.
  const wasted = library.substances
    .filter((substance) => !reachable.has(substance.key) && substance.status !== 0)
    .map((substance) => substance.key);

  return { seed, reachable, unreachable, wasted, derivation };
}

/**
 * Check whether the configured victory target is reachable.
 *
 * @param {object} config Configuration object.
 * @param {object} library Library object.
 * @param {object} report Reachability report from analyzeReachability.
 * @returns {{
 *   mode: string,
 *   reachable: boolean,
 *   targetX: number,
 *   achievableX: number,
 *   witness: string[],
 *   message: string
 * }} Target analysis.
 */
export function analyzeGoal(config, library, report) {
  const goal = config.goal ?? {};
  const mode = goal.familyMode ?? 'familyX';
  const limits = library.limits ?? {};
  const elements = library.elements;
  // CxH2xOx needs 4x atoms in total, so the atom budget of the library caps x as well.
  const atomBudgetCap = Math.floor((library.maxAtoms ?? 0) / 4);
  const achievableByLimit = Math.min(
    ...['C', 'H', 'O'].map((symbol) => {
      if (!elements.includes(symbol)) return 0;
      const limit = limits[symbol] ?? 0;
      if (symbol === 'H') return Math.floor(limit / 2);
      return limit;
    }),
    atomBudgetCap,
    MAX_ELEMENT_COUNT,
  );
  const budgetNote = achievableByLimit <= 0
    ? '，物质库原子数上限不足 4 个，任何 (CH2O)x 都无法合成'
    : `，物质库与原子数上限只能支持 x=${achievableByLimit}`;

  if (mode === 'specific') {
    const formula = goal.specificSubstance ?? '';
    const exists = Boolean(formula) && library.index.has(formula);
    const reachable = exists && report.reachable.has(formula);
    return {
      mode,
      reachable,
      targetX: targetFamilyIndex(library.byFormula.get(formula)?.counts ?? [], elements),
      achievableX: achievableByLimit,
      witness: reachable ? witnessChain(formula, report) : [],
      message: reachable
        ? `指定物质 ${formula} 可达`
        : exists
          ? `指定物质 ${formula} 在物质库中但不可达，请检查反应表或生成池`
          : `指定物质 ${formula} 不在物质库中`,
    };
  }

  const targetX = goal.targetX ?? 1;
  const candidates = library.substances
    .filter((substance) => substance.familyX >= targetX && report.reachable.has(substance.key))
    .sort((left, right) => left.familyX - right.familyX);
  const best = candidates[0] ?? null;
  const reachable = Boolean(best);
  return {
    mode,
    reachable,
    targetX,
    achievableX: achievableByLimit,
    witness: best ? witnessChain(best.key, report) : [],
    message: reachable
      ? `目标 x=${targetX} 可达，最近的目标态为 ${best.key}`
      : `目标 x=${targetX} 不可达，物质库上限只能支持 x=${achievableByLimit}`,
  };
}

/**
 * Reconstruct one combination chain that leads to a substance.
 *
 * @param {string} formula Target formula.
 * @param {object} report Reachability report.
 * @returns {string[]} Steps ordered from the simplest substance to the target, each step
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
 * Detect cycles in the reaction graph.
 *
 * Every enabled rule is an edge from each reactant to the product. Because the product is
 * the element wise sum of its reactants, its atom count is strictly larger, so a correct
 * table is always acyclic. A cycle therefore points at a rule that violates conservation.
 *
 * @param {object} library Library object.
 * @param {object} table Reaction table.
 * @returns {{ acyclic: boolean, cycles: string[][] }} Cycle report.
 */
export function detectCycles(library, table) {
  const size = library.substances.length;
  const edges = Array.from({ length: size }, () => []);
  for (const rule of table.rules) {
    if (!rule.enabled || rule.experimental) continue;
    edges[rule.a].push(rule.product);
    if (rule.b !== rule.a) edges[rule.b].push(rule.product);
  }

  const index = new Array(size).fill(-1);
  const low = new Array(size).fill(0);
  const onStack = new Array(size).fill(false);
  const stack = [];
  const cycles = [];
  let counter = 0;

  const strongConnect = (start) => {
    const work = [[start, 0]];
    while (work.length > 0) {
      const frame = work[work.length - 1];
      const node = frame[0];
      if (frame[1] === 0) {
        index[node] = counter;
        low[node] = counter;
        counter += 1;
        stack.push(node);
        onStack[node] = true;
      }
      let advanced = false;
      while (frame[1] < edges[node].length) {
        const next = edges[node][frame[1]];
        frame[1] += 1;
        if (index[next] === -1) {
          work.push([next, 0]);
          advanced = true;
          break;
        }
        if (onStack[next]) low[node] = Math.min(low[node], index[next]);
      }
      if (advanced) continue;
      if (low[node] === index[node]) {
        const component = [];
        let member;
        do {
          member = stack.pop();
          onStack[member] = false;
          component.push(member);
        } while (member !== node && stack.length > 0);
        if (component.length > 1) {
          cycles.push(component.map((position) => library.substances[position].key));
        }
      }
      work.pop();
      if (work.length > 0) {
        const parent = work[work.length - 1][0];
        low[parent] = Math.min(low[parent], low[node]);
      }
    }
  };

  for (let node = 0; node < size; node += 1) {
    if (index[node] === -1) strongConnect(node);
  }

  return { acyclic: cycles.length === 0, cycles };
}

/**
 * Check whether a set of substances on the board contains any legal reaction.
 *
 * @param {number[]} substanceIndexes Substance indexes currently on the board.
 * @param {object} table Reaction table.
 * @returns {boolean} True when at least one enabled rule can consume a pair.
 */
export function boardHasLegalReaction(substanceIndexes, table) {
  const counts = new Map();
  for (const index of substanceIndexes) counts.set(index, (counts.get(index) ?? 0) + 1);
  for (const rule of table.rules) {
    if (!rule.enabled || rule.experimental) continue;
    const needA = counts.get(rule.a) ?? 0;
    if (needA < 1) continue;
    if (rule.a === rule.b) {
      if (needA < 2) continue;
    } else if ((counts.get(rule.b) ?? 0) < 1) {
      continue;
    }
    return true;
  }
  return false;
}

/**
 * Run the full analysis suite for a configuration.
 *
 * @param {object} config Configuration object.
 * @param {object} library Library object.
 * @param {object} table Reaction table.
 * @returns {object} Aggregate analysis report.
 */
export function analyzeConfiguration(config, library, table) {
  const reachability = analyzeReachability(library, table, config);
  const goal = analyzeGoal(config, library, reachability);
  const cycles = detectCycles(library, table);
  const pool = computeSpawnPool(config, library);
  const enabledRules = table.rules.filter((rule) => rule.enabled && !rule.experimental);
  return {
    reachability,
    goal,
    cycles,
    pool,
    summary: {
      substances: library.substances.length,
      rules: table.rules.length,
      enabledRules: enabledRules.length,
      reachable: reachability.reachable.size,
      unreachable: reachability.unreachable.length,
      seedSize: reachability.seed.length,
    },
  };
}
