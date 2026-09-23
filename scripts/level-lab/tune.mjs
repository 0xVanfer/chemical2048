/**
 * Weight tuning of the laboratory player.
 *
 * The player is the instrument the whole search is measured with, so it is worth a moment to make it
 * play well. A benchmark of levels spanning the regimes — every countdown tier and every reaction
 * policy, at shallow and deep goals — is played with a grid of weight sets and the best one is kept.
 * The grid is exhaustive rather than a descent, because one ply of lookahead makes the score surface
 * lumpy and a descent only ever finds a local step.
 *
 * The score is the number of rounds cleared, because a level is judged by whether it can be beaten;
 * wasted atoms break ties, because between two weight sets that both clear a level the one that
 * wastes less is the better player, and steps break ties after that.
 *
 * Usage: node scripts/level-lab/tune.mjs
 */

import { DEFAULT_WEIGHTS, playRound } from './player.mjs';
import { specToConfig, specName } from './harness.mjs';

/**
 * Levels used as the benchmark.
 *
 * Two of them are the levels that already exist, at the supply the game ships them with, and they
 * have to stay beaten: they are the reference for what a level of this game is supposed to feel
 * like. The others are deliberately tight, one for each countdown tier and each reaction policy, and
 * they say what "hard" costs. A weight set that clears the first two and fails everything else is a
 * cautious player; one that takes risks everywhere and loses the easy levels is a reckless one, and
 * neither is a good instrument.
 */
const BENCHMARK = Object.freeze([
  { targetX: 6, otherStatus: 'unstable5', policy: 'all', supplyScale: 4 },
  { targetX: 12, otherStatus: 'unstable3', policy: 'all', supplyScale: 8 },
  { targetX: 6, otherStatus: 'unstable3', policy: 'all', supplyScale: 2 },
  { targetX: 6, otherStatus: 'unstable1', policy: 'all', supplyScale: 5 },
  { targetX: 12, otherStatus: 'unstable3', policy: 'all', supplyScale: 6 },
  { targetX: 6, otherStatus: 'unstable5', policy: 'spillOverUnproducible', supplyScale: 2 },
  { targetX: 6, otherStatus: 'unstable3', policy: 'spillOverUnproducible', supplyScale: 2 },
  { targetX: 6, otherStatus: 'unstable5', policy: 'spillOverInert', supplyScale: 8 },
  { targetX: 12, otherStatus: 'unstable3', policy: 'spillOverInert', supplyScale: 12 },
  { targetX: 3, otherStatus: 'unstable5', policy: 'knownMoleculeInert', supplyScale: 8 },
  { targetX: 6, otherStatus: 'unstable5', policy: 'knownMoleculeInert', supplyScale: 12 },
]);

/** Seeds every benchmark level is played with. */
const SEEDS = Object.freeze(['s1', 's2', 's3']);

/**
 * Grids that are searched one after another.
 *
 * Each stage sweeps its own weights exhaustively while the rest stay where the previous stage left
 * them, which is a descent over blocks that is exhaustive inside a block. Two stages are enough:
 * the first decides how strongly the goal pulls against the supply, the second how the board's dead
 * weight is priced.
 */
const STAGES = Object.freeze([
  { progress: [80, 160, 320], carry: [15, 45, 90] },
  { material: [4, 12], slack: [30, 70, 140], ballast: [15, 40, 90] },
]);

/**
 * Build every weight set of one grid, given the current best.
 *
 * @param {object} grid Weight names mapped to the values to try.
 * @param {object} base Weight set the grid is applied to.
 * @returns {Array<object>} Weight sets.
 */
function candidateSets(grid, base) {
  const keys = Object.keys(grid);
  const sets = [];
  const walk = (position, current) => {
    if (position === keys.length) {
      sets.push({ ...base, ...current });
      return;
    }
    const key = keys[position];
    for (const value of grid[key]) walk(position + 1, { ...current, [key]: value });
  };
  walk(0, {});
  return sets;
}

/**
 * Play the whole benchmark with a weight set.
 *
 * @param {object} weights Weight set.
 * @returns {{ cleared: number, rounds: number, waste: number, steps: number, levels: object[] }}
 *   Benchmark result.
 */
function bench(weights) {
  let cleared = 0;
  let waste = 0;
  let steps = 0;
  let rounds = 0;
  const levels = [];
  for (const spec of BENCHMARK) {
    const config = specToConfig(spec);
    const records = SEEDS.map((seed) => playRound({ config, seed, weights }));
    const won = records.filter((record) => record.cleared).length;
    levels.push({
      name: specName(spec),
      cleared: won,
      waste: records.reduce((sum, record) => sum + record.wasteRatio, 0) / records.length,
      steps: records.reduce((sum, record) => sum + record.steps, 0) / records.length,
      outcomes: records.map((record) => record.outcome).join('/'),
    });
    rounds += records.length;
    cleared += won;
    for (const record of records) {
      waste += record.wasteRatio;
      steps += record.steps;
    }
  }
  return { cleared, rounds, waste, steps, levels, weights };
}

/**
 * Compare two benchmark results.
 *
 * @param {object} left Result.
 * @param {object} right Result.
 * @returns {number} Negative when the left result is better.
 */
function compare(left, right) {
  if (left.cleared !== right.cleared) return right.cleared - left.cleared;
  if (Math.abs(left.waste - right.waste) > 1e-9) return left.waste - right.waste;
  return left.steps - right.steps;
}

/**
 * Describe a benchmark result.
 *
 * @param {object} result Result.
 * @returns {string} Text.
 */
function describe(result) {
  return `通关 ${result.cleared}/${result.rounds} · 平均浪费 ${(result.waste / result.rounds * 100).toFixed(1)}% · 总步数 ${result.steps}`;
}

const rounds = BENCHMARK.length * SEEDS.length;
const started = Date.now();

// A weight set given on the command line is judged on its own and nothing is searched, which is what
// a comparison between two named sets needs.
if (process.argv[2] && process.argv[2].trim().startsWith('{')) {
  const given = { ...DEFAULT_WEIGHTS, ...JSON.parse(process.argv[2]) };
  const result = bench(given);
  console.log(`权重 ${JSON.stringify(given)}`);
  console.log(describe(result));
  for (const level of result.levels) {
    console.log(`  ${level.name.padEnd(16)} 通关 ${level.cleared}/${SEEDS.length} · 平均浪费 ${(level.waste * 100).toFixed(0)}%`
      + ` · 平均步数 ${level.steps.toFixed(0)} · ${level.outcomes}`);
  }
  process.exit(0);
}

let best = bench(DEFAULT_WEIGHTS);
console.log(`基准 ${BENCHMARK.length} 关 × ${SEEDS.length} 种子 = ${rounds} 局/组`);
console.log(`起点 ${describe(best)}`);

for (const [index, grid] of STAGES.entries()) {
  const sets = candidateSets(grid, best.weights);
  const results = sets.map((weights) => bench(weights));
  results.sort(compare);
  const winner = results[0];
  console.log(`第 ${index + 1} 阶段（扫 ${sets.length} 组）：`);
  for (const result of results.slice(0, 3)) {
    const swept = Object.keys(grid).map((key) => `${key} ${result.weights[key]}`).join(' ');
    console.log(`  ${describe(result)} · ${swept}`);
  }
  best = winner;
}

console.log(`冠军权重 ${JSON.stringify(best.weights)}`);
console.log('逐关明细：');
for (const level of best.levels) {
  console.log(`  ${level.name.padEnd(16)} 通关 ${level.cleared}/${SEEDS.length} · 平均浪费 ${(level.waste * 100).toFixed(0)}%`
    + ` · 平均步数 ${level.steps.toFixed(0)} · ${level.outcomes}`);
}
console.log(`用时 ${((Date.now() - started) / 1000).toFixed(1)}s`);
