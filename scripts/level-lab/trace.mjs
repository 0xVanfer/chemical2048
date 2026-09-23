/**
 * Trace of one laboratory round.
 *
 * Prints what the player did step by step, which is how the weights are judged: a round that failed
 * has to be readable, otherwise the reason is guesswork. The first steps are printed in full and the
 * rest are summarised, because a level is usually decided early.
 *
 * The argument is either the key of a built in preset or a level description written as JSON, so a
 * candidate found by the screening run can be replayed exactly as it was measured.
 *
 * Usage: node scripts/level-lab/trace.mjs <presetKey|json> [seed] [steps]
 */

import { presetConfig } from '../../src/core/config/index.js';
import { playRound, DEFAULT_WEIGHTS } from './player.mjs';
import { specToConfig, specName } from './harness.mjs';

const argument = process.argv[2] ?? 'finiteIntro';
const seed = process.argv[3] ?? 'trace';
const show = Number(process.argv[4] ?? 40);
const isSpec = argument.trim().startsWith('{');
const spec = isSpec ? JSON.parse(argument) : null;
const label = isSpec ? specName(spec) : argument;
const config = isSpec ? specToConfig(spec) : presetConfig(argument);

const record = playRound({ config, seed, weights: DEFAULT_WEIGHTS, trace: true });
console.log(`${label} · 种子 ${seed} · ${record.outcome} · ${record.steps} 步 · 浪费 ${(record.wasteRatio * 100).toFixed(0)}%`
  + ` · 最高糖级 ${record.maxFamilyX} · 棋盘原子 ${record.boardAtoms} · 剩料 ${record.stockLeft}`);

record.trace.slice(0, show).forEach((entry) => {
  console.log(`#${String(entry.step).padStart(3)} ${entry.direction.padEnd(5)} ${entry.merges.join(' ').padEnd(28)} ${entry.board}`);
});
if (record.trace.length > show) {
  console.log(`… 其余 ${record.trace.length - show} 步：`);
  record.trace.slice(-6).forEach((entry) => {
    console.log(`#${String(entry.step).padStart(3)} ${entry.direction.padEnd(5)} ${entry.merges.join(' ').padEnd(28)} ${entry.board}`);
  });
}
