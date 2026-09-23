/**
 * In-memory leaderboard store.
 *
 * The service is written against an interface rather than against SQL. That is what lets the whole of
 * it run in a unit test and in the local development server with no database at all, and it keeps the
 * ranking out of the data layer: this store answers "which rows belong to this board", and the shared
 * core decides the order, the shared ranks and the page.
 *
 * There are two implementations, this one and the D1 one. They have to answer the same questions with
 * the same shapes, and nothing else: no sorting, no ranking, no filtering by anything except the
 * arguments it is given.
 *
 * Contract (every method may return a promise):
 *
 *   findSubjectByTokenHash(tokenHash)   -> {id, name, createdAt} | null
 *   createSubject(record)               -> {id, name, createdAt}
 *   renameSubject(id, name, updatedAt)  -> void
 *   getSubject(id)                      -> {id, name, createdAt} | null
 *   touchSubject(id, updatedAt)         -> void
 *   readLevelResult(subjectId, key, configId)    -> row | null
 *   writeLevelResult(row)                        -> void
 *   readEndlessResult(subjectId, key, configId)  -> row | null
 *   writeEndlessResult(row)                      -> void
 *   listLevelResults(subjectId)         -> row[]
 *   listEndlessResults(subjectId)       -> row[]
 *   selectLevelRows(configId, maxRows)  -> candidate[]
 *   selectEndlessRows(configId, maxRows)-> candidate[]
 *   selectOverallRows(configIds, maxRows) -> candidate[]
 *   readSetting(key, fallback)          -> string
 *   writeSetting(key, value)            -> void
 *   countSubjects()                     -> number
 */

import { inWindow, normalizeRange } from '../../src/core/leaderboard/index.js';

/**
 * Copy a row so callers cannot mutate what is stored.
 *
 * @param {object|null} row Row.
 * @returns {object|null} Copy.
 */
function clone(row) {
  return row ? { ...row } : null;
}

/**
 * Create a store that keeps everything in memory.
 *
 * @param {object} [input] Store input.
 * @param {Map<string, string>} [input.settings] Initial settings.
 * @returns {object} Store.
 */
export function createMemoryStore(input = {}) {
  const subjects = new Map();
  const byToken = new Map();
  const levelResults = new Map();
  const endlessResults = new Map();
  const settings = new Map(Object.entries(input.settings ?? {}));
  let nextId = 1;

  // A record is identified by the player, the board and the version of the board: two versions of
  // the same level are two boards and each keeps its own history.
  const recordKeyOf = (subjectId, key, configId) => `${subjectId}:${key}:${configId}`;

  return {
    /** @param {string} tokenHash Token hash. @returns {object|null} Subject. */
    findSubjectByTokenHash(tokenHash) {
      const id = byToken.get(tokenHash);
      return id ? clone(subjects.get(id)) : null;
    },

    /** @param {{tokenHash: string, name: string, createdAt: number}} record Subject to create. @returns {object} Created subject. */
    createSubject(record) {
      const subject = { id: nextId, name: record.name, createdAt: record.createdAt };
      nextId += 1;
      subjects.set(subject.id, subject);
      byToken.set(record.tokenHash, subject.id);
      return clone(subject);
    },

    /** @param {number} id Subject id. @param {string} name New name. @returns {void} */
    renameSubject(id, name) {
      const subject = subjects.get(id);
      if (subject) subject.name = name;
    },

    /** @param {number} id Subject id. @returns {object|null} Subject. */
    getSubject(id) {
      return clone(subjects.get(id) ?? null);
    },

    /** @param {number} id Subject id. @param {number} updatedAt Timestamp. @returns {void} */
    touchSubject(id, updatedAt) {
      const subject = subjects.get(id);
      if (subject) subject.updatedAt = updatedAt;
    },

    /**
     * Read one stored level result.
     *
     * @param {number} subjectId Subject id.
     * @param {string} levelKey Level key.
     * @param {string} configId Board version.
     * @returns {object|null} Row.
     */
    readLevelResult(subjectId, levelKey, configId) {
      return clone(levelResults.get(recordKeyOf(subjectId, levelKey, configId)) ?? null);
    },

    /** @param {object} row Row to store. @returns {void} */
    writeLevelResult(row) {
      levelResults.set(recordKeyOf(row.subjectId, row.levelKey, row.configId), { ...row });
    },

    /**
     * Read one stored endless result.
     *
     * @param {number} subjectId Subject id.
     * @param {string} presetKey Preset key.
     * @param {string} configId Board version.
     * @returns {object|null} Row.
     */
    readEndlessResult(subjectId, presetKey, configId) {
      return clone(endlessResults.get(recordKeyOf(subjectId, presetKey, configId)) ?? null);
    },

    /** @param {object} row Row to store. @returns {void} */
    writeEndlessResult(row) {
      endlessResults.set(recordKeyOf(row.subjectId, row.presetKey, row.configId), { ...row });
    },

    /** @param {number} subjectId Subject id. @returns {object[]} Rows. */
    listLevelResults(subjectId) {
      return [...levelResults.values()].filter((row) => row.subjectId === subjectId).map(clone);
    },

    /** @param {number} subjectId Subject id. @returns {object[]} Rows. */
    listEndlessResults(subjectId) {
      return [...endlessResults.values()].filter((row) => row.subjectId === subjectId).map(clone);
    },

    /**
     * List the candidate rows of one level board.
     *
     * @param {string} configId Configuration ID of the board version.
     * @param {{from: number|null, to: number|null, maxRows: number}} range Time window and row ceiling.
     * @returns {object[]} Candidates.
     */
    selectLevelRows(configId, range) {
      const window = normalizeRange(range);
      const rows = [];
      for (const row of levelResults.values()) {
        if (row.configId !== configId) continue;
        if (!inWindow(row.achievedAt, window.from, window.to)) continue;
        const subject = subjects.get(row.subjectId);
        if (!subject) continue;
        rows.push({
          subjectId: row.subjectId,
          name: subject.name,
          wastePpm: row.wastePpm,
          wastedAtoms: row.wastedAtoms,
          totalAtoms: row.totalAtoms,
          steps: row.bestSteps,
          achievedAt: row.achievedAt,
        });
        if (rows.length >= window.maxRows) break;
      }
      return rows;
    },

    /**
     * List the candidate rows of one endless board.
     *
     * @param {string} configId Configuration ID of the board version.
     * @param {{from: number|null, to: number|null, maxRows: number}} range Time window and row ceiling.
     * @returns {object[]} Candidates.
     */
    selectEndlessRows(configId, range) {
      const window = normalizeRange(range);
      const rows = [];
      for (const row of endlessResults.values()) {
        if (row.configId !== configId) continue;
        if (!inWindow(row.achievedAt, window.from, window.to)) continue;
        const subject = subjects.get(row.subjectId);
        if (!subject) continue;
        rows.push({
          subjectId: row.subjectId,
          name: subject.name,
          wastePpm: row.wastePpm,
          wastedAtoms: row.wastedAtoms,
          totalAtoms: row.totalAtoms,
          steps: row.bestSteps,
          familyX: row.familyX,
          achievedAt: row.achievedAt,
        });
        if (rows.length >= window.maxRows) break;
      }
      return rows;
    },

    /**
     * Summarise every subject over a set of level boards.
     *
     * @param {string[]} configIds Configuration IDs of the boards counted.
     * @param {number} maxRows Upper bound on the rows returned.
     * @returns {object[]} One row per subject.
     */
    selectOverallRows(configIds, maxRows) {
      const wanted = new Set(configIds);
      const summary = new Map();
      for (const row of levelResults.values()) {
        if (!wanted.has(row.configId)) continue;
        const current = summary.get(row.subjectId) ?? { cleared: 0, wasteSum: 0, wasteCount: 0, steps: 0 };
        current.cleared += 1;
        current.wasteSum += row.wastePpm;
        current.wasteCount += 1;
        current.steps += row.bestSteps;
        summary.set(row.subjectId, current);
      }
      const rows = [];
      for (const [subjectId, current] of summary) {
        const subject = subjects.get(subjectId);
        if (!subject) continue;
        rows.push({
          subjectId,
          name: subject.name,
          cleared: current.cleared,
          wasteSum: current.wasteSum,
          wasteCount: current.wasteCount,
          steps: current.steps,
        });
        if (rows.length >= maxRows) break;
      }
      return rows;
    },

    /** @param {string} key Setting key. @param {string} fallback Default. @returns {string} Value. */
    readSetting(key, fallback) {
      return settings.has(key) ? settings.get(key) : fallback;
    },

    /** @param {string} key Setting key. @param {string} value Value. @returns {void} */
    writeSetting(key, value) {
      settings.set(key, String(value));
    },

    /** @returns {number} Number of subjects. */
    countSubjects() {
      return subjects.size;
    },
  };
}
