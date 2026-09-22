/**
 * Default configurations.
 *
 * A preset is one record: a key, what the menu calls it, and the parameters it is built from. The
 * parameters are the same vocabulary as everywhere else — how the board is drawn, atom limits, status
 * policy, generation behaviour and display preferences — so a preset never lists substances or
 * combinations; the library is enumerated from the parameters. The board shape is not among them,
 * because every configuration plays on the same four by four grid.
 *
 * Keeping the parameters and the description of a preset in the same record is what makes a new preset
 * a single entry. There used to be two tables keyed by the same strings, one with the parameters and
 * one with the names, so a level could be added to one of them and stay invisible in the other.
 *
 * The effective state of every substance is filled in afterwards by assembling the library once, so a
 * preset configuration is complete and its hash describes the whole game.
 */

import { DEFAULT_ELEMENTS } from '../elements.js';
import { buildAssets, exportSubstanceStates } from './assets.js';

/**
 * Create a configuration with every documented default value.
 *
 * @returns {object} Base configuration.
 */
export function createBaseConfig() {
  return {
    version: 4,
    board: { cellScale: 'medium' },
    initial: { tileCount: 2 },
    library: {
      elements: [...DEFAULT_ELEMENTS],
      limits: { C: 4, H: 8, O: 4 },
      minAtoms: 1,
      maxAtoms: 6,
      familyMaxX: 6,
      order: 'complexity',
    },
    statusPolicy: {
      singleAtomStatus: 'stable',
      targetFamilyStatus: 'stable',
      knownStructureStatus: 'stable',
      otherStatus: 'unstable3',
    },
    spawn: {
      timing: 'afterMove',
      poolMode: 'bag',
      bagCycleLength: 4,
      ratio: { C: 1, H: 2, O: 1 },
      variation: 1,
      allowUnstable: false,
      allowNonMonatomic: false,
      ch2Rate: 'none',
      c2c3Rate: 'none',
      customPool: [],
      bagSequence: [],
    },
    countdown: {
      decayPerStep: 1,
      newTileImmune: true,
      marking: 'inherit',
    },
    system: {
      undoLimit: 5,
      saveMode: 'local',
      importConflict: 'ask',
      conservationStrength: 'strict',
      reachabilityAnalysis: true,
      hints: true,
      debugPanel: false,
      exportFormat: 'full',
      archiveMode: 'ugc',
    },
    display: {
      animationSpeed: 'normal',
      colorMode: 'hybrid',
      highlightTarget: true,
      targetGlow: true,
    },
    ugc: {
      enabled: true,
      allowSpecialSpawn: false,
      allowExperimentalStatus: false,
      allowExtendedElements: false,
      substances: [],
      spawnRules: [],
    },
    world: {
      mode: 'endless',
      stocks: { C: 0, H: 0, O: 0 },
      targetX: 6,
    },
    substances: {},
  };
}

/**
 * Deep merge a patch into a base object.
 *
 * Arrays are replaced, not concatenated, so an override always describes the final value.
 *
 * @template T
 * @param {T} base Base object.
 * @param {object} patch Patch object.
 * @returns {T} New merged object.
 */
export function mergeDeep(base, patch) {
  const output = Array.isArray(base) ? [...base] : { ...base };
  for (const [key, value] of Object.entries(patch ?? {})) {
    const current = output[key];
    if (
      value !== null
      && typeof value === 'object'
      && !Array.isArray(value)
      && current !== null
      && typeof current === 'object'
      && !Array.isArray(current)
    ) {
      output[key] = mergeDeep(current, value);
    } else {
      output[key] = value;
    }
  }
  return output;
}

/** Library parameters shared by the finite levels, whose element limits only bound the spill-over. */
const FINITE_LIBRARY = Object.freeze({ limits: { C: 3, H: 6, O: 3 }, maxAtoms: 12, familyMaxX: 6 });

/**
 * Build the parameters of a finite level.
 *
 * A finite level is a stock plus a goal. The supply is the whole level and the goal is a sugar, so the
 * only remaining question is how long a composition without a real structure survives: every tile that
 * runs out of steps leaves the board and takes its atoms with it, which is what the level is played
 * against. That is why the countdown tier is a parameter here and why it is what separates one level
 * from another — a deeper goal only takes more steps, because two family members combine at any depth.
 *
 * Levels are therefore cheap to add: a key, a name, a summary, a stock, a goal and a countdown tier.
 *
 * @param {object} input Level input.
 * @param {Record<string, number>} input.stocks Atoms of each element the level hands out.
 * @param {number} input.targetX Depth of the sugar the level asks for.
 * @param {string} [input.otherStatus] Status of a composition without a real structure.
 * @param {boolean} [input.newTileImmune] Whether a tile born this step skips its own countdown.
 * @param {number} [input.tileCount] Tiles the level starts with.
 * @returns {object} Parameter patch.
 */
function finiteLevel(input) {
  return {
    initial: { tileCount: input.tileCount ?? 2 },
    library: { limits: { ...FINITE_LIBRARY.limits }, maxAtoms: FINITE_LIBRARY.maxAtoms, familyMaxX: FINITE_LIBRARY.familyMaxX },
    statusPolicy: { otherStatus: input.otherStatus ?? 'unstable3' },
    countdown: {
      decayPerStep: 1,
      newTileImmune: input.newTileImmune !== false,
      marking: 'inherit',
    },
    world: { mode: 'finite', stocks: { ...input.stocks }, targetX: input.targetX },
    system: { undoLimit: 0, saveMode: 'local' },
    display: { animationSpeed: 'normal' },
  };
}

/**
 * Every built in configuration, in menu order.
 *
 * The endless presets differ in how large their library is and how long a composition without a real
 * structure survives. The finite levels are the ones whose difficulty is the countdown itself: the same
 * mechanic played against a supply, ordered from the most forgiving countdown to the shortest.
 */
export const PRESETS = Object.freeze([
  {
    key: 'tutorial',
    name: '入门',
    summary: '小物质库，偏离目标配比的物质 5 步过期',
    patch: {
      board: { cellScale: 'large' },
      initial: { tileCount: 2 },
      library: { limits: { C: 2, H: 4, O: 2 }, maxAtoms: 8, familyMaxX: 2 },
      statusPolicy: {
        singleAtomStatus: 'stable',
        targetFamilyStatus: 'stable',
        knownStructureStatus: 'stable',
        otherStatus: 'unstable5',
      },
      spawn: { variation: 0, ch2Rate: 'none', c2c3Rate: 'none' },
      countdown: { decayPerStep: 1 },
      system: { undoLimit: 8, hints: true, debugPanel: true },
      display: { animationSpeed: 'slow' },
    },
  },
  {
    key: 'standard',
    name: '标准',
    summary: 'C3H6O3 物质库，偏离目标配比的物质 3 步过期',
    patch: {
      library: { limits: { C: 3, H: 6, O: 3 }, maxAtoms: 12, familyMaxX: 6 },
      statusPolicy: { otherStatus: 'unstable3' },
      spawn: { variation: 1 },
      countdown: { decayPerStep: 1, marking: 'inherit' },
      system: { undoLimit: 5 },
      display: { animationSpeed: 'normal' },
    },
  },
  {
    key: 'hard',
    name: '困难',
    summary: '更大的物质库，生成波动更大，偏离目标配比的物质 3 步过期',
    patch: {
      library: { limits: { C: 4, H: 8, O: 4 }, maxAtoms: 12, familyMaxX: 6 },
      statusPolicy: { otherStatus: 'unstable3' },
      spawn: { variation: 2, ch2Rate: 'rare' },
      countdown: { decayPerStep: 1, marking: 'inherit' },
      system: { undoLimit: 3 },
      display: { animationSpeed: 'normal' },
    },
  },
  {
    key: 'chaos',
    name: '混沌',
    summary: '允许不稳定态与非单原子生成，偏离目标配比的物质 1 步就过期',
    patch: {
      initial: { tileCount: 3 },
      library: { limits: { C: 4, H: 8, O: 4 }, maxAtoms: 12, familyMaxX: 6 },
      statusPolicy: { otherStatus: 'unstable1' },
      spawn: {
        variation: 3,
        ch2Rate: 'rare',
        c2c3Rate: 'rare',
        allowNonMonatomic: true,
        allowUnstable: true,
        bagCycleLength: 5,
      },
      countdown: { decayPerStep: 1, marking: 'inherit' },
      system: { undoLimit: 2 },
      display: { animationSpeed: 'fast' },
    },
  },
  {
    key: 'zen',
    name: '禅',
    summary: '偏离目标配比的物质 5 步后消失，节奏放慢',
    patch: {
      library: { limits: { C: 4, H: 8, O: 4 }, maxAtoms: 12, familyMaxX: 6 },
      statusPolicy: { otherStatus: 'unstable5' },
      spawn: { variation: 1 },
      countdown: { decayPerStep: 1 },
      system: { undoLimit: 8, hints: true },
      display: { animationSpeed: 'slow', colorMode: 'state' },
    },
  },
  {
    key: 'atom',
    name: '原子',
    summary: '极小物质库，目标态优先排序，偏离目标配比的物质 3 步过期',
    patch: {
      library: { limits: { C: 1, H: 2, O: 1 }, maxAtoms: 4, familyMaxX: 1, order: 'target-first' },
      statusPolicy: { otherStatus: 'unstable3' },
      spawn: { variation: 0, bagCycleLength: 4 },
      countdown: { decayPerStep: 1 },
      display: { colorMode: 'substance' },
    },
  },
  {
    key: 'sandbox',
    name: '沙盒',
    summary: '允许非单原子生成，偏离目标配比的物质 3 步过期',
    patch: {
      initial: { tileCount: 4 },
      library: { limits: { C: 6, H: 12, O: 6 }, maxAtoms: 10, familyMaxX: 6 },
      statusPolicy: { otherStatus: 'unstable3' },
      spawn: { variation: 2, allowNonMonatomic: true },
      countdown: { decayPerStep: 1 },
      system: { undoLimit: 8, debugPanel: true, hints: false, archiveMode: 'all' },
      display: { animationSpeed: 'fast', colorMode: 'substance' },
    },
  },
  {
    key: 'ugcLab',
    name: 'UGC 实验',
    summary: '打开 UGC 与实验状态，允许扩展元素与特殊生成',
    patch: {
      library: { limits: { C: 3, H: 6, O: 3 }, maxAtoms: 12, familyMaxX: 6 },
      statusPolicy: { otherStatus: 'unstable3' },
      spawn: { variation: 2, ch2Rate: 'rare', c2c3Rate: 'rare', allowNonMonatomic: true },
      countdown: { decayPerStep: 1, marking: 'inherit' },
      ugc: {
        enabled: true,
        allowSpecialSpawn: true,
        allowExperimentalStatus: true,
        allowExtendedElements: true,
      },
      system: { undoLimit: 5, debugPanel: true, conservationStrength: 'warn' },
      display: { animationSpeed: 'normal' },
    },
  },
  {
    key: 'finiteIntro',
    name: '有限·入门',
    summary: '固定原料，合成出目标糖即通关，偏离目标配比的物质 5 步过期',
    patch: finiteLevel({
      stocks: { C: 24, H: 48, O: 24 },
      targetX: 6,
      otherStatus: 'unstable5',
    }),
  },
  {
    key: 'finiteStandard',
    name: '有限·进阶',
    summary: '原料更多，目标更深，偏离目标配比的物质 3 步过期',
    patch: finiteLevel({
      stocks: { C: 96, H: 192, O: 96 },
      targetX: 12,
      otherStatus: 'unstable3',
    }),
  },
  {
    key: 'finiteChallenge',
    name: '有限·挑战',
    summary: '目标最深，偏离目标配比的物质 1 步就过期，且新块当步开始倒计时',
    patch: finiteLevel({
      stocks: { C: 96, H: 192, O: 96 },
      targetX: 18,
      otherStatus: 'unstable1',
      newTileImmune: false,
    }),
  },
]);

/** Preset keys in menu order. */
export const PRESET_KEYS = Object.freeze(PRESETS.map((preset) => preset.key));

/** Preset metadata without the parameters, for menus that only need a name and a summary. */
export const PRESET_INFO = Object.freeze(
  PRESETS.map(({ key, name, summary }) => ({ key, name, summary })),
);

/**
 * Look up the definition of a preset.
 *
 * @param {string} key Preset key.
 * @returns {{key: string, name: string, summary: string, patch: object}|null} Preset definition.
 */
export function presetDefinition(key) {
  return PRESETS.find((preset) => preset.key === key) ?? null;
}

/**
 * Create the configuration of a preset.
 *
 * @param {string} key Preset key.
 * @returns {object} Complete configuration including every substance state.
 */
export function createPresetConfig(key) {
  const definition = presetDefinition(key);
  if (!definition) throw new Error(`未知的默认配置：${key}`);
  const merged = mergeDeep(createBaseConfig(), definition.patch);
  const assets = buildAssets(merged);
  merged.substances = exportSubstanceStates(assets.library);
  return merged;
}
