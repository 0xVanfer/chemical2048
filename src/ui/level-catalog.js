/**
 * Level catalogue.
 *
 * The finite levels the menu offers, read from the configurations themselves rather than from a list
 * written out here: a level is a configuration with a supply and a goal, so the rules that encode a
 * level are also the rules that describe it. Adding a preset therefore adds a level, with no second
 * table to keep in step.
 *
 * The four numbers that separate one level from another are read back out of the configuration the
 * same way: the goal is the target the world asks for, the supply multiple is the stock divided by
 * what that target costs, the countdown tier is the status of a composition without a real structure,
 * and the level policy is recognised from the substance permissions the level wrote. Nothing here needs
 * a level to describe itself twice.
 *
 * The catalogue is shared by the menu, which only needs the counts, and by the level page, which
 * draws every level in full. Both ask the same module so the two can never disagree about how many
 * levels there are or what a level demands.
 */

import { scaleOfStocks, targetAtoms } from '../core/config/index.js?v=f46e7e8335';
import { buildAssets } from '../core/config/assets.js?v=dee1306e61';
import { describeLevelPolicy, levelPolicyKeyOf } from '../core/reaction-policy.js?v=78377becc8';
import { UNSTABLE_STATUS_POLICIES } from '../core/status-policy.js?v=8b83b16e8a';
import { isFiniteWorld, createWorld } from '../core/world.js?v=ebc0ea5e62';
import { listPresets, presetConfig } from '../core/config/index.js?v=f46e7e8335';
import { readLevelRecords } from './storage.js?v=40a6865ed7';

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
export function supplyText(config) {
  return Object.entries(config.world?.stocks ?? {})
    .filter(([, amount]) => amount > 0)
    .map(([symbol, amount]) => `${symbol} ${amount}`)
    .join(' · ');
}

/**
 * Describe how long a composition without a real structure survives.
 *
 * @param {object} config Configuration object.
 * @returns {string} Status label, taken from the status table the settings page shows.
 */
export function tierText(config) {
  const key = config.statusPolicy?.otherStatus ?? 'unstable3';
  return UNSTABLE_STATUS_POLICIES.find((entry) => entry.key === key)?.label ?? key;
}

/**
 * Describe how long a composition without a real structure survives, in a player's words.
 *
 * The card says what a player watches happen — a tile is kept for so many steps and then it is
 * gone — while the status table's label ("instability, five steps") is the configuration's own
 * vocabulary. The number is read back out of that label, and a configuration holding a raw status
 * code instead of a policy key has no number to quote, so the phrase stays general.
 *
 * @param {object} config Configuration object.
 * @returns {string} Phrase for a level card.
 */
export function tierSurvival(config) {
  const steps = Number((tierText(config).match(/\d+/) ?? [])[0]);
  return Number.isFinite(steps) ? `留 ${steps} 步就消失` : '一出现就开始倒计时';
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
      const need = targetAtoms(world.targetX);
      const library = buildAssets(config).library;
      return {
        key: preset.key,
        preset,
        name: preset.name,
        summary: preset.summary,
        total: world.stock.reduce((sum, amount) => sum + amount, 0),
        supply: supplyText(config),
        target: world.targetKey,
        need,
        scale: scaleOfStocks(config.world?.stocks, world.targetX),
        tierPhrase: tierSurvival(config),
        policy: describeLevelPolicy(library),
        // The key is what decides whether the level has a countdown at all, while the label is what a
        // reader sees: a level that cannot bring an unstable composition into being never runs one.
        policyKey: levelPolicyKeyOf(library),
        best: Number.isFinite(record?.steps) ? record.steps : null,
        current: currentConfigId === preset.id,
      };
    })
    .filter(Boolean);
}

/**
 * Find the level that follows one in the catalogue.
 *
 * The catalogue order is the order the levels are meant to be played in, so the successor of a level
 * is simply the next row of that list. A configuration that is not a level, and the last level of the
 * catalogue, have no successor — which is what lets the interface offer a way onwards only when there
 * really is one, instead of inventing a level to send the player to.
 *
 * @param {string} key Preset key of the current level.
 * @returns {{ key: string, name: string, index: number }|null} Successor, or null when there is none.
 */
export function nextLevelOf(key) {
  const levels = readFiniteLevels('');
  const index = levels.findIndex((level) => level.key === key);
  if (index < 0 || index + 1 >= levels.length) return null;
  const next = levels[index + 1];
  return { key: next.key, name: next.name, index: index + 1 };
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
