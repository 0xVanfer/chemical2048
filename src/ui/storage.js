/**
 * Local persistence.
 *
 * The store has grown one section per kind of thing a player owns: the configuration being played,
 * the round in progress, the configurations saved under a name, the results of the levels, the
 * results of the endless boards, and the local identity the leaderboard uploads under. They are kept
 * in separate keys rather than one document, because each has its own lifetime: a new round replaces
 * a snapshot, a better result replaces a record, and clearing the identity must not touch the game.
 *
 * Saved configurations are stored under one key per entry. Saving is always explicit: a game
 * in progress stores its snapshot separately so that reloading the page can continue the same
 * board, saved presets keep whole configurations that can be re-imported later, and the best result
 * of every finite level is kept so a player can see what their own record is.
 */

import { buildResult, isBetterResult, wastePpm } from '../core/leaderboard/rules.js?v=7c43712631';
import { isValidToken } from '../core/leaderboard/token.js?v=2e03c05e3f';

const CONFIG_KEY = 'cho2048.config.current';
const SNAPSHOT_KEY = 'cho2048.game.snapshot';
const SAVED_KEY = 'cho2048.presets.saved';
const RECORDS_KEY = 'cho2048.levels.records';
const ENDLESS_KEY = 'cho2048.endless.records';
const IDENTITY_KEY = 'cho2048.identity';
const PENDING_KEY = 'cho2048.leaderboard.pending';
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
 * Read one stored result.
 *
 * A record is a whole result rather than a pair of independent bests: the step count and the waste
 * numbers have to come from the same round, because the boards compare them as a pair. A record
 * written before this shape existed has no waste numbers and no configuration ID, so it is dropped
 * rather than repaired — inventing the missing half would put a round on a board that never happened.
 *
 * @param {unknown} value Stored value.
 * @param {string} timeField Name of the time field of this kind of record.
 * @returns {object|null} Normalised record, or null when it cannot be ranked.
 */
function normalizeRecord(value, timeField) {
  if (!value || typeof value !== 'object') return null;
  const steps = Math.trunc(Number(value.steps));
  const wasted = Math.trunc(Number(value.wasted));
  const total = Math.trunc(Number(value.total));
  const configId = typeof value.configId === 'string' ? value.configId : '';
  if (!Number.isInteger(steps) || steps < 1) return null;
  if (!Number.isInteger(wasted) || wasted < 0) return null;
  if (!Number.isInteger(total) || total < 0) return null;
  if (wasted > total) return null;
  // Without the configuration ID the result cannot be placed on a board at all: it is not known
  // which version of the level it was played on.
  if (!configId) return null;
  // Fields the game added later - such as the depth an endless result reached - travel with the
  // record; only the ranked numbers and the time are normalised here. The ratio is derived rather
  // than stored, so a record that was written by an older rule cannot carry a stale one.
  const record = { ...value, steps, wasted, total, configId, wastePpm: wastePpm(wasted, total) };
  record[timeField] = String(value[timeField] ?? '');
  return record;
}

/**
 * Read every stored record of a keyed section.
 *
 * @param {string} storageKey Storage key of the section.
 * @param {string} timeField Name of the time field of this kind of record.
 * @returns {Record<string, object>} Records keyed by board key.
 */
function readRecordMap(storageKey, timeField) {
  const stored = readJson(storageKey, {});
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
  const records = {};
  for (const [key, value] of Object.entries(stored)) {
    const record = normalizeRecord(value, timeField);
    if (record) records[key] = record;
  }
  return records;
}

/**
 * Store a record when it beats the one already there.
 *
 * The comparison is the ranking rule itself, so this machine and the service agree on what "better"
 * means. The achievement time is rewritten whenever the result improves: it dates the stored result,
 * not the first clearing of the level.
 *
 * @param {string} storageKey Storage key of the section.
 * @param {string} timeField Name of the time field of this kind of record.
 * @param {string} key Board key.
 * @param {{steps: number, wasted: number, total: number, configId: string}} input Result of the round.
 * @param {object|null} [extra] Fields this kind of record carries besides the ranked numbers.
 * @returns {{improved: boolean, record: object|null}} Outcome of the write.
 */
function writeRecord(storageKey, timeField, key, input, extra = null) {
  const stored = readJson(storageKey, {});
  const records = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  const previous = normalizeRecord(records[key], timeField);
  const candidate = buildResult({ wasted: input.wasted, total: input.total, steps: input.steps });
  if (!isBetterResult(candidate, previous)) return { improved: false, record: previous };
  const next = {
    ...(extra ?? {}),
    steps: candidate.steps,
    wasted: candidate.wasted,
    total: candidate.total,
    configId: String(input.configId ?? ''),
  };
  next[timeField] = new Date().toISOString();
  records[key] = next;
  writeJson(storageKey, records);
  return { improved: true, record: next };
}

/**
 * Read the recorded results of every finite level.
 *
 * @returns {Record<string, {steps: number, wasted: number, total: number, configId: string, clearedAt: string}>} Records keyed by preset key.
 */
export function readLevelRecords() {
  return readRecordMap(RECORDS_KEY, 'clearedAt');
}

/**
 * Record a cleared level, keeping the better result.
 *
 * @param {string} key Preset key of the level.
 * @param {{steps: number, wasted: number, total: number, configId: string}} input Result of the round.
 * @returns {{improved: boolean, record: object|null}} Outcome of the write.
 */
export function writeLevelRecord(key, input) {
  return writeRecord(RECORDS_KEY, 'clearedAt', key, input);
}

/**
 * Read the recorded results of every endless board.
 *
 * An endless round has no end, so a record covers one window of it: the moves from the start of the
 * round up to the move that first built a sugar deep enough to be admitted. What is stored is that
 * window's waste numbers, its step count and the depth it reached.
 *
 * @returns {Record<string, {familyX: number, steps: number, wasted: number, total: number, configId: string, achievedAt: string}>} Records keyed by preset key.
 */
export function readEndlessRecords() {
  const records = readRecordMap(ENDLESS_KEY, 'achievedAt');
  for (const record of Object.values(records)) {
    record.familyX = Math.max(0, Math.trunc(Number(record.familyX) || 0));
  }
  return records;
}

/**
 * Record an endless result, keeping the better one.
 *
 * The depth travels with the record because a reader wants to see what was built, but it is not part
 * of the comparison: the waste ratio and the step count decide, and the depth only decided whether
 * the window was admitted in the first place.
 *
 * @param {string} key Preset key of the endless board.
 * @param {{familyX: number, steps: number, wasted: number, total: number, configId: string}} input Result of the window.
 * @returns {{improved: boolean, record: object|null}} Outcome of the write.
 */
export function writeEndlessRecord(key, input) {
  return writeRecord(ENDLESS_KEY, 'achievedAt', key, input, {
    familyX: Math.max(0, Math.trunc(Number(input.familyX) || 0)),
  });
}

/**
 * Read the local identity used for uploads.
 *
 * @returns {{token: string, name: string, registeredAt: number}|null} Identity, or null when absent.
 */
export function readIdentity() {
  const stored = readJson(IDENTITY_KEY, null);
  if (!stored || typeof stored !== 'object') return null;
  const token = String(stored.token ?? '');
  if (!isValidToken(token)) return null;
  return {
    token,
    name: String(stored.name ?? ''),
    registeredAt: Math.trunc(Number(stored.registeredAt) || 0),
  };
}

/**
 * Store the local identity.
 *
 * @param {{token: string, name: string, registeredAt?: number}} identity Identity to store.
 * @returns {boolean} True when written.
 */
export function writeIdentity(identity) {
  if (!isValidToken(identity?.token)) return false;
  return writeJson(IDENTITY_KEY, {
    token: identity.token,
    name: String(identity.name ?? ''),
    registeredAt: Math.trunc(Number(identity.registeredAt) || 0),
  });
}

/**
 * Read the pending upload marker.
 *
 * A failed upload leaves this behind, and the next visit to the menu tries again. The whole local
 * record set is re-sent when that happens, which is why the marker carries no payload: uploading is
 * idempotent — the service keeps the better of the two — so re-sending everything is simpler and
 * safer than tracking which rows went through.
 *
 * @returns {{at: number, reason: string}|null} Marker, or null when nothing is pending.
 */
export function readPending() {
  const stored = readJson(PENDING_KEY, null);
  if (!stored || typeof stored !== 'object') return null;
  return { at: Math.trunc(Number(stored.at) || 0), reason: String(stored.reason ?? '') };
}

/**
 * Mark that an upload is waiting to be retried.
 *
 * @param {string} [reason] Why the last attempt failed, for the page to show.
 * @returns {boolean} True when written.
 */
export function writePending(reason = '') {
  return writeJson(PENDING_KEY, { at: Date.now(), reason: String(reason) });
}

/**
 * Clear the pending upload marker.
 *
 * @returns {void}
 */
export function clearPending() {
  if (!available()) return;
  window.localStorage.removeItem(PENDING_KEY);
}

/** Storage keys, exported for tests. */
export const STORAGE_KEYS = Object.freeze({
  CONFIG_KEY,
  SNAPSHOT_KEY,
  SAVED_KEY,
  RECORDS_KEY,
  ENDLESS_KEY,
  IDENTITY_KEY,
  PENDING_KEY,
  PREFS_KEY,
});
