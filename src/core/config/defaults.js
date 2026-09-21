/**
 * Default configurations.
 *
 * A preset is defined by parameters only: board shape, atom limits, status policy, generation
 * behaviour and display preferences. No substance list is written down here, because the library is
 * enumerated from those parameters.
 *
 * The effective state of every substance is filled in afterwards by assembling the library
 * once, so a preset configuration is complete and its hash describes the whole game. The
 * preset table itself then only has to carry names and hashes.
 */

import { DEFAULT_ELEMENTS } from '../elements.js';
import { buildAssets, exportSubstanceStates } from './assets.js';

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
  'finiteIntro',
  'finiteStandard',
  'finiteChallenge',
]);

/**
 * Create a configuration with every documented default value.
 *
 * @returns {object} Base configuration.
 */
export function createBaseConfig() {
  return {
    version: 3,
    board: { rows: 4, cols: 4, cellScale: 'medium' },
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
 * Preset parameter patches, applied on top of the base configuration.
 *
 * Every patch only contains parameters. Substance states are derived afterwards.
 */
const PRESET_PATCHES = Object.freeze({
  tutorial: {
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
  standard: {
    library: { limits: { C: 3, H: 6, O: 3 }, maxAtoms: 12, familyMaxX: 6 },
    statusPolicy: { otherStatus: 'unstable3' },
    spawn: { variation: 1 },
    countdown: { decayPerStep: 1, marking: 'inherit' },
    system: { undoLimit: 5 },
    display: { animationSpeed: 'normal' },
  },
  hard: {
    library: { limits: { C: 4, H: 8, O: 4 }, maxAtoms: 12, familyMaxX: 6 },
    statusPolicy: { otherStatus: 'unstable3' },
    spawn: { variation: 2, ch2Rate: 'rare' },
    countdown: { decayPerStep: 1, marking: 'inherit' },
    system: { undoLimit: 3 },
    display: { animationSpeed: 'normal' },
  },
  chaos: {
    board: { rows: 5, cols: 5 },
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
  zen: {
    board: { rows: 5, cols: 5 },
    library: { limits: { C: 4, H: 8, O: 4 }, maxAtoms: 12, familyMaxX: 6 },
    statusPolicy: { otherStatus: 'unstable5' },
    spawn: { variation: 1 },
    countdown: { decayPerStep: 1 },
    system: { undoLimit: 8, hints: true },
    display: { animationSpeed: 'slow', colorMode: 'state' },
  },
  atom: {
    library: { limits: { C: 1, H: 2, O: 1 }, maxAtoms: 4, familyMaxX: 1, order: 'target-first' },
    statusPolicy: { otherStatus: 'unstable3' },
    spawn: { variation: 0, bagCycleLength: 4 },
    countdown: { decayPerStep: 1 },
    display: { colorMode: 'substance' },
  },
  sandbox: {
    board: { rows: 6, cols: 6 },
    initial: { tileCount: 4 },
    library: { limits: { C: 6, H: 12, O: 6 }, maxAtoms: 10, familyMaxX: 6 },
    statusPolicy: { otherStatus: 'unstable3' },
    spawn: { variation: 2, allowNonMonatomic: true },
    countdown: { decayPerStep: 1 },
    system: { undoLimit: 8, debugPanel: true, hints: false, archiveMode: 'all' },
    display: { animationSpeed: 'fast', colorMode: 'substance' },
  },
  // Finite rounds. The supply is the whole level: the ratio matches the generation ratio, and the
  // multiple over the target is what the player is allowed to waste.
  finiteIntro: {
    initial: { tileCount: 2 },
    library: { limits: { C: 3, H: 6, O: 3 }, maxAtoms: 12, familyMaxX: 6 },
    statusPolicy: { otherStatus: 'unstable3' },
    spawn: { variation: 0, bagCycleLength: 4, ratio: { C: 1, H: 2, O: 1 } },
    countdown: { decayPerStep: 1, newTileImmune: true, marking: 'inherit' },
    world: { mode: 'finite', stocks: { C: 24, H: 48, O: 24 }, targetX: 6 },
    system: { undoLimit: 0, saveMode: 'local' },
    display: { animationSpeed: 'normal' },
  },
  finiteStandard: {
    board: { rows: 5, cols: 5 },
    initial: { tileCount: 2 },
    library: { limits: { C: 3, H: 6, O: 3 }, maxAtoms: 12, familyMaxX: 6 },
    statusPolicy: { otherStatus: 'unstable3' },
    spawn: { variation: 0, bagCycleLength: 4, ratio: { C: 1, H: 2, O: 1 } },
    countdown: { decayPerStep: 1, newTileImmune: true, marking: 'inherit' },
    world: { mode: 'finite', stocks: { C: 96, H: 192, O: 96 }, targetX: 12 },
    system: { undoLimit: 0, saveMode: 'local' },
    display: { animationSpeed: 'normal' },
  },
  finiteChallenge: {
    board: { rows: 5, cols: 5 },
    initial: { tileCount: 2 },
    library: { limits: { C: 3, H: 6, O: 3 }, maxAtoms: 12, familyMaxX: 6 },
    statusPolicy: { otherStatus: 'unstable1' },
    spawn: { variation: 0, bagCycleLength: 4, ratio: { C: 1, H: 2, O: 1 } },
    countdown: { decayPerStep: 1, newTileImmune: false, marking: 'inherit' },
    world: { mode: 'finite', stocks: { C: 96, H: 192, O: 96 }, targetX: 18 },
    system: { undoLimit: 0, saveMode: 'local' },
    display: { animationSpeed: 'normal' },
  },
  ugcLab: {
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
  return merged;
}
