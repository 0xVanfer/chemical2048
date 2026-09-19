/**
 * Generation sources.
 *
 * The spawner decides which single substance appears after a valid move. Four modes share
 * one weight vector computed by the core pool module:
 * - `bag` keeps the documented long run ratio exact by cycling a shuffled multiset, and
 *   keeps optional intermediates rare by drawing them as an occasional replacement;
 * - `weighted` draws by weight on every spawn;
 * - `uniform` ignores weights and draws uniformly;
 * - `custom` cycles the configured bag sequence, falling back to weighted draws when the
 *   sequence is empty.
 *
 * Local fluctuation is allowed on purpose: the ratio governs the long run, while a short
 * run may contain more oxygen or more hydrogen than the target stoichiometry, which is what
 * produces off ratio substances such as CHO2 or CH4O.
 */

import { Rng } from '../core/rng.js';
import { computeSpawnPool } from '../core/spawn-pool.js';

/**
 * Weight applied to the base rate when deciding how often an optional intermediate replaces
 * a normal draw. A weight of 1 gives roughly a 1 in 41 chance, a weight of 3 roughly 1 in 14.
 */
const BONUS_SCALE = 40;

/** Pool reasons that belong to the main cycle rather than the occasional replacements. */
const CYCLE_REASONS = Object.freeze(['单原子比例', '自定义生成池']);

/**
 * Create a spawner for a configuration.
 *
 * @param {object} input Spawner input.
 * @param {object} input.config Configuration object.
 * @param {object} input.library Library object.
 * @param {Rng|number|string} [input.rng] Generator or seed.
 * @returns {object} Spawner with a next() method.
 */
export function createSpawner(input) {
  const { config, library } = input;
  const rng = input.rng instanceof Rng ? input.rng : new Rng(input.rng ?? 1);
  const pool = computeSpawnPool(config, library);
  const cycleEntries = pool.entries.filter((entry) => CYCLE_REASONS.includes(entry.reason));
  const bonusEntries = pool.entries.filter((entry) => !CYCLE_REASONS.includes(entry.reason));
  const mode = config.spawn?.poolMode ?? 'bag';
  const cycleLength = Math.max(2, config.spawn?.bagCycleLength ?? 4);
  const variation = config.spawn?.variation ?? 0;
  const customSequence = (config.spawn?.bagSequence ?? [])
    .filter((formula) => library.index.has(formula));

  let cycle = [];

  /**
   * Draw the next substance formula.
   *
   * @param {object} [flags] Optional board flags used by conditional spawn rules.
   * @param {boolean} [flags.sparse] True when the board is mostly empty.
   * @param {boolean} [flags.stalled] True when no legal reaction is available.
   * @returns {string} Substance formula, or an empty string when the pool is empty.
   */
  const next = (flags = {}) => {
    if (mode === 'custom' && customSequence.length > 0) {
      if (cycle.length === 0) cycle = rng.shuffle(customSequence.slice());
      return cycle.pop() ?? '';
    }
    if (mode === 'uniform') {
      const entries = eligible(pool.entries, flags);
      if (entries.length === 0) return '';
      return entries[rng.nextInt(0, entries.length - 1)].formula;
    }
    if (mode === 'weighted') {
      const entries = eligible(pool.entries, flags);
      const index = rng.pickWeightedIndex(entries.map((entry) => entry.weight));
      return index >= 0 ? entries[index].formula : '';
    }
    return drawFromBag(flags);
  };

  /**
   * Draw from the strict bag: mostly the atom cycle, occasionally an optional entry.
   *
   * @param {object} flags Board flags.
   * @returns {string} Substance formula.
   */
  const drawFromBag = (flags) => {
    const bonus = eligible(bonusEntries, flags);
    if (bonus.length > 0) {
      const bonusWeight = bonus.reduce((sum, entry) => sum + entry.weight, 0);
      const chance = bonusWeight / (bonusWeight + BONUS_SCALE);
      if (rng.nextFloat() < chance) {
        const index = rng.pickWeightedIndex(bonus.map((entry) => entry.weight));
        if (index >= 0) return bonus[index].formula;
      }
    }
    const entries = eligible(cycleEntries, flags);
    if (entries.length === 0) {
      if (pool.entries.length === 0) return '';
      const index = rng.pickWeightedIndex(pool.entries.map((entry) => entry.weight));
      return index >= 0 ? pool.entries[index].formula : '';
    }
    if (cycle.length === 0) cycle = buildCycle(entries, rng, cycleLength, variation);
    return cycle.pop() ?? entries[0].formula;
  };

  return {
    pool,
    mode,
    cycleLength,
    /**
     * @param {object} [flags] Board flags.
     * @returns {string} Next substance formula.
     */
    next,
    /**
     * Describe the pool for the debug panel.
     *
     * @returns {object} Pool description without behaviour.
     */
    describe() {
      return {
        mode,
        cycleLength,
        variation,
        cycleEntries: cycleEntries.map((entry) => ({ formula: entry.formula, weight: entry.weight })),
        bonusEntries: bonusEntries.map((entry) => ({ formula: entry.formula, weight: entry.weight })),
        customSequence,
        remainingInCycle: cycle.length,
      };
    },
    /**
     * Read the internal cycle, used by tests.
     *
     * @returns {string[]} Remaining cycle items, tail first.
     */
    peekCycle() {
      return cycle.slice();
    },
    /**
     * Capture the mutable state of the spawner for undo.
     *
     * @returns {{ cycle: string[], mode: string, cycleLength: number }} Spawner state.
     */
    snapshotState() {
      return { cycle: cycle.slice(), mode, cycleLength };
    },
    /**
     * Restore a spawner state captured by snapshotState.
     *
     * @param {object} state Spawner state.
     * @returns {void}
     */
    restoreState(state) {
      cycle = Array.isArray(state?.cycle) ? state.cycle.slice() : [];
    },
  };
}

/**
 * Filter pool entries by conditional spawn rules.
 *
 * @param {Array<object>} entries Pool entries.
 * @param {object} flags Board flags.
 * @returns {Array<object>} Entries allowed right now.
 */
function eligible(entries, flags) {
  if (!flags || (flags.sparse === undefined && flags.stalled === undefined)) return entries;
  return entries.filter((entry) => {
    if (entry.reason !== 'UGC 特殊生成规则') return true;
    const condition = entry.condition ?? 'always';
    if (condition === 'whenBoardSparse') return Boolean(flags.sparse);
    if (condition === 'whenStalled') return Boolean(flags.stalled);
    return true;
  });
}

/**
 * Build one shuffled bag cycle from weighted entries.
 *
 * Slot counts come from the weights with largest remainder rounding, then the cycle is
 * shuffled. Fluctuation jitters the weights before rounding, so consecutive cycles differ
 * slightly while the long run still follows the configured ratio.
 *
 * @param {Array<{formula: string, weight: number}>} entries Cycle entries.
 * @param {Rng} rng Generator.
 * @param {number} length Cycle length.
 * @param {number} variation Fluctuation level, 0 to 3.
 * @returns {string[]} Shuffled cycle, drawn with pop().
 */
export function buildCycle(entries, rng, length, variation) {
  const jittered = entries.map((entry) => {
    const spread = variation * 0.25;
    const factor = spread === 0 ? 1 : 1 - spread + rng.nextFloat() * spread * 2;
    return Math.max(0, entry.weight * factor);
  });
  const total = jittered.reduce((sum, value) => sum + value, 0);
  if (total <= 0 || entries.length === 0) return [];
  const target = Math.max(length, entries.filter((entry) => entry.weight > 0).length);
  const quota = jittered.map((value) => (value / total) * target);
  const slots = quota.map((value) => Math.floor(value));
  let assigned = slots.reduce((sum, value) => sum + value, 0);
  const order = quota
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index);
  let cursor = 0;
  while (assigned < target && order.length > 0) {
    slots[order[cursor % order.length].index] += 1;
    assigned += 1;
    cursor += 1;
  }
  const cycle = [];
  entries.forEach((entry, index) => {
    for (let copy = 0; copy < slots[index]; copy += 1) cycle.push(entry.formula);
  });
  return rng.shuffle(cycle);
}
