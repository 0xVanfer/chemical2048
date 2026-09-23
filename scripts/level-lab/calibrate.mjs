/**
 * Calibration run of the level laboratory.
 *
 * The player is only useful as a measuring instrument if it is known how well it plays, and the three
 * levels that already exist are the only reference available: one is meant to be an introduction, one
 * is meant to be demanding, and the last is meant to be the hard one. This command plays them and
 * prints what the player achieved, which is what the weights are tuned against.
 *
 * Usage: node scripts/level-lab/calibrate.mjs [seedCount]
 */

import { presetConfig } from '../../src/core/config/index.js';
import { playRound } from './player.mjs';

/** Presets used as the reference, in the order the game itself offers them. */
const REFERENCE = Object.freeze([
  { key: 'finiteIntro', expect: '轻松通关' },
  { key: 'finiteStandard', expect: '通关' },
  { key: 'finiteChallenge', expect: '很难通关' },
]);

/**
 * Play one preset several times and report the results.
 *
 * @param {string} key Preset key.
 * @param {number} rounds Number of rounds.
 * @returns {void}
 */
function report(key, rounds) {
  const config = presetConfig(key);
  const results = [];
  for (let index = 0; index < rounds; index += 1) {
    const started = Date.now();
    const record = playRound({ config, seed: `${key}-${index}` });
    results.push({ ...record, ms: Date.now() - started });
  }
  const cleared = results.filter((record) => record.cleared).length;
  const steps = results.map((record) => record.steps);
  const waste = results.map((record) => `${(record.wasteRatio * 100).toFixed(0)}%`);
  const outcomes = results.map((record) => record.outcome);
  console.log(`${key}`);
  console.log(`  原料 ${JSON.stringify(config.world.stocks)} 目标 C${config.world.targetX}H${config.world.targetX * 2}O${config.world.targetX}`
    + `（需 ${results[0].needAtoms} 个原子，共 ${results[0].totalAtoms} 个）`);
  console.log(`  通关 ${cleared}/${rounds} · 步数 ${steps.join('/')} · 浪费 ${waste.join('/')}`);
  console.log(`  结果 ${outcomes.join('/')} · 最高糖级 ${results.map((record) => record.maxFamilyX).join('/')}`);
  console.log(`  用时 ${results.map((record) => record.ms).join('/')} ms`);
}

const rounds = Number(process.argv[2] ?? 3);
for (const entry of REFERENCE) {
  report(entry.key, rounds);
}
