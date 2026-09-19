/**
 * Generation pool.
 *
 * The pool describes which substances may appear on their own and how likely each of them
 * is. By default only the three single atoms are generated, with a long run ratio taken
 * from the configuration, which is 1:2:1 for C:H:O. Optional entries add small
 * intermediates and volatile C2/C3 species at a configurable frequency, and user generated
 * rules can add further entries.
 *
 * One weight vector is shared by every pool mode:
 * - ratio weights drive the single atoms;
 * - an explicit weight drives custom pool entries;
 * - a frequency level drives optional intermediates (none 0, rare 1, common 3, custom 5).
 *
 * Modes differ only in how a weight vector is turned into a draw: a strict bag rebuilds a
 * cycled multiset from the weights, weighted mode draws by weight and uniform mode ignores
 * the weights. Keeping one weight vector means the same configuration describes the same
 * long run ratio in every mode.
 */

import { DEFAULT_ELEMENTS } from './elements.js';
import { RATE_LEVELS } from './config/options.js';

/** Substance whose frequency is controlled by the CH2 class setting. */
const CH2_CLASS = Object.freeze(['CH2']);

/** Substances whose frequency is controlled by the C2/C3 setting. */
const C2C3_CLASS = Object.freeze(['C2', 'C3']);

/** Weights attached to the frequency levels. */
const RATE_WEIGHTS = Object.freeze({ none: 0, rare: 1, common: 3, custom: 5 });

/**
 * Resolve the frequency level of a key.
 *
 * @param {string} key Level key from RATE_LEVELS.
 * @returns {number} Integer weight.
 */
export function rateWeight(key) {
  return RATE_WEIGHTS[key] ?? 0;
}

/**
 * Read the frequency level key at an index.
 *
 * @param {number} index Level index.
 * @returns {string} Level key.
 */
export function rateLevelKey(index) {
  return RATE_LEVELS[index]?.key ?? 'none';
}

/**
 * Compute the generation pool of a configuration.
 *
 * @param {object} config Configuration object.
 * @param {object} library Library object.
 * @returns {{
 *   entries: Array<{formula: string, index: number, weight: number, reason: string}>,
 *   mode: string,
 *   issues: string[]
 * }} Pool description.
 */
export function computeSpawnPool(config, library) {
  const spawn = config.spawn ?? {};
  const issues = [];
  const weights = new Map();
  const reasons = new Map();
  const conditions = new Map();

  const add = (formula, weight, reason, condition) => {
    const index = library.index.get(formula);
    if (index === undefined) return;
    const substance = library.substances[index];
    if (!substance.canSpawn) return;
    if (weight <= 0) return;
    weights.set(formula, (weights.get(formula) ?? 0) + weight);
    reasons.set(formula, reason);
    if (condition) conditions.set(formula, condition);
  };

  const allowNonMonatomic = Boolean(spawn.allowNonMonatomic);
  const allowUnstable = Boolean(spawn.allowUnstable);

  const singleAtoms = library.substances.filter((substance) => substance.atoms === 1);
  if (singleAtoms.length === 0) {
    issues.push('物质库中没有可生成的单原子物质');
  }
  const ratio = spawn.ratio ?? {};
  for (const substance of singleAtoms) {
    if (!substance.canSpawn) continue;
    const symbol = primarySymbol(substance, library.elements);
    const weight = Number.isFinite(ratio[symbol]) ? ratio[symbol] : 0;
    add(substance.key, weight, '单原子比例');
  }

  for (const substance of library.substances) {
    if (substance.atoms === 1) continue;
    if (!substance.canSpawn) continue;
    if (!allowNonMonatomic) continue;
    if (substance.ticks > 0 && !allowUnstable) continue;
    const symbol = primarySymbol(substance, library.elements);
    const weight = Number.isFinite(ratio[symbol]) ? ratio[symbol] : 0;
    add(substance.key, Math.max(1, Math.round(weight / 2)), '非单原子允许生成');
  }

  const ch2Weight = rateWeight(spawn.ch2Rate ?? 'none');
  for (const formula of CH2_CLASS) add(formula, ch2Weight, 'CH2 类中间体');
  const c2c3Weight = rateWeight(spawn.c2c3Rate ?? 'none');
  for (const formula of C2C3_CLASS) add(formula, c2c3Weight, 'C2/C3 类不稳定态');

  for (const item of spawn.customPool ?? []) {
    add(item.formula, Number.isFinite(item.weight) ? item.weight : 1, '自定义生成池');
  }

  for (const rule of config.ugc?.spawnRules ?? []) {
    if (!config.ugc?.enabled || !config.ugc?.allowSpecialSpawn) continue;
    add(
      rule.formula,
      rateWeight(rateLevelKey(rule.rate ?? 0)),
      'UGC 特殊生成规则',
      UGC_SPAWN_CONDITIONS[rule.condition ?? 0]?.key ?? 'always',
    );
  }

  const entries = [...weights.entries()]
    .filter(([, weight]) => weight > 0)
    .map(([formula, weight]) => ({
      formula,
      index: library.index.get(formula),
      weight,
      reason: reasons.get(formula) ?? '生成池',
      condition: conditions.get(formula) ?? 'always',
    }));

  if (entries.length === 0) issues.push('生成池为空，游戏无法生成新物质');

  return { entries, mode: spawn.poolMode ?? 'bag', issues };
}

/**
 * Resolve the element symbol that carries the ratio weight of a substance.
 *
 * For single atoms the answer is the atom itself. For a multi atom substance the
 * element with the largest count decides, which keeps ratio weights meaningful when non
 * monatomic generation is enabled.
 *
 * @param {object} substance Substance record.
 * @param {string[]} elements Active element set.
 * @returns {string} Element symbol, or an empty string when the substance is empty.
 */
function primarySymbol(substance, elements) {
  let bestSymbol = elements[0] ?? '';
  let bestCount = -1;
  elements.forEach((symbol, position) => {
    const count = substance.counts[position] ?? 0;
    if (count > bestCount) {
      bestCount = count;
      bestSymbol = symbol;
    }
  });
  return bestSymbol;
}

/**
 * Build the weights array of a pool in a stable order.
 *
 * @param {Array<{formula: string, weight: number}>} entries Pool entries.
 * @returns {number[]} Weight vector aligned with the entry order.
 */
export function poolWeights(entries) {
  return entries.map((entry) => Math.max(0, entry.weight));
}

/**
 * Describe a pool for the debug panel.
 *
 * @param {object} pool Pool description from computeSpawnPool.
 * @returns {string} Text summary.
 */
export function describeSpawnPool(pool) {
  if (!pool.entries.length) return '空';
  const total = pool.entries.reduce((sum, entry) => sum + entry.weight, 0);
  return pool.entries
    .map((entry) => `${entry.formula} ${(entry.weight / total * 100).toFixed(1)}%`)
    .join('，');
}

/**
 * Sum of all element ratio weights, used by the reachability seed check.
 *
 * @param {object} config Configuration object.
 * @param {string[]} [elements] Active element set.
 * @returns {number} Total configured ratio weight.
 */
export function totalRatioWeight(config, elements = DEFAULT_ELEMENTS) {
  const ratio = config.spawn?.ratio ?? {};
  return elements.reduce((sum, symbol) => sum + (Number.isFinite(ratio[symbol]) ? ratio[symbol] : 0), 0);
}
