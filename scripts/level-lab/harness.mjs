/**
 * Level harness.
 *
 * Turns a level description — the four parameters plus the two extras — into a real configuration and
 * plays it, which is the only way the laboratory looks at a level. The configuration is built through
 * `finiteLevel` and `configFromDefinition`, the same two functions the built in presets go through, so
 * a candidate is played as the configuration it would be if it were a preset: the same library, the
 * same substance flags, the same hash.
 *
 * The seeds are shared between all candidates on purpose. Two candidates then face the same sequence
 * of draws in the only sense in which that is possible — the draw itself depends on each level's own
 * supply — and the comparison is between levels rather than between pieces of luck.
 */

import { configFromDefinition, finiteLevel } from '../../src/core/config/index.js';
import { analyzeConfiguration } from '../../src/core/analysis.js';
import { buildAssets } from '../../src/core/config/index.js';
import { createWorld } from '../../src/core/world.js';
import { DEFAULT_WEIGHTS, playRound } from './player.mjs';

/** Seeds every candidate is played with. */
export const SCREEN_SEEDS = Object.freeze(['s1', 's2', 's3']);

/**
 * Name a candidate from its parameters.
 *
 * @param {object} spec Level parameters.
 * @returns {string} Short name, for example "x6-u5-all".
 */
export function specName(spec) {
  const tier = String(spec.otherStatus ?? 'unstable3').replace('unstable', 'u');
  const policy = { all: 'all', spillOverUnproducible: 'noJunkProd', spillOverInert: 'noJunk', knownMoleculeInert: 'noMol' }[spec.policy ?? 'all'];
  const immunity = spec.newTileImmune === false ? '-raw' : '';
  return `x${spec.targetX}-${tier}-${policy}${immunity}`;
}

/**
 * Build the configuration of a level description.
 *
 * @param {object} spec Level parameters, see finiteLevel.
 * @returns {object} Configuration object.
 */
export function specToConfig(spec) {
  return configFromDefinition({
    key: `lab-${specName(spec)}`,
    name: specName(spec),
    summary: '',
    ...finiteLevel(spec),
  });
}

/**
 * Describe what a level asks for, before it is played.
 *
 * The reachability analysis answers the questions that can be settled without playing: whether the
 * sugar is reachable at all under this reaction policy, and how many substances may combine. A
 * candidate whose sugar is unreachable is not worth playing, and one whose library holds no pairs
 * cannot move.
 *
 * @param {object} spec Level parameters.
 * @returns {object} Static description.
 */
export function describeSpec(spec) {
  const config = specToConfig(spec);
  const assets = buildAssets(config);
  const analysis = analyzeConfiguration(config, assets.library);
  // The world is the object that knows what the goal is called, so the description asks it rather
  // than naming the sugar from the depth itself.
  const world = createWorld(config, assets.elements);
  const need = 4 * world.targetX;
  const stocks = world.stocks ?? config.world.stocks;
  const total = Object.values(stocks).reduce((sum, amount) => sum + amount, 0);
  return {
    name: specName(spec),
    spec,
    targetX: world.targetX,
    targetKey: world.targetKey,
    stocks,
    total,
    need,
    scale: formatScale(stocks.C / world.targetX),
    familyReachable: analysis.family.reachable,
    closestFamily: analysis.family.closest,
    pairs: analysis.summary.pairs,
    substances: analysis.summary.substances,
    reactive: assets.library.substances.filter((substance) => substance.canReact !== false).length,
    spawnPool: analysis.pool.entries.map((entry) => entry.formula),
  };
}

/**
 * Play a level description several times.
 *
 * @param {object} spec Level parameters.
 * @param {object} [options] Run options.
 * @param {string[]} [options.seeds] Seeds to play.
 * @param {object} [options.weights] Score weights of the player.
 * @param {boolean} [options.trace] Collect a trace of every round.
 * @returns {object} Level description plus the round records and their summary.
 */
export function playSpec(spec, options = {}) {
  const seeds = options.seeds ?? SCREEN_SEEDS;
  const config = specToConfig(spec);
  const description = describeSpec(spec);
  const records = seeds.map((seed) => playRound({
    config,
    seed,
    weights: options.weights ?? DEFAULT_WEIGHTS,
    trace: Boolean(options.trace),
  }));
  const cleared = records.filter((record) => record.cleared).length;
  return {
    ...description,
    records,
    cleared,
    clearRate: cleared / records.length,
    medianSteps: median(records.map((record) => record.steps)),
    medianWaste: median(records.map((record) => record.wasteRatio)),
    outcomes: records.map((record) => record.outcome),
  };
}

/**
 * Round a supply multiple for display.
 *
 * The multiple is derived from the stocks, which are whole atoms, so it is only as exact as the
 * division: rounding it is what keeps a report readable.
 *
 * @param {number} value Supply multiple.
 * @returns {number} Multiple rounded to two decimals.
 */
export function formatScale(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Median of a list of numbers.
 *
 * @param {number[]} values Values.
 * @returns {number} Median.
 */
export function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
