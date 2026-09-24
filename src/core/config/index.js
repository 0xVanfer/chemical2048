/**
 * Public configuration API.
 *
 * This module is the single entry point the game, the editors and the tests use. It ties
 * together the registry, the hash codec, the presets, the asset assembly and the validation
 * so that callers do not need to know how the parts fit together.
 */

import { boardSizeText } from '../board-shape.js?v=63414b111e';
import { describeLevelPolicy, LEVEL_POLICIES } from '../reaction-policy.js?v=78377becc8';
import { buildAssets, exportSubstanceStates } from './assets.js?v=dee1306e61';
import {
  configFromDefinition,
  createBaseConfig,
  createPresetConfig,
  mergeDeep,
  presetDefinition,
  PRESET_KEYS,
} from './defaults.js?v=1ed2b0247e';
import { configIdOf, decodeConfig, encodeConfig, encodeConfigId } from './hash.js?v=29fc5dadfc';
import { finiteLevel, scaleOfStocks, targetAtoms } from './levels.js?v=2922c3696b';
import { SPAWN_POOL_MODES } from './options.js?v=9f2f51bb0b';
import { PRESET_INFO, listPresets, presetByConfigId, presetByKey, presetConfig, presetId, verifyAllPresets, verifyPreset } from './presets.js?v=f7d057289e';
import { describeConfig, measureConfig, REGISTRY } from './registry/index.js?v=1e40725fe8';
import { validateConfig, validateConfigAssets } from './validate-config.js?v=76d522e9fe';

export {
  buildAssets,
  configFromDefinition,
  configIdOf,
  createBaseConfig,
  decodeConfig,
  describeConfig,
  describeLevelPolicy,
  encodeConfig,
  encodeConfigId,
  exportSubstanceStates,
  finiteLevel,
  listPresets,
  measureConfig,
  mergeDeep,
  presetByConfigId,
  presetByKey,
  presetConfig,
  presetDefinition,
  presetId,
  PRESET_KEYS,
  PRESET_INFO,
  LEVEL_POLICIES,
  REGISTRY,
  scaleOfStocks,
  targetAtoms,
  validateConfig,
  validateConfigAssets,
  verifyAllPresets,
  verifyPreset,
};

/**
 * Create a configuration from a preset key.
 *
 * @param {string} [presetKey] Preset key, "standard" when omitted.
 * @returns {object} Configuration object.
 */
export function createConfig(presetKey = 'standard') {
  return createPresetConfig(presetKey);
}

/**
 * Assemble the library of a configuration.
 *
 * @param {object} config Configuration object.
 * @returns {{ elements: string[], library: object, issues: string[] }} Assets.
 */
export function assetsOf(config) {
  return buildAssets(config);
}

/**
 * Compare two configurations and report every differing leaf.
 *
 * @param {object} before Baseline configuration.
 * @param {object} after Compared configuration.
 * @returns {Array<{path: string, before: unknown, after: unknown}>} Differences.
 */
export function diffConfigs(before, after) {
  const rows = [];
  const walk = (left, right, path) => {
    if (Array.isArray(left) || Array.isArray(right)) {
      if (!Array.isArray(left) || !Array.isArray(right)) {
        rows.push({ path, before: left, after: right });
        return;
      }
      if (left.length !== right.length) {
        rows.push({ path: `${path}.length`, before: left.length, after: right.length });
      }
      const size = Math.max(left.length, right.length);
      for (let index = 0; index < size; index += 1) {
        walk(left[index], right[index], `${path}[${index}]`);
      }
      return;
    }
    if (left !== null && typeof left === 'object' && right !== null && typeof right === 'object') {
      const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
      for (const key of keys) {
        walk(left[key], right[key], path ? `${path}.${key}` : key);
      }
      return;
    }
    if (JSON.stringify(left) !== JSON.stringify(right)) {
      rows.push({ path, before: left, after: right });
    }
  };
  walk(before, after, '');
  return rows;
}

/**
 * Merge an imported configuration into a local one following a conflict strategy.
 *
 * @param {object} base Local configuration.
 * @param {object} incoming Imported configuration.
 * @param {string} [strategy] One of overwrite, merge, reject, ask.
 * @returns {{ config: object, strategy: string, pending: boolean, message: string }} Result.
 */
export function mergeConfig(base, incoming, strategy = 'merge') {
  switch (strategy) {
    case 'overwrite':
      return { config: structuredClone(incoming), strategy, pending: false, message: '已用导入配置覆盖本地配置' };
    case 'reject':
      return { config: structuredClone(base), strategy, pending: false, message: '已拒绝导入，保留本地配置' };
    case 'ask':
      return { config: structuredClone(base), strategy, pending: true, message: '需要玩家选择覆盖、合并或拒绝' };
    case 'merge':
    default:
      return {
        config: mergeDeep(structuredClone(base), structuredClone(incoming)),
        strategy: 'merge',
        pending: false,
        message: '已按导入内容合并本地配置',
      };
  }
}

/**
 * Summarise a configuration for menus and the debug panel.
 *
 * Every field is ready to be shown, including the generation mode: the value stored in the
 * configuration is a key, and a menu that printed the key would show a word of the implementation
 * ("bag") where every other field shows a phrase.
 *
 * @param {object} config Configuration object.
 * @returns {object} Summary fields.
 */
export function summarizeConfig(config) {
  const substances = Object.values(config.substances ?? {});
  const poolMode = config.spawn?.poolMode ?? 'bag';
  return {
    board: boardSizeText(),
    elements: (config.library?.elements ?? []).join(''),
    substanceTotal: substances.length,
    substanceSpawnable: substances.filter((state) => state.canSpawn).length,
    countdown: `${config.countdown?.decayPerStep ?? 1} 步/次 · 归零即消失`,
    spawnMode: SPAWN_POOL_MODES.find((entry) => entry.key === poolMode)?.label ?? poolMode,
  };
}
