/**
 * Built in configurations.
 *
 * A preset is exposed as a name plus the configuration ID it produces. The underlying
 * definitions live in defaults.js as parameters, so nothing here lists substances or
 * reactions. The IDs are computed once, lazily, from those parameters, and the tests assert
 * that the computation stays stable across runs.
 */

import { createPresetConfig, PRESET_KEYS } from './defaults.js';
import { decodeConfig, encodeConfig } from './hash.js';

/** Preset metadata: key, display name and a one line summary. */
export const PRESET_INFO = Object.freeze([
  { key: 'tutorial', name: '入门', summary: '小物质库，偏离目标配比的物质 5 步过期' },
  { key: 'standard', name: '标准', summary: '4×4 棋盘，C3H6O3 物质库，偏离目标配比的物质 3 步过期' },
  { key: 'hard', name: '困难', summary: '更大物质库，生成波动更大，偏离目标配比的物质 3 步过期' },
  { key: 'chaos', name: '混沌', summary: '5×5 棋盘，允许不稳定生成，偏离目标配比的物质 1 步就过期' },
  { key: 'zen', name: '禅', summary: '5×5 棋盘，偏离目标配比的物质 5 步过期后消失' },
  { key: 'atom', name: '原子', summary: '极小物质库，目标态优先排序，偏离目标配比的物质 3 步过期' },
  { key: 'sandbox', name: '沙盒', summary: '6×6 棋盘，允许非单原子生成，偏离目标配比的物质 3 步过期' },
  { key: 'ugcLab', name: 'UGC 实验', summary: '打开 UGC 与实验状态，允许扩展元素与特殊生成' },
  { key: 'finiteIntro', name: '有限·入门', summary: '固定原料，合成出目标糖即通关，过期与多余都会浪费原料' },
  { key: 'finiteStandard', name: '有限·进阶', summary: '更大的原料盘，目标更深，浪费的代价更高' },
  { key: 'finiteChallenge', name: '有限·挑战', summary: '目标最深，且新块当步就开始倒计时' },
]);

const configCache = new Map();
const idCache = new Map();

/**
 * Build the configuration of a preset, with caching.
 *
 * @param {string} key Preset key.
 * @returns {object} Configuration object.
 */
export function presetConfig(key) {
  if (!configCache.has(key)) {
    configCache.set(key, createPresetConfig(key));
  }
  return structuredClone(configCache.get(key));
}

/**
 * Compute the configuration ID of a preset, with caching.
 *
 * @param {string} key Preset key.
 * @returns {string} Configuration ID.
 */
export function presetId(key) {
  if (!idCache.has(key)) {
    idCache.set(key, encodeConfig(presetConfig(key)).id);
  }
  return idCache.get(key);
}

/**
 * List every preset with its metadata and computed ID.
 *
 * @returns {Array<{key: string, name: string, summary: string, id: string}>} Preset list.
 */
export function listPresets() {
  return PRESET_INFO.map((info) => ({ ...info, id: presetId(info.key) }));
}

/**
 * Look up a preset by key.
 *
 * @param {string} key Preset key.
 * @returns {{key: string, name: string, summary: string, id: string}|null} Preset entry.
 */
export function presetByKey(key) {
  const info = PRESET_INFO.find((entry) => entry.key === key);
  return info ? { ...info, id: presetId(key) } : null;
}

/**
 * Check that a preset is reproducible: the same key yields the same ID, and decoding that ID
 * reproduces the same ID again.
 *
 * @param {string} key Preset key.
 * @returns {{ key: string, id: string, stable: boolean, roundTrip: boolean, substances: number }} Report.
 */
export function verifyPreset(key) {
  const config = presetConfig(key);
  const first = encodeConfig(config).id;
  const second = encodeConfig(presetConfig(key)).id;
  const decoded = decodeConfig(first);
  const roundTrip = decoded.ok && encodeConfig(decoded.config).id === first;
  return {
    key,
    id: first,
    stable: first === second,
    roundTrip,
    substances: Object.keys(config.substances ?? {}).length,
  };
}

/**
 * Verify every preset.
 *
 * @returns {Array<object>} Reports in preset order.
 */
export function verifyAllPresets() {
  return PRESET_KEYS.filter((key) => PRESET_INFO.some((info) => info.key === key))
    .map((key) => verifyPreset(key));
}
