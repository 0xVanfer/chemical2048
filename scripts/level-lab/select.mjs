/**
 * Selection run of the level laboratory.
 *
 * The screening run answers "how much supply does this level need". This run turns those answers into
 * a catalogue: it takes every candidate that can be beaten, gives it a supply, plays it again with
 * more seeds than the screening used, and scores how hard it is.
 *
 * The score is a composite of four measurements, so that it says something a reader can check rather
 * than something a formula decided:
 *
 * - tightness, how little slack the level affords, from the supply multiple it needs;
 * - depth, how many atoms have to end up in one tile, from the sugar it asks for;
 * - loss, how much of the supply a competent player has to throw away to get there;
 * - duration, how long the round runs, from the steps it takes against the ceiling the laboratory
 *   allows.
 *
 * The catalogue is then picked from the scored candidates by walking the score range and taking the
 * candidate nearest to each slice, preferring one whose level policy is still thinly represented.
 * Candidates that would play the same round are folded into one first, so that the same goal, tier,
 * policy and supply never occupies two places in the catalogue.
 *
 * Two levels that already exist keep their key, so a record a player has already set stays attached to
 * a level: the introduction keeps the level it has always been, and the last level of the catalogue
 * takes the challenge key, because it is the hardest one the laboratory could certify.
 *
 * Usage: node scripts/level-lab/select.mjs [screening.json] [out.json]
 */

import { readFileSync, writeFileSync } from 'node:fs';

import { formatScale, playSpec } from './harness.mjs';
import { stepLimit } from './player.mjs';

/** Seeds the shortlist is verified with, more than the screening used. */
const VERIFY_SEEDS = Object.freeze(['v1', 'v2', 'v3', 'v4', 'v5']);

/** Share of the verification seeds that has to clear for a level to be kept. */
const KEEP_RATE = 4 / 5;

/** Supply multiples that may be tried when a keeper cannot be certified at the supply it ships with. */
const KEEPER_BUMPS = Object.freeze([1.5, 2]);

/** Largest median step count a level may need and still be offered as a level. */
const STEP_CEILING = 360;

/** How many levels the catalogue holds. */
const CATALOGUE_SIZE = 20;

/** Most levels one policy other than the plain one may contribute. */
const POLICY_LIMIT = 3;

/** Levels that already exist and keep their key, at the supply the game ships them with. */
const KEEPERS = Object.freeze([
  { key: 'finiteIntro', targetX: 6, otherStatus: 'unstable5', policy: 'all', supplyScale: 6 },
  { key: 'finiteStandard', targetX: 12, otherStatus: 'unstable3', policy: 'all', supplyScale: 8 },
]);

/** Key of the hardest level of the catalogue, which is the challenge the game already had. */
const CHALLENGE_KEY = 'finiteChallenge';

/** Weight of each term of the difficulty score, in points out of a hundred. */
const SCORE_WEIGHTS = Object.freeze({ tightness: 35, depth: 25, loss: 25, duration: 15 });

/** Chinese numerals used in candidate labels. */
const NUMERALS = Object.freeze(['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']);

/** Countdown tiers named in a level name. */
const TIER_WORDS = Object.freeze({
  unstable1: '一步', unstable3: '三步', unstable5: '五步', disabled: '禁用', experimental: '实验',
});

/** Policies named in a level name. */
const POLICY_WORDS = Object.freeze({
  all: '全合', spillOverUnproducible: '不产渣', spillOverInert: '惰渣', knownMoleculeInert: '惰分子',
});

/**
 * Policies as the game describes them.
 *
 * The sentences are the ones the shipped presets carry, so a report and the game describe the
 * same policy the same way. The reports call a candidate by its parameters rather than by a level
 * name: the shipped names are written for players and say nothing about parameters, so a report
 * cannot reproduce them and must not pretend to.
 */
const POLICY_SUMMARY = Object.freeze({
  all: '任何组合都能合，凑不成分子的方块到点会自己消失',
  spillOverUnproducible: '凑不成分子的组合根本合不出来，棋盘上只有真实存在的分子',
  spillOverInert: '凑不成分子的方块会出现，但不能再用它去合，只能等到点消失',
  knownMoleculeInert: '水、二氧化碳这类已知小分子不能参与合成',
});

/** Keys a level description may hold. */
const SPEC_KEYS = Object.freeze(['targetX', 'supplyScale', 'otherStatus', 'policy', 'newTileImmune', 'tileCount']);

/**
 * Write a number the way a level name spells it out.
 *
 * @param {number} value Number from 2 to 26.
 * @returns {string} Text of the numeral.
 */
function numeral(value) {
  if (value < 10) return NUMERALS[value];
  if (value === 10) return '十';
  if (value < 20) return `十${NUMERALS[value - 10]}`;
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return `${NUMERALS[tens]}十${ones === 0 ? '' : NUMERALS[ones]}`;
}

/**
 * Label a candidate after its own parameters.
 *
 * A report cannot carry the name a level ships under: those names are written for players and say what
 * a level asks for rather than which parameters it is built from, so a report would have to invent one.
 * It therefore labels a candidate by the four parameters it actually holds, prefixed so it is never
 * mistaken for a shipped level.
 *
 * @param {object} spec Level parameters.
 * @returns {string} Candidate label.
 */
function levelName(spec) {
  const tier = TIER_WORDS[spec.otherStatus] ?? spec.otherStatus;
  const policy = POLICY_WORDS[spec.policy] ?? spec.policy;
  return `候选 · ${numeral(spec.targetX)}碳糖 · ${tier} · ${policy}`;
}

/**
 * Describe a level in one line, for the menu.
 *
 * @param {object} level Chosen level.
 * @returns {string} Summary text.
 */
function summaryOf(level) {
  // Only what makes this level different. Its name already says the goal, the countdown tier and the
  // policy, and the card prints the supply, the goal and the tier beside the summary, so repeating any
  // of them here would be the same fact three times over.
  return POLICY_SUMMARY[level.spec.policy] ?? level.spec.policy;
}

/**
 * Reduce a pool entry to the parameters a level is built from.
 *
 * @param {object} entry Pool entry, which may carry bookkeeping fields beside the parameters.
 * @returns {object} Level parameters.
 */
function levelSpecOf(entry) {
  const spec = {};
  for (const key of SPEC_KEYS) {
    if (entry[key] !== undefined) spec[key] = entry[key];
  }
  return spec;
}

/**
 * Score a verified level.
 *
 * @param {object} level Verified level.
 * @returns {object} Score terms and the composite.
 */
function difficultyOf(level) {
  const tightness = Math.max(0, Math.min(1, 1 - 1 / level.scale));
  const depth = level.targetX / 24;
  const loss = Math.max(0, Math.min(1, level.medianWaste));
  const duration = Math.max(0, Math.min(1, level.medianSteps / stepLimit(level.targetX)));
  return {
    tightness, depth, loss, duration,
    score: SCORE_WEIGHTS.tightness * tightness
      + SCORE_WEIGHTS.depth * depth
      + SCORE_WEIGHTS.loss * loss
      + SCORE_WEIGHTS.duration * duration,
  };
}

/**
 * Verify a candidate level by playing it again with more seeds.
 *
 * @param {object} candidate Pool entry: level parameters plus its bookkeeping.
 * @param {object} [extra] Extra fields carried into the result.
 * @returns {object} Verified level, or the candidate marked as failed.
 */
function verify(candidate, extra = {}) {
  const spec = levelSpecOf(candidate);
  const played = playSpec(spec, { seeds: VERIFY_SEEDS });
  const level = {
    ...extra,
    spec,
    name: levelName(spec),
    targetX: played.targetX,
    targetKey: played.targetKey,
    stocks: played.stocks,
    need: played.need,
    scale: played.scale,
    pairs: played.pairs,
    reactive: played.reactive,
    substances: played.substances,
    cleared: played.cleared,
    clearRate: played.clearRate,
    medianSteps: played.medianSteps,
    medianWaste: played.medianWaste,
    outcomes: played.outcomes,
    records: played.records.map((record) => ({
      seed: record.seed,
      outcome: record.outcome,
      steps: record.steps,
      wasteRatio: Math.round(record.wasteRatio * 1000) / 1000,
      maxFamilyX: record.maxFamilyX,
      clearedKey: record.clearedKey,
    })),
  };
  level.kept = level.clearRate >= KEEP_RATE && level.medianSteps <= STEP_CEILING;
  level.difficulty = difficultyOf(level);
  return level;
}

/**
 * Verify a keeper, giving it more supply when the laboratory cannot certify it as it ships.
 *
 * A level a player has already played keeps its own parameters, but a level that cannot be beaten at
 * them is worse than a level that changed: the supply is raised by one step at a time and the keeper is
 * only dropped when it still cannot be certified. The change is reported, because it means the level a
 * player knew has been made easier.
 *
 * @param {object} keeper Keeper parameters.
 * @returns {object} Verified level.
 */
function verifyKeeper(keeper) {
  let attempt = verify(keeper, { key: keeper.key, source: 'keeper' });
  for (const bump of KEEPER_BUMPS) {
    if (attempt.kept) return attempt;
    attempt = verify({ ...keeper, supplyScale: keeper.supplyScale * bump }, {
      key: keeper.key,
      source: 'keeper',
      bumped: bump,
    });
  }
  return attempt;
}

/**
 * Build the candidate list from the screening report.
 *
 * Only candidates the screening could beat are kept, and each is given the supply the screening found
 * comfortable: the smallest multiple at which the level clears every seed twice in a row, or its edge
 * when it never manages that. A level shipped at its edge is a level a player loses to bad luck, and
 * the point of the catalogue is to ship levels rather than coin tosses.
 *
 * @param {object} screening Screening report.
 * @returns {Array<object>} Candidate level parameters.
 */
function candidatesFrom(screening) {
  const pool = [];
  for (const candidate of screening.candidates) {
    if (candidate.rejected || candidate.safe === null) continue;
    pool.push({
      targetX: candidate.spec.targetX,
      otherStatus: candidate.spec.otherStatus,
      policy: candidate.spec.policy,
      supplyScale: candidate.comfort ?? candidate.safe,
      source: 'screened',
    });
  }
  return pool;
}

/**
 * Identity of the round a level plays, used to fold duplicates.
 *
 * Two candidates that differ only in the countdown tier are the same round when the level can never put
 * a composition without a structure on the board, which is exactly what an unproducible policy means.
 * Everywhere else the tier is part of what the level is.
 *
 * @param {object} level Level.
 * @returns {string} Identity text.
 */
function variantOf(level) {
  // The countdown tier is part of what a round is under every policy: a composition chemistry has but
  // cannot keep does come into being under the unproducible policy, which is what makes the clock the
  // level is played against, so two candidates that differ only in the tier are different rounds.
  const spec = level.spec;
  return `${spec.targetX}/${spec.otherStatus}/${spec.policy}/${level.scale}`;
}

/**
 * Pick the catalogue.
 *
 * Keepers come first, because their identity is what a player's records hang on. The score range of
 * everything else is divided into as many slices as there are places left, and each slice contributes
 * the candidate closest to its middle, skipping candidates that would repeat a round already in the
 * catalogue and policies that have already contributed their share.
 *
 * The share is only capped for policies other than the plain one: a level that narrows what the world
 * can make is a flavour of its own and twenty of them would be twenty versions of one idea, while the
 * plain policy is what most of a catalogue is made of.
 *
 * @param {Array<object>} levels Verified levels that were kept, keepers included.
 * @param {number} size Catalogue size.
 * @returns {Array<object>} Chosen levels, in difficulty order.
 */
function pick(levels, size) {
  const keepers = levels.filter((level) => level.source === 'keeper');
  const rest = levels.filter((level) => level.source !== 'keeper');
  const chosen = [...keepers];
  const taken = new Set(keepers.map(variantOf));
  const policyUse = new Map();
  const crowded = (policy) => policy !== 'all' && (policyUse.get(policy) ?? 0) >= POLICY_LIMIT;
  for (const keeper of keepers) policyUse.set(keeper.spec.policy, (policyUse.get(keeper.spec.policy) ?? 0) + 1);

  const sorted = [...rest].sort((left, right) => left.difficulty.score - right.difficulty.score);
  const lowest = sorted[0]?.difficulty.score ?? 0;
  const highest = sorted[sorted.length - 1]?.difficulty.score ?? 0;
  const places = Math.max(1, size - chosen.length);
  const slice = (highest - lowest) / places;

  for (let index = 0; index < places; index += 1) {
    const middle = lowest + slice * (index + 0.5);
    const usable = sorted.filter((level) => !chosen.includes(level)
      && !taken.has(variantOf(level))
      && !crowded(level.spec.policy));
    if (usable.length === 0) break;
    const window = usable.filter((level) => Math.abs(level.difficulty.score - middle) <= slice / 2);
    const pool = window.length > 0 ? window : usable;
    pool.sort((left, right) => {
      const leftUse = policyUse.get(left.spec.policy) ?? 0;
      const rightUse = policyUse.get(right.spec.policy) ?? 0;
      if (leftUse !== rightUse) return leftUse - rightUse;
      return Math.abs(left.difficulty.score - middle) - Math.abs(right.difficulty.score - middle);
    });
    const winner = pool[0];
    taken.add(variantOf(winner));
    policyUse.set(winner.spec.policy, (policyUse.get(winner.spec.policy) ?? 0) + 1);
    chosen.push(winner);
  }

  const ordered = chosen.sort((left, right) => left.difficulty.score - right.difficulty.score);
  // The hardest level of the catalogue takes the challenge key, so the record kept under that key is
  // about the level that is hardest to play now rather than about a level that no longer exists.
  const hardest = ordered[ordered.length - 1];
  if (hardest && hardest.source !== 'keeper') hardest.key = CHALLENGE_KEY;
  return ordered;
}

/**
 * Render one level as the record the configuration file expects.
 *
 * @param {object} level Chosen level.
 * @param {number} index Position in the catalogue, zero based.
 * @returns {string} Record text.
 */
function recordText(level, index) {
  const spec = level.spec;
  // The record writes the supply as a multiple, so the multiple has to reproduce the stocks the level
  // was verified with. It always does: the multiple is derived from them by a single division.
  const roundTrip = Math.max(1, Math.round(formatScale(spec.supplyScale) * spec.targetX));
  if (roundTrip !== level.stocks.C) {
    console.warn(`警告：${level.name} 的原料倍数 ${spec.supplyScale} 复现为 ${roundTrip}，与验证时的 ${level.stocks.C} 不一致`);
  }
  return [
    '  {',
    `    key: '${level.key ?? `finite${String(index + 1).padStart(2, '0')}`}',`,
    `    name: '${level.name}',`,
    `    summary: '${summaryOf(level)}',`,
    '    ...finiteLevel({',
    `      targetX: ${spec.targetX},`,
    `      supplyScale: ${formatScale(spec.supplyScale)},`,
    `      otherStatus: '${spec.otherStatus}',`,
    `      policy: '${spec.policy}',`,
    '    }),',
    '  },',
  ].join('\n');
}

/**
 * Render one level as a row of the data appendix.
 *
 * @param {object} level Level.
 * @param {string} [note] Extra note for the last column.
 * @returns {string} Markdown row.
 */
function rowOf(level, note = '') {
  const spec = level.spec;
  return `| ${level.name} | ${level.key ?? '—'} | ${level.targetKey} | ${spec.otherStatus}`
    + ` | ${POLICY_WORDS[spec.policy] ?? spec.policy} | ${formatScale(level.scale)} | ${level.stocks.C}`
    + ` | ${level.cleared}/${VERIFY_SEEDS.length} | ${level.medianSteps}`
    + ` | ${(level.medianWaste * 100).toFixed(0)}% | ${level.difficulty.score.toFixed(1)} | ${note} |`;
}

const HEADER = '| 名称 | 键 | 目标 | 不稳定态 | 可合成性 | 原料倍数 | 碳库存 | 通关 | 中位步数 | 中位浪费 | 难度分 | 备注 |';
const RULE = '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |';

const screeningPath = process.argv[2] ?? 'docs/level-lab/screening.json';
const outPath = process.argv[3] ?? 'docs/level-lab/selection.json';
const screening = JSON.parse(readFileSync(screeningPath, 'utf8'));

const keepers = KEEPERS.map((keeper) => verifyKeeper(keeper));
for (const keeper of keepers) {
  console.log(`${keeper.name}（保留 ${keeper.key}） 通关 ${keeper.cleared}/${VERIFY_SEEDS.length}`
    + ` · 中位步数 ${keeper.medianSteps} · ${keeper.scale} 倍`
    + `${keeper.kept ? '' : ' · 复验未达标，将不进目录'}`);
}

const candidates = candidatesFrom(screening);
console.log(`候选 ${candidates.length} 个，开始复验`);
const verified = candidates.map((candidate, index) => {
  const level = verify(candidate);
  console.log(`[${index + 1}/${candidates.length}] ${level.name}（${level.scale} 倍）`
    + ` 通关 ${level.cleared}/${VERIFY_SEEDS.length} · 中位步数 ${level.medianSteps}`
    + ` · 浪费 ${(level.medianWaste * 100).toFixed(0)}% · 难度 ${level.difficulty.score.toFixed(1)}`
    + `${level.kept ? '' : ' · 不保留'}`);
  return level;
});

const kept = verified.filter((level) => level.kept);
const certifiedKeepers = keepers.filter((level) => level.kept);
const chosen = pick([...certifiedKeepers, ...kept], CATALOGUE_SIZE);

// One key per level, and no key is used twice: a level keeps its own key when it has one, and the rest
// are numbered in catalogue order.
const used = new Set(chosen.map((level) => level.key).filter(Boolean));
chosen.forEach((level, index) => {
  if (level.key) return;
  let suffix = index + 1;
  let key = `finite${String(suffix).padStart(2, '0')}`;
  while (used.has(key)) {
    suffix += 1;
    key = `finite${String(suffix).padStart(2, '0')}`;
  }
  used.add(key);
  level.key = key;
});

const report = {
  generatedAt: new Date().toISOString(),
  seeds: VERIFY_SEEDS,
  scoreWeights: SCORE_WEIGHTS,
  stepCeiling: STEP_CEILING,
  keepRate: KEEP_RATE,
  pool: [...keepers, ...verified],
  chosen,
};
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);

const appendix = [
  '# 关卡实验室：复验数据',
  '',
  `生成于 ${report.generatedAt}；每关 ${VERIFY_SEEDS.length} 个种子，保留门槛为通关率 ≥ ${KEEP_RATE} 且中位步数 ≤ ${STEP_CEILING}。`,
  `难度分 = ${SCORE_WEIGHTS.tightness}×余料紧张度 + ${SCORE_WEIGHTS.depth}×合成深度 + ${SCORE_WEIGHTS.loss}×损耗压力 + ${SCORE_WEIGHTS.duration}×用时压力。`,
  '',
  `## 入选的 ${chosen.length} 关`,
  '',
  HEADER,
  RULE,
  ...chosen.map((level) => rowOf(level, level.source === 'keeper'
    ? `既有关卡${level.bumped ? `，原料提高到 ${level.scale} 倍` : ''}`
    : '')),
  '',
  '## 全部复验候选（保留）',
  '',
  HEADER,
  RULE,
  ...kept.map((level) => rowOf(level, '')),
  '',
  '## 复验未达标的候选',
  '',
  HEADER,
  RULE,
  ...verified.filter((level) => !level.kept).map((level) => rowOf(level, '复验未达标')),
  '',
];
writeFileSync('docs/level-lab/selection.md', `${appendix.join('\n')}\n`);

console.log('');
console.log(`入选 ${chosen.length} 关：`);
for (const level of chosen) {
  console.log(`  ${level.difficulty.score.toFixed(1).padStart(5)} · ${level.name.padEnd(20)}`
    + ` ${level.targetKey.padEnd(12)} ${String(formatScale(level.scale)).padStart(5)} 倍`
    + ` · 通关 ${level.cleared}/${VERIFY_SEEDS.length} · ${level.medianSteps} 步`
    + ` · 浪费 ${(level.medianWaste * 100).toFixed(0)}%`);
}
console.log('');
console.log('预设记录（复制进 config/defaults.js）：');
chosen.forEach((level, index) => console.log(recordText(level, index)));
console.log(`写入 ${outPath} 与 docs/level-lab/selection.md`);
