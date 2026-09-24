/**
 * Built in configurations.
 *
 * A preset is exposed as a name plus the configuration ID it produces. The definitions live in
 * defaults.js, one record per preset, so nothing here lists substances, combinations or parameters:
 * this module only adds the computed ID and keeps the derived values cached.
 */

import { createPresetConfig, PRESET_INFO, PRESET_KEYS } from './defaults.js?v=1ed2b0247e';
import { decodeConfig, encodeConfig } from './hash.js?v=29fc5dadfc';

export { PRESET_INFO };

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
 * Look up a preset by the configuration ID it produces.
 *
 * A round that was stored and reloaded arrives as a bare configuration with no key of its own. When
 * that configuration is one of the built in levels, its ID says which one — and which one it is
 * matters, because the key is what a cleared level is recorded under and what the next level is
 * looked up from. The IDs are cached, so the lookup is a comparison against the list rather than a
 * fresh encoding.
 *
 * @param {string} id Configuration ID.
 * @returns {{key: string, name: string, summary: string, id: string}|null} Preset entry, or null when
 *   the ID is not a built in configuration.
 */
export function presetByConfigId(id) {
  if (!id) return null;
  const key = PRESET_KEYS.find((candidate) => presetId(candidate) === id);
  return key ? presetByKey(key) : null;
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
