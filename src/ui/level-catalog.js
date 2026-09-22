/**
 * Level catalogue.
 *
 * The finite levels the menu offers, read from the configurations themselves rather than from a list
 * written out here: a level is a configuration with a supply and a goal, so the rules that encode a
 * level are also the rules that describe it. Adding a preset therefore adds a level, with no second
 * table to keep in step.
 *
 * The catalogue is shared by the menu, which only needs the counts, and by the level page, which
 * draws every level in full. Both ask the same module so the two can never disagree about how many
 * levels there are or what a level demands.
 */

import { isFiniteWorld, createWorld } from '../core/world.js';
import { listPresets, presetConfig } from '../core/config/index.js';
import { readLevelRecords } from './storage.js';

/**
 * Read the world of a configuration.
 *
 * @param {object} config Configuration object.
 * @returns {object} World state.
 */
function worldOf(config) {
  return createWorld(config, config.library?.elements ?? []);
}

/**
 * Whether a configuration describes a finite round.
 *
 * @param {object} config Configuration object.
 * @returns {boolean} True for a finite level.
 */
export function isFiniteConfig(config) {
  return isFiniteWorld(worldOf(config));
}

/**
 * Read the supply of a finite world as display text.
 *
 * @param {object} config Configuration object.
 * @returns {string} Supply text such as "C 8 · H 8 · O 8".
 */
function supplyText(config) {
  return Object.entries(config.world?.stocks ?? {})
    .filter(([, amount]) => amount > 0)
    .map(([symbol, amount]) => `${symbol} ${amount}`)
    .join(' · ');
}

/**
 * Read every finite level.
 *
 * @param {string} currentConfigId Configuration ID currently loaded, used to mark the level being played.
 * @returns {Array<object>} Level rows in menu order.
 */
export function readFiniteLevels(currentConfigId) {
  const records = readLevelRecords();
  return listPresets()
    .map((preset) => {
      const config = presetConfig(preset.key);
      const world = worldOf(config);
      if (!isFiniteWorld(world)) return null;
      const record = records[preset.key];
      return {
        key: preset.key,
        preset,
        name: preset.name,
        summary: preset.summary,
        total: world.stock.reduce((sum, amount) => sum + amount, 0),
        supply: supplyText(config),
        target: world.targetKey,
        best: Number.isFinite(record?.steps) ? record.steps : null,
        current: currentConfigId === preset.id,
      };
    })
    .filter(Boolean);
}

/**
 * Summarise how far the levels have been taken.
 *
 * @param {Array<object>} levels Level rows.
 * @returns {{ total: number, cleared: number }} Counts.
 */
export function levelProgress(levels) {
  return {
    total: levels.length,
    cleared: levels.filter((level) => level.best !== null).length,
  };
}
