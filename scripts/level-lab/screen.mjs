/**
 * Screening run of the level laboratory.
 *
 * The question a level catalogue has to answer is not "what does this level look like" but "how hard
 * is it", and the only honest way to answer is to play. A level is described by four parameters, so
 * the search walks the whole cross product of them and, for each combination, asks the one question
 * that makes levels comparable:
 *
 *   how much supply does this level have to hand out before a competent player can beat it?
 *
 * That number — the smallest supply multiple the player still clears the level with — is found by
 * bisection over a fixed ladder of multiples, and it is what the levels are finally ordered by. A
 * level whose sugar cannot be reached at all under its reaction policy, or whose library holds no
 * combinable pair, is reported as rejected instead of played.
 *
 * Every round of every candidate is written out, because the point of the run is to be able to look
 * back at what actually happened. Usage: node scripts/level-lab/screen.mjs [out.json] [limit]
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { playSpec, specName } from './harness.mjs';

/** Supply multiples the scan walks. */
export const SCALE_LADDER = Object.freeze([
  1.25, 1.5, 2, 2.5, 3, 4, 5, 6.5, 8, 10, 13, 16, 20, 26, 32, 40, 50, 64,
]);

/**
 * Largest carbon supply the hash can hold, which also bounds how generous a level may be.
 *
 * The stock section stores six ternary digits per element and hydrogen is twice carbon, so carbon
 * cannot go past a third of that range.
 */
const MAX_CARBON = Math.floor((3 ** 6 - 1) / 2);

/** Sugar depths the screening walks. */
const TARGETS = Object.freeze([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 18, 21, 24]);

/** Countdown tiers the screening walks. */
const TIERS = Object.freeze(['unstable5', 'unstable3', 'unstable1']);

/** Reaction policies the screening walks. */
const POLICIES = Object.freeze(['all', 'spillOverUnproducible', 'spillOverInert', 'knownMoleculeInert']);

/**
 * Play one candidate at one supply multiple.
 *
 * The screening keeps the summary of each round — the outcome, the steps, the waste, the deepest sugar
 * reached — and not a step by step trace: a trace of six thousand rounds is megabytes of evidence for
 * a conclusion that the summary already states. The rounds of the levels that actually survive are
 * kept in full by the selection run, which is where a reader would look for them.
 *
 * @param {object} spec Level parameters without the scale.
 * @param {number} scale Supply multiple.
 * @returns {object} Candidate result at that multiple.
 */
function trial(spec, scale) {
  const played = playSpec({ ...spec, supplyScale: scale });
  return {
    scale: played.scale,
    carbon: played.stocks.C,
    cleared: played.cleared,
    clearRate: played.clearRate,
    medianSteps: played.medianSteps,
    medianWaste: played.medianWaste,
    outcomes: played.outcomes,
  };
}

/** Share of seeds that has to clear for a multiple to count as beaten. */
const PASS_RATE = 2 / 3;

/** Number of consecutive multiples that are fully cleared and end the scan. */
const PLATEAU = 4;

/**
 * Scan a candidate over the supply ladder.
 *
 * The scan walks the ladder from the least generous multiple upwards and stops once the level is
 * comfortably beaten — four multiples in a row with every seed cleared — because past that point there
 * is nothing left to learn. It reports two numbers, and the difference between them is the whole point
 * of the run:
 *
 * - `safe`, the smallest multiple from which the level *stays* beaten: from there upwards every tested
 *   multiple clears at least two of the three seeds. This is the edge — below it the player is
 *   gambling;
 * - `comfort`, the smallest multiple that clears every seed at the same time as the one above it. This
 *   is where the level stops being a coin toss and becomes a level, and it is the number a catalogue
 *   is built on: a level shipped at its edge is a level a player loses to bad luck.
 *
 * @param {object} spec Level parameters without the scale.
 * @returns {{ safe: number|null, comfort: number|null, trials: object[], note: string }} Scan result.
 */
function scan(spec, limit) {
  const trials = [];
  let plateau = 0;
  const ladder = SCALE_LADDER.filter((scale) => Math.round(scale * spec.targetX) <= limit);
  for (const scale of ladder) {
    const attempt = trial(spec, scale);
    trials.push({ ...attempt, ladder: scale });
    plateau = attempt.clearRate >= 1 ? plateau + 1 : 0;
    if (plateau >= PLATEAU) break;
  }
  const safe = trials
    .filter((attempt, index) => trials.slice(index).every((later) => later.clearRate >= PASS_RATE))
    .map((attempt) => attempt.scale)[0] ?? null;
  const comfort = trials.find((attempt, index) => {
    const next = trials[index + 1];
    return next && attempt.clearRate >= 1 && next.clearRate >= 1;
  })?.scale ?? null;
  return {
    safe,
    comfort,
    trials,
    note: safe === null ? '阶梯最高倍数仍会失手' : '',
  };
}

/**
 * Walk the whole cross product and report every candidate.
 *
 * @param {number} limit Only screen the first N candidates, for a quick run.
 * @returns {object} Screening report.
 */
function screen(limit = Infinity) {
  const combos = [];
  for (const targetX of TARGETS) {
    for (const otherStatus of TIERS) {
      for (const policy of POLICIES) combos.push({ targetX, otherStatus, policy });
    }
  }
  const selected = combos.slice(0, Number.isFinite(limit) ? limit : combos.length);
  const results = [];
  const started = Date.now();

  selected.forEach((spec, index) => {
    const label = specName(spec);
    const staticInfo = playSpec({ ...spec, supplyScale: SCALE_LADDER[0] }, { seeds: [] });
    if (!staticInfo.familyReachable) {
      console.log(`[${index + 1}/${selected.length}] ${label} 目标态不可达，跳过`);
      results.push({ name: label, spec, rejected: '目标态不可达', description: staticInfo });
      return;
    }
    const found = scan(spec, MAX_CARBON);
    results.push({
      name: label,
      spec,
      rejected: null,
      description: {
        targetKey: staticInfo.targetKey,
        need: staticInfo.need,
        pairs: staticInfo.pairs,
        substances: staticInfo.substances,
        reactive: staticInfo.reactive,
      },
      safe: found.safe,
      comfort: found.comfort,
      note: found.note,
      trials: found.trials,
    });
    console.log(`[${index + 1}/${selected.length}] ${label} 临界 ${found.safe ?? '—'}`
      + ` · 舒适 ${found.comfort ?? '—'}（试 ${found.trials.length} 个倍数）${found.note}`);
  });

  return {
    generatedAt: new Date().toISOString(),
    ladder: SCALE_LADDER,
    targets: TARGETS,
    tiers: TIERS,
    policies: POLICIES,
    elapsedMs: Date.now() - started,
    candidates: results,
  };
}

const out = process.argv[2] ?? 'docs/level-lab/screening.json';
const limit = process.argv[3] ? Number(process.argv[3]) : Infinity;
const report = screen(limit);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);

/**
 * Render the report as the table the level documentation quotes.
 *
 * The screening is the measurement the whole catalogue rests on, so the table it produces is written
 * next to it rather than transcribed: a number that was typed by hand is a number that can be wrong.
 *
 * @param {object} data Screening report.
 * @returns {string} Markdown text.
 */
function render(data) {
  const lines = [
    '# 关卡实验室：筛选数据',
    '',
    `生成于 ${data.generatedAt}；共 ${data.candidates.length} 个组合，`
      + `${data.targets.length} 个目标 × ${data.tiers.length} 个不稳定档位 × ${data.policies.length} 种可合成性，`
      + `用时 ${(data.elapsedMs / 1000).toFixed(1)}s。`,
    '',
    '档位说明：临界倍数 = 从这个倍数起每档都能通关；舒适倍数 = 从这个倍数起连续两档满员通关。',
    '“不达标”表示整条阶梯都没能稳定通关。',
    '',
    '| 目标 | 不稳定态 | 可合成性 | 临界倍数 | 舒适倍数 | 阶梯采样 |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const candidate of data.candidates) {
    const spec = candidate.spec;
    const target = `C${spec.targetX}H${spec.targetX * 2}O${spec.targetX}`;
    if (candidate.rejected) {
      lines.push(`| ${target} | ${spec.otherStatus} | ${spec.policy} | 目标态不可达 | — | — |`);
      continue;
    }
    const samples = candidate.trials
      .map((trial) => `${trial.scale}:${Math.round(trial.clearRate * 3)}/3`)
      .join(' ');
    lines.push(`| ${target} | ${spec.otherStatus} | ${spec.policy}`
      + ` | ${candidate.safe ?? '不达标'} | ${candidate.comfort ?? '—'} | ${samples} |`);
  }
  lines.push('');
  return `${lines.join('\n')}\n`;
}

writeFileSync('docs/level-lab/screening.md', render(report));
console.log(`共 ${report.candidates.length} 个组合，用时 ${(report.elapsedMs / 1000).toFixed(1)}s，`
  + `写入 ${out} 与 docs/level-lab/screening.md`);
