/**
 * Public configuration API.
 *
 * This module is the single entry point the game, the editors and the tests use. It ties
 * together the registry, the hash codec, the presets, the asset assembly and the validation
 * so that callers do not need to know how the parts fit together.
 */

import { buildAssets, exportRuleStates, exportSubstanceStates } from './assets.js';
import { createBaseConfig, createPresetConfig, mergeDeep, PRESET_KEYS } from './defaults.js';
import { configIdOf, decodeConfig, encodeConfig, encodeConfigId } from './hash.js';
import { PRESET_INFO, listPresets, presetByKey, presetConfig, presetId, verifyAllPresets, verifyPreset } from './presets.js';
import { describeConfig, measureConfig, REGISTRY } from './registry.js';
import { validateConfig, validateConfigAssets } from './validate-config.js';

export {
  buildAssets,
  configIdOf,
  createBaseConfig,
  decodeConfig,
  describeConfig,
  encodeConfig,
  encodeConfigId,
  exportRuleStates,
  exportSubstanceStates,
  listPresets,
  measureConfig,
  mergeDeep,
  presetByKey,
  presetConfig,
  presetId,
  PRESET_KEYS,
  PRESET_INFO,
  REGISTRY,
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
 * Assemble the library and reaction table of a configuration.
 *
 * @param {object} config Configuration object.
 * @returns {{ elements: string[], library: object, table: object, issues: string[] }} Assets.
 */
export function assetsOf(config) {
  return buildAssets(config);
}

/**
 * Validate a configuration, including its assembled assets.
 *
 * @param {object} config Configuration object.
 * @returns {{ errors: string[], warnings: string[], notes: string[], analysis: object|null }} Result.
 */
export function validateAll(config) {
  return validateConfigAssets(config);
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
 * @param {object} config Configuration object.
 * @returns {object} Summary fields.
 */
export function summarizeConfig(config) {
  const substances = Object.values(config.substances ?? {});
  const enabled = Object.values(config.reactionRules ?? {}).filter((state) => state.enabled !== false);
  return {
    board: `${config.board?.rows ?? 0}×${config.board?.cols ?? 0}`,
    elements: (config.library?.elements ?? []).join(''),
    substanceTotal: substances.length,
    substanceSpawnable: substances.filter((state) => state.canSpawn).length,
    ruleTotal: Object.keys(config.reactionRules ?? {}).length,
    ruleEnabled: enabled.length,
    target: config.goal?.familyMode === 'specific'
      ? `合成 ${config.goal?.specificSubstance || '未指定'}`
      : `x ≥ ${config.goal?.targetX ?? 1}`,
    mergeMode: config.merge?.mode ?? 'chain',
    countdown: config.countdown?.enabled ? '开启' : '关闭',
    spawnMode: config.spawn?.poolMode ?? 'bag',
  };
}
