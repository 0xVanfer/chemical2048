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
const PREFS_KEY = 'cho2048.ui.prefs';

/**
 * How many configurations keep a running round.
 *
 * A round is stored per configuration, so that a player who looks at another mode and comes back finds
 * the level where they left it. Keeping every configuration ever opened would grow without bound, so
 * only the rounds most recently played are kept.
 */
const SNAPSHOT_LIMIT = 4;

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
 * Read the whole map of stored rounds.
 *
 * @returns {Record<string, object>} Rounds keyed by configuration ID.
 */
function readRounds() {
  const stored = readJson(SNAPSHOT_KEY, {});
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
  return stored;
}

/**
 * Save the running round of one configuration.
 *
 * @param {{configId: string, state: object}} snapshot Round to store.
 * @returns {boolean} True when saved.
 */
export function saveSnapshot(snapshot) {
  const id = snapshot?.configId;
  if (!id) return false;
  const rounds = readRounds();
  // Recency is the order the rounds were last written in, not the clock: two rounds written in the
  // same millisecond would otherwise be indistinguishable, and the one just written must survive.
  delete rounds[id];
  rounds[id] = { ...snapshot, savedAt: new Date().toISOString() };
  const ids = Object.keys(rounds);
  for (const stale of ids.slice(0, Math.max(0, ids.length - SNAPSHOT_LIMIT))) delete rounds[stale];
  return writeJson(SNAPSHOT_KEY, rounds);
}

/**
 * Load the round stored for a configuration.
 *
 * @param {string} configId Configuration ID.
 * @returns {object|null} Round or null.
 */
export function loadSnapshot(configId) {
  if (!configId) return null;
  const round = readRounds()[configId];
  return round && typeof round === 'object' ? round : null;
}

/**
 * Drop the round stored for a configuration, or every stored round when no ID is given.
 *
 * @param {string} [configId] Configuration ID.
 * @returns {void}
 */
export function clearSnapshot(configId) {
  if (!available()) return;
  if (!configId) {
    window.localStorage.removeItem(SNAPSHOT_KEY);
    return;
  }
  const rounds = readRounds();
  if (!(configId in rounds)) return;
  delete rounds[configId];
  writeJson(SNAPSHOT_KEY, rounds);
}

/**
 * Read the interface preferences.
 *
 * These are the choices a player makes about the interface itself - a hint they no longer want to
 * see - rather than about the game. They are kept out of the configuration on purpose: they are not a
 * rule of the game, and a preference must not change the configuration ID.
 *
 * @returns {Record<string, unknown>} Preferences.
 */
export function readPrefs() {
  const stored = readJson(PREFS_KEY, {});
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
}

/**
 * Write one interface preference.
 *
 * @param {string} key Preference key.
 * @param {unknown} value Preference value.
 * @returns {boolean} True when written.
 */
export function writePref(key, value) {
  const prefs = readPrefs();
  prefs[key] = value;
  return writeJson(PREFS_KEY, prefs);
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
export const STORAGE_KEYS = Object.freeze({ CONFIG_KEY, SNAPSHOT_KEY, SAVED_KEY, RECORDS_KEY, PREFS_KEY });
