/**
 * The leaderboard whitelist: which configurations are comparable, and under what terms.
 *
 * Only the built in presets have comparable results. Anyone can edit the substance library, import a
 * configuration ID or build a level with UGC, so a result arrives with nothing but a configuration ID
 * to identify it — and an ID that does not match a built in preset describes a different game that
 * happens to be played on the same board. The list below is therefore the admission rule, and it is
 * written once: the page reads it to decide what it can offer, and the service reads it to decide
 * what it will store. The two run the same module, so there is no second list to keep in step.
 *
 * Each entry carries a version label of four hexadecimal digits. A label is not part of the
 * configuration ID and cannot be: the ID is a hash of the configuration, so adding anything to it
 * would invalidate every ID that has already been shared. The label is a reading aid and a way to
 * keep two versions of the same level apart on a board, and it is bumped by hand when a board's
 * configuration is edited.
 *
 * The endless boards also carry an admission depth. Endless has no end and no supply, so the waste
 * ratio of "the whole round" keeps falling as a round goes on — the denominator grows with every
 * atom that appears. A result therefore covers one window: from the first move of a round to the
 * move that first builds a sugar at least as deep as the threshold. The depth itself is not ranked;
 * it only decides whether the window counts at all.
 */

import { listPresets, presetConfig } from '../config/index.js?v=f46e7e8335';
import { createWorld, familyFormula, isFiniteWorld } from '../world.js?v=ebc0ea5e62';
import { BOARD_KINDS } from './rules.js?v=7c43712631';

/**
 * Admission depth of every endless board, in ladder steps.
 *
 * Endless has no target of its own, so a board without this would admit a result for merely reaching
 * any sugar at all. One depth is used for every endless preset to begin with; a preset that needs its
 * own value gets an entry in the overrides below rather than a second code path.
 */
export const ENDLESS_THRESHOLD_X = 48;

/**
 * Per preset admission depths, for a preset whose ladder makes the default unrealistic.
 *
 * Section keys are preset keys, values are depths in ladder steps. Empty on purpose: every endless
 * board currently admits at the same depth, and an entry here should be a measurement, not a guess.
 */
const ENDLESS_THRESHOLD_OVERRIDES = Object.freeze({});

/**
 * Version labels of the boards whose configuration has been edited since the first release.
 *
 * Section keys are preset keys and values are four hexadecimal digits. A board that is absent is on
 * its first version, which is `0001`. Bumping a label here is the whole ceremony of publishing a
 * changed level: the configuration ID changes by itself, and the label keeps the old board readable
 * next to the new one.
 */
const BOARD_VERSION_OVERRIDES = Object.freeze({});

/** Version label a board starts at. */
export const FIRST_BOARD_VERSION = '0001';

/** Shape a version label must have. */
const VERSION_PATTERN = /^[0-9a-f]{4}$/;

/**
 * Read the version label of a board.
 *
 * @param {string} key Preset key.
 * @returns {string} Four hexadecimal digits.
 */
export function versionOf(key) {
  const label = BOARD_VERSION_OVERRIDES[key] ?? FIRST_BOARD_VERSION;
  if (!VERSION_PATTERN.test(label)) {
    throw new Error(`排行榜版本号必须是 4 位小写十六进制：${key} = ${label}`);
  }
  return label;
}

/**
 * Read the admission depth of an endless board.
 *
 * @param {string} key Preset key.
 * @returns {number} Depth in ladder steps.
 */
export function thresholdOf(key) {
  const value = ENDLESS_THRESHOLD_OVERRIDES[key] ?? ENDLESS_THRESHOLD_X;
  return Math.max(1, Math.trunc(Number(value) || ENDLESS_THRESHOLD_X));
}

/**
 * Whether a configuration describes a finite level.
 *
 * @param {object} config Configuration object.
 * @returns {boolean} True for a finite level.
 */
function isFinitePreset(config) {
  return isFiniteWorld(createWorld(config, config.library?.elements ?? []));
}

/**
 * Build one board entry from a preset.
 *
 * @param {{key: string, name: string, summary: string, id: string}} preset Preset metadata.
 * @returns {object|null} Board entry, or null when the preset cannot be ranked.
 */
function entryOf(preset) {
  const config = presetConfig(preset.key);
  const finite = isFinitePreset(config);
  const elements = config.library?.elements ?? [];
  const threshold = finite ? 0 : thresholdOf(preset.key);
  return {
    kind: finite ? BOARD_KINDS.LEVEL : BOARD_KINDS.ENDLESS,
    key: preset.key,
    name: preset.name,
    summary: preset.summary,
    version: versionOf(preset.key),
    configId: preset.id,
    // A level is described by the sugar it asks for; an endless board by the sugar it admits.
    targetX: finite ? Math.max(0, Math.trunc(Number(config.world?.targetX) || 0)) : 0,
    targetFormula: finite ? familyFormula(elements, Math.max(1, Math.trunc(Number(config.world?.targetX) || 1))) : '',
    thresholdX: threshold,
    thresholdFormula: finite ? '' : familyFormula(elements, threshold),
  };
}

let cache = null;

/**
 * List every board, levels first.
 *
 * The entries are cached: computing them encodes each preset configuration, and the list is read on
 * every render of the leaderboard page.
 *
 * @returns {Array<object>} Board entries.
 */
export function listBoards() {
  if (!cache) cache = listPresets().map(entryOf).filter(Boolean);
  return cache.map((entry) => ({ ...entry }));
}

/**
 * List the boards of one kind.
 *
 * @param {string} kind Board kind, `level` or `endless`.
 * @returns {Array<object>} Board entries.
 */
export function listBoardsOfKind(kind) {
  return listBoards().filter((entry) => entry.kind === kind);
}

/**
 * Look up one board.
 *
 * @param {string} kind Board kind, `level` or `endless`.
 * @param {string} key Preset key.
 * @returns {object|null} Board entry or null.
 */
export function boardOf(kind, key) {
  return listBoards().find((entry) => entry.kind === kind && entry.key === key) ?? null;
}

/**
 * Look a board up by the configuration ID a result claims to belong to.
 *
 * This is the admission check: a configuration ID that is not in the list describes a game that is
 * not comparable with the boards, and an ID that is in the list but was sent under another board's
 * key is a mismatch rather than a new board.
 *
 * @param {string} configId Configuration ID.
 * @returns {object|null} Board entry or null.
 */
export function boardByConfigId(configId) {
  if (!configId) return null;
  return listBoards().find((entry) => entry.configId === configId) ?? null;
}

/**
 * Whether a preset key belongs to a rankable board of a kind.
 *
 * @param {string} kind Board kind.
 * @param {string} key Preset key.
 * @returns {boolean} True when the board exists.
 */
export function hasBoard(kind, key) {
  return boardOf(kind, key) !== null;
}
