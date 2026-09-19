/**
 * Default configurations.
 *
 * A preset is defined by parameters only: board shape, atom limits, status policy,
 * generation behaviour, merge rules, goals and display preferences. No substance list and
 * no reaction list is written down here, because both are enumerated from those parameters.
 *
 * The effective state of every substance is filled in afterwards by assembling the library
 * once, so a preset configuration is complete and its hash describes the whole game. The
 * preset table itself then only has to carry names and hashes.
 */

import { DEFAULT_ELEMENTS } from '../elements.js';
import { buildAssets, exportRuleStates, exportSubstanceStates } from './assets.js';

/** Preset keys of the built in configurations, in menu order. */
export const PRESET_KEYS = Object.freeze([
  'tutorial',
  'standard',
  'hard',
  'chaos',
  'zen',
  'atom',
  'sandbox',
  'ugcLab',
]);

/**
 * Create a configuration with every documented default value.
 *
 * @returns {object} Base configuration.
 */
export function createBaseConfig() {
  return {
    version: 1,
    board: { rows: 4, cols: 4, cellScale: 'medium' },
    initial: { tileCount: 2 },
    library: {
      elements: [...DEFAULT_ELEMENTS],
      limits: { C: 4, H: 8, O: 4 },
      minAtoms: 1,
      maxAtoms: 6,
      order: 'complexity',
    },
    statusPolicy: {
      whitelistScale: 'medium',
      stableAtomLimit: 6,
      offRatioAtomLimit: 4,
      offRatioStatus: 'conditional3',
      largeAtomStatus: 'stable',
      targetFamilyStatus: 'stable',
      singleAtomStatus: 'stable',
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
    reaction: {
      tableEnabled: true,
      mode: 'all',
      maxProductAtoms: 6,
      allowSelfReaction: true,
      chainOnlyDefault: false,
      experimentalDefault: false,
    },
    merge: {
      mode: 'chain',
      scanOrder: 'head',
      allowSkip: false,
      maxChainDepth: 8,
      chainOnlyRespectRuns: true,
    },
    countdown: {
      enabled: true,
      decayPerStep: 1,
      newTileImmune: true,
      expiredAction: 'lose',
      marking: 'inherit',
    },
    goal: {
      familyMode: 'familyX',
      targetX: 4,
      specificSubstance: '',
      requiredCount: 1,
      winEnabled: true,
      requireOnBoard: true,
    },
    lose: {
      countdownExpired: { enabled: true, rank: 0 },
      boardFull: { enabled: true, rank: 2 },
      noLegalMove: { enabled: true, rank: 3 },
      forfeit: { enabled: true, rank: 4 },
      targetUnreachable: { enabled: false, rank: 5 },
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
      countdownDisplay: 'numberColor',
      animationSpeed: 'normal',
      colorMode: 'hybrid',
      highlightTarget: true,
      showNote: false,
      targetGlow: true,
    },
    ugc: {
      enabled: true,
      allowSpecialSpawn: false,
      allowExperimentalStatus: false,
      allowExtendedElements: false,
      substances: [],
      reactions: [],
      spawnRules: [],
      goals: [],
    },
    substances: {},
    reactionRules: {},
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
 * Preset parameter patches, applied on top of the base configuration.
 *
 * Every patch only contains parameters. Substance states are derived afterwards.
 */
const PRESET_PATCHES = Object.freeze({
  tutorial: {
    board: { cellScale: 'large' },
    initial: { tileCount: 2 },
    library: { limits: { C: 2, H: 4, O: 2 }, maxAtoms: 8 },
    statusPolicy: {
      whitelistScale: 'large',
      offRatioStatus: 'stable',
      largeAtomStatus: 'stable',
      targetFamilyStatus: 'stable',
      singleAtomStatus: 'stable',
    },
    spawn: { variation: 0, ch2Rate: 'none', c2c3Rate: 'none' },
    reaction: { maxProductAtoms: 8, mode: 'targetPriority' },
    merge: { mode: 'chain', maxChainDepth: 4 },
    countdown: { enabled: false },
    goal: { familyMode: 'familyX', targetX: 2, winEnabled: true },
    lose: {
      countdownExpired: { enabled: false, rank: 0 },
      boardFull: { enabled: true, rank: 2 },
      noLegalMove: { enabled: true, rank: 3 },
      forfeit: { enabled: true, rank: 4 },
      targetUnreachable: { enabled: false, rank: 5 },
    },
    system: { undoLimit: 8, hints: true, debugPanel: true },
    display: { animationSpeed: 'slow', countdownDisplay: 'number' },
  },
  standard: {
    library: { limits: { C: 3, H: 6, O: 3 }, maxAtoms: 12 },
    statusPolicy: { whitelistScale: 'medium', offRatioStatus: 'conditional3' },
    spawn: { variation: 1 },
    reaction: { maxProductAtoms: 12, mode: 'all' },
    merge: { mode: 'chain', maxChainDepth: 8 },
    countdown: { enabled: true, decayPerStep: 1, marking: 'inherit' },
    goal: { familyMode: 'familyX', targetX: 3 },
    system: { undoLimit: 5 },
    display: { animationSpeed: 'normal', countdownDisplay: 'numberColor' },
  },
  hard: {
    library: { limits: { C: 4, H: 8, O: 4 }, maxAtoms: 12 },
    statusPolicy: {
      whitelistScale: 'medium',
      offRatioAtomLimit: 6,
      offRatioStatus: 'conditional1',
      largeAtomStatus: 'stable',
    },
    spawn: { variation: 2, ch2Rate: 'rare' },
    reaction: { maxProductAtoms: 12, mode: 'all' },
    merge: { mode: 'chain', maxChainDepth: 6 },
    countdown: { enabled: true, decayPerStep: 1, marking: 'inherit' },
    goal: { familyMode: 'familyX', targetX: 3 },
    system: { undoLimit: 3 },
    display: { animationSpeed: 'normal' },
  },
  chaos: {
    board: { rows: 5, cols: 5 },
    initial: { tileCount: 3 },
    library: { limits: { C: 4, H: 8, O: 4 }, maxAtoms: 12 },
    statusPolicy: {
      whitelistScale: 'medium',
      offRatioAtomLimit: 3,
      offRatioStatus: 'unstable3',
      largeAtomStatus: 'stable',
    },
    spawn: {
      variation: 3,
      ch2Rate: 'rare',
      c2c3Rate: 'rare',
      allowNonMonatomic: true,
      allowUnstable: true,
      bagCycleLength: 5,
    },
    reaction: { maxProductAtoms: 12, mode: 'all' },
    merge: { mode: 'chain', maxChainDepth: 6, allowSkip: true },
    countdown: { enabled: true, decayPerStep: 1, marking: 'inherit' },
    goal: { familyMode: 'familyX', targetX: 3 },
    lose: { countdownExpired: { enabled: true, rank: 0 }, boardFull: { enabled: true, rank: 1 } },
    system: { undoLimit: 2 },
    display: { animationSpeed: 'fast' },
  },
  zen: {
    board: { rows: 5, cols: 5 },
    library: { limits: { C: 4, H: 8, O: 4 }, maxAtoms: 12 },
    statusPolicy: {
      whitelistScale: 'large',
      offRatioStatus: 'stable',
      largeAtomStatus: 'stable',
      targetFamilyStatus: 'stable',
    },
    spawn: { variation: 1 },
    reaction: { maxProductAtoms: 12, mode: 'all' },
    merge: { mode: 'chain', maxChainDepth: 8 },
    countdown: { enabled: false, expiredAction: 'freeze' },
    goal: { familyMode: 'familyX', targetX: 3, winEnabled: true },
    lose: {
      countdownExpired: { enabled: false, rank: 0 },
      boardFull: { enabled: true, rank: 2 },
      noLegalMove: { enabled: true, rank: 3 },
      forfeit: { enabled: true, rank: 4 },
      targetUnreachable: { enabled: false, rank: 5 },
    },
    system: { undoLimit: 8, hints: true },
    display: { animationSpeed: 'slow', colorMode: 'state' },
  },
  atom: {
    library: { limits: { C: 1, H: 2, O: 1 }, maxAtoms: 4, order: 'target-first' },
    statusPolicy: {
      whitelistScale: 'large',
      offRatioStatus: 'stable',
      largeAtomStatus: 'stable',
    },
    spawn: { variation: 0, bagCycleLength: 4 },
    reaction: { maxProductAtoms: 4, mode: 'all' },
    merge: { mode: 'chain', maxChainDepth: 6 },
    countdown: { enabled: false },
    goal: { familyMode: 'familyX', targetX: 1 },
    lose: { countdownExpired: { enabled: false, rank: 0 } },
    display: { colorMode: 'substance' },
  },
  sandbox: {
    board: { rows: 6, cols: 6 },
    initial: { tileCount: 4 },
    library: { limits: { C: 6, H: 12, O: 6 }, maxAtoms: 10 },
    statusPolicy: {
      whitelistScale: 'large',
      offRatioAtomLimit: 4,
      offRatioStatus: 'stable',
      largeAtomStatus: 'stable',
    },
    spawn: { variation: 2, allowNonMonatomic: true },
    reaction: { maxProductAtoms: 10, mode: 'all' },
    merge: { mode: 'any', maxChainDepth: 8, allowSkip: true },
    countdown: { enabled: false },
    goal: { familyMode: 'familyX', targetX: 2, winEnabled: false },
    lose: {
      countdownExpired: { enabled: false, rank: 0 },
      boardFull: { enabled: true, rank: 2 },
      noLegalMove: { enabled: true, rank: 3 },
      forfeit: { enabled: true, rank: 4 },
      targetUnreachable: { enabled: false, rank: 5 },
    },
    system: { undoLimit: 8, debugPanel: true, hints: false, archiveMode: 'all' },
    display: { animationSpeed: 'fast', countdownDisplay: 'none', colorMode: 'substance' },
  },
  ugcLab: {
    library: { limits: { C: 3, H: 6, O: 3 }, maxAtoms: 12 },
    statusPolicy: {
      whitelistScale: 'medium',
      offRatioStatus: 'conditional5',
      largeAtomStatus: 'stable',
    },
    spawn: { variation: 2, ch2Rate: 'rare', c2c3Rate: 'rare', allowNonMonatomic: true },
    reaction: { maxProductAtoms: 12, mode: 'targetPriority', experimentalDefault: false },
    merge: { mode: 'chain', maxChainDepth: 8 },
    countdown: { enabled: true, decayPerStep: 1, marking: 'inherit' },
    goal: { familyMode: 'familyX', targetX: 3 },
    ugc: {
      enabled: true,
      allowSpecialSpawn: true,
      allowExperimentalStatus: true,
      allowExtendedElements: true,
    },
    system: { undoLimit: 5, debugPanel: true, conservationStrength: 'warn' },
    display: { animationSpeed: 'normal' },
  },
});

/**
 * Create the configuration of a preset.
 *
 * @param {string} key Preset key.
 * @returns {object} Complete configuration including every substance state.
 */
export function createPresetConfig(key) {
  const patch = PRESET_PATCHES[key];
  if (!patch) throw new Error(`未知的默认配置：${key}`);
  const merged = mergeDeep(createBaseConfig(), patch);
  const assets = buildAssets(merged);
  merged.substances = exportSubstanceStates(assets.library);
  merged.reactionRules = exportRuleStates(assets.table, assets.library);
  return merged;
}

/**
 * List the available preset keys that carry a parameter patch.
 *
 * @returns {string[]} Preset keys.
 */
export function presetPatchKeys() {
  return Object.keys(PRESET_PATCHES);
}
