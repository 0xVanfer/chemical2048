/**
 * Local persistence.
 *
 * Saved configurations are stored under one key per entry. Saving is always explicit: a game
 * in progress stores its snapshot separately so that reloading the page can continue the same
 * board, saved presets keep whole configurations that can be re-imported later, and the best result
 * of every finite level is kept so a player can see what their own record is.
 */

const CONFIG_KEY = 'cho2048.config.current';
const SNAPSHOT_KEY = 'cho2048.game.snapshot';
const SAVED_KEY = 'cho2048.presets.saved';
const RECORDS_KEY = 'cho2048.levels.records';

/**
 * Check whether local storage is usable.
 *
 * @returns {boolean} True when storage is available.
 */
function available() {
  try {
    const probe = '__cho2048_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * Read a JSON value.
 *
 * @param {string} key Storage key.
 * @param {unknown} [fallback] Value returned on failure.
 * @returns {unknown} Stored value.
 */
function readJson(key, fallback = null) {
  if (!available()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch (error) {
    console.warn('读取本地存档失败', error);
    return fallback;
  }
}

/**
 * Write a JSON value.
 *
 * @param {string} key Storage key.
 * @param {unknown} value Value to store.
 * @returns {boolean} True when the write succeeded.
 */
function writeJson(key, value) {
  if (!available()) return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.warn('写入本地存档失败', error);
    return false;
  }
}

/**
 * Save the current configuration.
 *
 * @param {object} config Configuration object.
 * @param {string} id Configuration ID.
 * @returns {boolean} True when saved.
 */
export function saveConfig(config, id) {
  return writeJson(CONFIG_KEY, { id, config, savedAt: new Date().toISOString() });
}

/**
 * Load the last configuration.
 *
 * @returns {{id: string, config: object}|null} Stored configuration or null.
 */
export function loadConfig() {
  const stored = readJson(CONFIG_KEY);
  if (!stored || typeof stored !== 'object' || !stored.config) return null;
  return { id: stored.id ?? '', config: stored.config };
}

/**
 * Save a board snapshot so a reload can continue the same game.
 *
 * @param {object} snapshot Snapshot payload.
 * @returns {boolean} True when saved.
 */
export function saveSnapshot(snapshot) {
  return writeJson(SNAPSHOT_KEY, snapshot);
}

/**
 * Load the stored board snapshot.
 *
 * @returns {object|null} Snapshot or null.
 */
export function loadSnapshot() {
  return readJson(SNAPSHOT_KEY);
}

/**
 * Remove the stored board snapshot.
 *
 * @returns {void}
 */
export function clearSnapshot() {
  if (!available()) return;
  window.localStorage.removeItem(SNAPSHOT_KEY);
}

/**
 * List saved configurations.
 *
 * @returns {Array<{id: string, name: string, savedAt: string, length: number}>} Saved entries.
 */
export function listSaved() {
  const stored = readJson(SAVED_KEY, []);
  return Array.isArray(stored) ? stored : [];
}

/**
 * Save a configuration under a name, replacing an entry with the same ID.
 *
 * @param {object} input Save input.
 * @param {string} input.name Entry name.
 * @param {string} input.id Configuration ID.
 * @returns {Array<object>} Updated saved list.
 */
export function saveNamed(input) {
  const entries = listSaved().filter((entry) => entry.id !== input.id);
  entries.unshift({
    name: input.name || '未命名配置',
    id: input.id,
    savedAt: new Date().toISOString(),
    length: input.id.length,
  });
  writeJson(SAVED_KEY, entries.slice(0, 60));
  return listSaved();
}

/**
 * Delete a saved configuration by ID.
 *
 * @param {string} id Configuration ID.
 * @returns {Array<object>} Updated saved list.
 */
export function removeSaved(id) {
  writeJson(SAVED_KEY, listSaved().filter((entry) => entry.id !== id));
  return listSaved();
}

/**
 * Read the recorded results of every finite level.
 *
 * The record of a level is the fewest steps it has been cleared in. It lives on this machine only,
 * which is all a local record needs: it is a note to the player about their own best attempt.
 *
 * @returns {Record<string, {steps: number, clearedAt: string}>} Records keyed by preset key.
 */
export function readLevelRecords() {
  const stored = readJson(RECORDS_KEY, {});
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
  const records = {};
  for (const [key, value] of Object.entries(stored)) {
    if (!value || typeof value !== 'object') continue;
    const steps = Number(value.steps);
    if (!Number.isFinite(steps) || steps < 0) continue;
    records[key] = { steps: Math.trunc(steps), clearedAt: String(value.clearedAt ?? '') };
  }
  return records;
}

/**
 * Record a cleared level, keeping the fewest steps.
 *
 * @param {string} key Preset key of the level.
 * @param {number} steps Steps the level was cleared in.
 * @returns {{ best: number, improved: boolean }} Result after the write.
 */
export function writeLevelRecord(key, steps) {
  const records = readLevelRecords();
  const previous = records[key]?.steps;
  const best = Number.isFinite(previous) ? Math.min(previous, steps) : steps;
  const improved = !Number.isFinite(previous) || steps < previous;
  records[key] = { steps: best, clearedAt: new Date().toISOString() };
  writeJson(RECORDS_KEY, records);
  return { best, improved };
}

/** Storage keys, exported for tests. */
export const STORAGE_KEYS = Object.freeze({ CONFIG_KEY, SNAPSHOT_KEY, SAVED_KEY, RECORDS_KEY });
