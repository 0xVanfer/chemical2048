/**
 * D1 leaderboard store.
 *
 * The same contract as the in-memory store, expressed in SQL. Only the questions that need the
 * database are asked here: which rows belong to a board, and what a player has stored. The order, the
 * shared ranks and the page are computed by the shared core, so this file contains no ranking logic
 * and no rule about what is better than what — two copies of that rule would eventually disagree, and
 * the disagreement would be silent.
 *
 * Every select that can grow with the number of players is bounded by `maxRows`, which comes from the
 * settings table: a board is a community board, and reading it is a request that has to finish.
 */

import { normalizeRange } from '../../src/core/leaderboard/index.js';

/**
 * Create a store backed by a D1 database.
 *
 * @param {object} db D1 database binding.
 * @returns {object} Store.
 */
export function createD1Store(db) {
  return {
    /**
     * Find a subject by the hash of its token.
     *
     * @param {string} tokenHash Token hash.
     * @returns {Promise<object|null>} Subject.
     */
    async findSubjectByTokenHash(tokenHash) {
      const row = await db
        .prepare('SELECT id, display_name AS name, created_at AS createdAt FROM subjects WHERE token_hash = ?')
        .bind(tokenHash)
        .first();
      return row ?? null;
    },

    /**
     * Create a subject.
     *
     * @param {{tokenHash: string, name: string, createdAt: number}} record Subject to create.
     * @returns {Promise<object>} Created subject.
     */
    async createSubject(record) {
      const result = await db
        .prepare('INSERT INTO subjects (token_hash, display_name, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .bind(record.tokenHash, record.name, record.createdAt, record.createdAt)
        .run();
      const id = Number(result.meta?.last_row_id ?? result.meta?.lastRowId ?? 0);
      return { id, name: record.name, createdAt: record.createdAt };
    },

    /**
     * Rename a subject.
     *
     * @param {number} id Subject id.
     * @param {string} name New name.
     * @param {number} updatedAt Timestamp.
     * @returns {Promise<void>} Resolves when written.
     */
    async renameSubject(id, name, updatedAt) {
      await db
        .prepare('UPDATE subjects SET display_name = ?, updated_at = ? WHERE id = ?')
        .bind(name, updatedAt, id)
        .run();
    },

    /**
     * Read a subject.
     *
     * @param {number} id Subject id.
     * @returns {Promise<object|null>} Subject.
     */
    async getSubject(id) {
      const row = await db
        .prepare('SELECT id, display_name AS name, created_at AS createdAt FROM subjects WHERE id = ?')
        .bind(id)
        .first();
      return row ?? null;
    },

    /**
     * Record that a subject was seen.
     *
     * @param {number} id Subject id.
     * @param {number} updatedAt Timestamp.
     * @returns {Promise<void>} Resolves when written.
     */
    async touchSubject(id, updatedAt) {
      await db.prepare('UPDATE subjects SET updated_at = ? WHERE id = ?').bind(updatedAt, id).run();
    },

    /**
     * Read one stored level result.
     *
     * @param {number} subjectId Subject id.
     * @param {string} levelKey Level key.
     * @param {string} configId Board version.
     * @returns {Promise<object|null>} Row.
     */
    async readLevelResult(subjectId, levelKey, configId) {
      const row = await db
        .prepare(`SELECT subject_id AS subjectId, level_key AS levelKey, config_id AS configId,
                         waste_ppm AS wastePpm, wasted_atoms AS wastedAtoms, total_atoms AS totalAtoms,
                         best_steps AS bestSteps, achieved_at AS achievedAt, updated_at AS updatedAt
                  FROM level_results WHERE subject_id = ? AND level_key = ? AND config_id = ?`)
        .bind(subjectId, levelKey, configId)
        .first();
      return row ?? null;
    },

    /**
     * Write a level result.
     *
     * @param {object} row Row to store.
     * @returns {Promise<void>} Resolves when written.
     */
    async writeLevelResult(row) {
      await db
        .prepare(`INSERT INTO level_results
                    (subject_id, level_key, config_id, waste_ppm, wasted_atoms, total_atoms, best_steps, achieved_at, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT (subject_id, level_key, config_id) DO UPDATE SET
                    waste_ppm = excluded.waste_ppm,
                    wasted_atoms = excluded.wasted_atoms,
                    total_atoms = excluded.total_atoms,
                    best_steps = excluded.best_steps,
                    achieved_at = excluded.achieved_at,
                    updated_at = excluded.updated_at`)
        .bind(
          row.subjectId, row.levelKey, row.configId, row.wastePpm, row.wastedAtoms,
          row.totalAtoms, row.bestSteps, row.achievedAt, row.updatedAt,
        )
        .run();
    },

    /**
     * Read one stored endless result.
     *
     * @param {number} subjectId Subject id.
     * @param {string} presetKey Preset key.
     * @param {string} configId Board version.
     * @returns {Promise<object|null>} Row.
     */
    async readEndlessResult(subjectId, presetKey, configId) {
      const row = await db
        .prepare(`SELECT subject_id AS subjectId, preset_key AS presetKey, config_id AS configId,
                         family_x AS familyX, waste_ppm AS wastePpm, wasted_atoms AS wastedAtoms,
                         total_atoms AS totalAtoms, best_steps AS bestSteps, achieved_at AS achievedAt,
                         updated_at AS updatedAt
                  FROM endless_results WHERE subject_id = ? AND preset_key = ? AND config_id = ?`)
        .bind(subjectId, presetKey, configId)
        .first();
      return row ?? null;
    },

    /**
     * Write an endless result.
     *
     * @param {object} row Row to store.
     * @returns {Promise<void>} Resolves when written.
     */
    async writeEndlessResult(row) {
      await db
        .prepare(`INSERT INTO endless_results
                    (subject_id, preset_key, config_id, family_x, waste_ppm, wasted_atoms, total_atoms, best_steps, achieved_at, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT (subject_id, preset_key, config_id) DO UPDATE SET
                    family_x = excluded.family_x,
                    waste_ppm = excluded.waste_ppm,
                    wasted_atoms = excluded.wasted_atoms,
                    total_atoms = excluded.total_atoms,
                    best_steps = excluded.best_steps,
                    achieved_at = excluded.achieved_at,
                    updated_at = excluded.updated_at`)
        .bind(
          row.subjectId, row.presetKey, row.configId, row.familyX, row.wastePpm, row.wastedAtoms,
          row.totalAtoms, row.bestSteps, row.achievedAt, row.updatedAt,
        )
        .run();
    },

    /**
     * List every stored level result of a subject.
     *
     * @param {number} subjectId Subject id.
     * @returns {Promise<object[]>} Rows.
     */
    async listLevelResults(subjectId) {
      const { results } = await db
        .prepare(`SELECT level_key AS levelKey, config_id AS configId, waste_ppm AS wastePpm,
                         wasted_atoms AS wastedAtoms, total_atoms AS totalAtoms, best_steps AS bestSteps,
                         achieved_at AS achievedAt
                  FROM level_results WHERE subject_id = ?`)
        .bind(subjectId)
        .all();
      return results ?? [];
    },

    /**
     * List every stored endless result of a subject.
     *
     * @param {number} subjectId Subject id.
     * @returns {Promise<object[]>} Rows.
     */
    async listEndlessResults(subjectId) {
      const { results } = await db
        .prepare(`SELECT preset_key AS presetKey, config_id AS configId, family_x AS familyX,
                         waste_ppm AS wastePpm, wasted_atoms AS wastedAtoms, total_atoms AS totalAtoms,
                         best_steps AS bestSteps, achieved_at AS achievedAt
                  FROM endless_results WHERE subject_id = ?`)
        .bind(subjectId)
        .all();
      return results ?? [];
    },

    /**
     * List the candidate rows of one level board.
     *
     * @param {string} configId Configuration ID of the board version.
     * @param {{from: number|null, to: number|null, maxRows: number}} range Time window and row ceiling.
     * @returns {Promise<object[]>} Candidates.
     */
    async selectLevelRows(configId, range) {
      const window = normalizeRange(range);
      const clauses = ['r.config_id = ?'];
      const params = [configId];
      if (window.from !== null) {
        clauses.push('r.achieved_at >= ?');
        params.push(window.from);
      }
      if (window.to !== null) {
        clauses.push('r.achieved_at <= ?');
        params.push(window.to);
      }
      const { results } = await db
        .prepare(`SELECT r.subject_id AS subjectId, s.display_name AS name, r.waste_ppm AS wastePpm,
                         r.wasted_atoms AS wastedAtoms, r.total_atoms AS totalAtoms,
                         r.best_steps AS steps, r.achieved_at AS achievedAt
                  FROM level_results r JOIN subjects s ON s.id = r.subject_id
                  WHERE ${clauses.join(' AND ')}
                  LIMIT ?`)
        .bind(...params, window.maxRows)
        .all();
      return results ?? [];
    },

    /**
     * List the candidate rows of one endless board.
     *
     * @param {string} configId Configuration ID of the board version.
     * @param {{from: number|null, to: number|null, maxRows: number}} range Time window and row ceiling.
     * @returns {Promise<object[]>} Candidates.
     */
    async selectEndlessRows(configId, range) {
      const window = normalizeRange(range);
      const clauses = ['r.config_id = ?'];
      const params = [configId];
      if (window.from !== null) {
        clauses.push('r.achieved_at >= ?');
        params.push(window.from);
      }
      if (window.to !== null) {
        clauses.push('r.achieved_at <= ?');
        params.push(window.to);
      }
      const { results } = await db
        .prepare(`SELECT r.subject_id AS subjectId, s.display_name AS name, r.waste_ppm AS wastePpm,
                         r.wasted_atoms AS wastedAtoms, r.total_atoms AS totalAtoms,
                         r.best_steps AS steps, r.family_x AS familyX, r.achieved_at AS achievedAt
                  FROM endless_results r JOIN subjects s ON s.id = r.subject_id
                  WHERE ${clauses.join(' AND ')}
                  LIMIT ?`)
        .bind(...params, window.maxRows)
        .all();
      return results ?? [];
    },

    /**
     * Summarise every subject over a set of level boards.
     *
     * @param {string[]} configIds Configuration IDs of the boards counted.
     * @param {number} maxRows Upper bound on the rows returned.
     * @returns {Promise<object[]>} One row per subject.
     */
    async selectOverallRows(configIds, maxRows) {
      if (configIds.length === 0) return [];
      const placeholders = configIds.map(() => '?').join(', ');
      const { results } = await db
        .prepare(`SELECT r.subject_id AS subjectId, s.display_name AS name,
                         COUNT(*) AS cleared, SUM(r.waste_ppm) AS wasteSum,
                         COUNT(*) AS wasteCount, SUM(r.best_steps) AS steps
                  FROM level_results r JOIN subjects s ON s.id = r.subject_id
                  WHERE r.config_id IN (${placeholders})
                  GROUP BY r.subject_id
                  LIMIT ?`)
        .bind(...configIds, maxRows)
        .all();
      return results ?? [];
    },

    /**
     * Read a setting.
     *
     * @param {string} key Setting key.
     * @param {string} fallback Default value.
     * @returns {Promise<string>} Value.
     */
    async readSetting(key, fallback) {
      const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
      return row?.value ?? fallback;
    },

    /**
     * Write a setting.
     *
     * @param {string} key Setting key.
     * @param {string} value Value.
     * @returns {Promise<void>} Resolves when written.
     */
    async writeSetting(key, value) {
      await db
        .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
        .bind(key, String(value))
        .run();
    },

    /**
     * Count the subjects.
     *
     * @returns {Promise<number>} Number of subjects.
     */
    async countSubjects() {
      const row = await db.prepare('SELECT COUNT(*) AS total FROM subjects').first();
      return Number(row?.total ?? 0);
    },
  };
}
