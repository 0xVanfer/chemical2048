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
 * A finite level adds one field of its own, `policy`: what the level can and cannot make. It is a
 * level policy rather than a parameter of the hash, because the configuration stores the answer per
 * substance and the policy only says how the level arrived at it.
 *
 * The effective state of every substance is filled in afterwards by assembling the library once, so a
 * preset configuration is complete and its hash describes the whole game.
 */

import { DEFAULT_ELEMENTS } from '../elements.js';
import { applyLevelPolicy } from '../reaction-policy.js';
import { buildAssets, exportSubstanceStates } from './assets.js';
import { finiteLevel } from './levels.js';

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

/**
 * Every built in configuration, in menu order.
 *
 * The endless presets differ in how large their library is and how long a composition without a real
 * structure survives. The finite levels are built from `finiteLevel`, one record each: the four
 * numbers that describe a level — goal, supply multiple, countdown tier and reaction policy — are
 * written on the record itself, so a level is added by adding a line.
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
    key: 'finite01',
    name: '有限·二碳·五步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 2,
      supplyScale: 1.5,
      otherStatus: 'unstable5',
      policy: 'all',
    }),
  },
  {
    key: 'finite02',
    name: '有限·三碳·五步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 3,
      supplyScale: 2,
      otherStatus: 'unstable5',
      policy: 'all',
    }),
  },
  {
    key: 'finite03',
    name: '有限·六碳·五步不产渣',
    summary: '没有真实结构的组成不能作为产物出现，合不成的组合不会发生，因此这一关不会浪费掉任何原子',
    ...finiteLevel({
      targetX: 6,
      supplyScale: 4,
      otherStatus: 'unstable5',
      policy: 'spillOverUnproducible',
    }),
  },
  {
    key: 'finite04',
    name: '有限·四碳·五步不产渣',
    summary: '没有真实结构的组成不能作为产物出现，合不成的组合不会发生，因此这一关不会浪费掉任何原子',
    ...finiteLevel({
      targetX: 4,
      supplyScale: 5,
      otherStatus: 'unstable5',
      policy: 'spillOverUnproducible',
    }),
  },
  {
    key: 'finite05',
    name: '有限·三碳·五步不产渣',
    summary: '没有真实结构的组成不能作为产物出现，合不成的组合不会发生，因此这一关不会浪费掉任何原子',
    ...finiteLevel({
      targetX: 3,
      supplyScale: 8,
      otherStatus: 'unstable5',
      policy: 'spillOverUnproducible',
    }),
  },
  {
    key: 'finite06',
    name: '有限·四碳·五步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 4,
      supplyScale: 6.5,
      otherStatus: 'unstable5',
      policy: 'all',
    }),
  },
  {
    key: 'finiteIntro',
    name: '有限·六碳·五步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 6,
      supplyScale: 6,
      otherStatus: 'unstable5',
      policy: 'all',
    }),
  },
  {
    key: 'finite08',
    name: '有限·四碳·三步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 4,
      supplyScale: 4,
      otherStatus: 'unstable3',
      policy: 'all',
    }),
  },
  {
    key: 'finite09',
    name: '有限·五碳·五步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 5,
      supplyScale: 6.6,
      otherStatus: 'unstable5',
      policy: 'all',
    }),
  },
  {
    key: 'finite10',
    name: '有限·三碳·三步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 3,
      supplyScale: 5,
      otherStatus: 'unstable3',
      policy: 'all',
    }),
  },
  {
    key: 'finite11',
    name: '有限·三碳·一步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 3,
      supplyScale: 10,
      otherStatus: 'unstable1',
      policy: 'all',
    }),
  },
  {
    key: 'finite12',
    name: '有限·二碳·一步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 2,
      supplyScale: 16,
      otherStatus: 'unstable1',
      policy: 'all',
    }),
  },
  {
    key: 'finite13',
    name: '有限·九碳·五步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 9,
      supplyScale: 5,
      otherStatus: 'unstable5',
      policy: 'all',
    }),
  },
  {
    key: 'finiteStandard',
    name: '有限·十二碳·三步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 12,
      supplyScale: 8,
      otherStatus: 'unstable3',
      policy: 'all',
    }),
  },
  {
    key: 'finite15',
    name: '有限·八碳·三步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 8,
      supplyScale: 6.5,
      otherStatus: 'unstable3',
      policy: 'all',
    }),
  },
  {
    key: 'finite16',
    name: '有限·十四碳·三步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 14,
      supplyScale: 5,
      otherStatus: 'unstable3',
      policy: 'all',
    }),
  },
  {
    key: 'finite17',
    name: '有限·二十一碳·五步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 21,
      supplyScale: 4,
      otherStatus: 'unstable5',
      policy: 'all',
    }),
  },
  {
    key: 'finite18',
    name: '有限·十五碳·三步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 15,
      supplyScale: 6.53,
      otherStatus: 'unstable3',
      policy: 'all',
    }),
  },
  {
    key: 'finite19',
    name: '有限·十八碳·三步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 18,
      supplyScale: 6.5,
      otherStatus: 'unstable3',
      policy: 'all',
    }),
  },
  {
    key: 'finiteChallenge',
    name: '有限·二十一碳·三步全合',
    summary: '全部物质都能参与合成，产物也能继续参与合成',
    ...finiteLevel({
      targetX: 21,
      supplyScale: 6.52,
      otherStatus: 'unstable3',
      policy: 'all',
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
  return configFromDefinition(definition);
}

/**
 * Create a configuration from a preset definition.
 *
 * The assembly is the same for a built in preset and for a level a caller defined itself — the
 * laboratory that searches for levels builds candidates this way, so a candidate is played through
 * exactly the configuration a preset would produce. The reaction policy is applied to the library
 * between assembling it and exporting it, because the flags it writes are what the hash stores.
 *
 * @param {{key: string, patch: object, policy?: string}} definition Preset definition.
 * @returns {object} Complete configuration including every substance state.
 */
export function configFromDefinition(definition) {
  const merged = mergeDeep(createBaseConfig(), definition.patch);
  const assets = buildAssets(merged);
  applyLevelPolicy(assets.library, definition.policy ?? 'all');
  merged.substances = exportSubstanceStates(assets.library);
  return merged;
}
