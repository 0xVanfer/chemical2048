/**
 * Result upload.
 *
 * One request carries a batch, and each entry is answered on its own: a batch that contains one
 * unknown level still stores the other nine. The client decides what to retry from the per-entry
 * verdict, and the verdicts are the only place the rules are applied — the whitelist, the shape
 * check, the endless admission depth, and the one write rule the whole leaderboard rests on: a stored
 * result is only ever replaced by a better one.
 *
 * Re-sending a batch is therefore harmless. This matters more than it looks: the client retries the
 * whole local record set after a failure, and a service that appended instead of comparing would fill
 * up with duplicates that look like achievements.
 */

import {
  MAX_ITEMS_PER_UPLOAD,
  REJECT_CODES,
  REPORT_RESULTS,
  boardOf,
  buildResult,
  depthOf,
  isBetterResult,
  validateReport,
} from '../../src/core/leaderboard/index.js';

// The batch size is shared with the client, which splits its upload to fit it: a limit only the
// service knew about would reject a batch the client could have sent in two parts.
export { MAX_ITEMS_PER_UPLOAD };

/**
 * Build a rejection verdict for one entry.
 *
 * @param {string} key Board key the entry claimed.
 * @param {string} code Rejection code.
 * @param {string} reason Human readable reason.
 * @returns {object} Verdict.
 */
function reject(key, code, reason) {
  return { key, status: REPORT_RESULTS.REJECTED, code, reason };
}

/**
 * Check and store one reported result.
 *
 * @param {object} input Input.
 * @param {object} input.store Store.
 * @param {{id: number}} input.subject Uploading subject.
 * @param {string} input.kind Board kind.
 * @param {object} input.item Reported result.
 * @param {number} input.now Current timestamp.
 * @returns {Promise<object>} Verdict.
 */
async function acceptOne(input) {
  const { store, subject, kind, item, now } = input;
  const key = String(item?.key ?? '');
  const board = boardOf(kind, key);
  if (!board) return reject(key, REJECT_CODES.UNKNOWN_LEVEL, '这一关不在榜单里');
  // The board is keyed by its configuration ID: the same level with different parameters is a
  // different board, and a result played on one version must not land on the other.
  if (String(item?.configId ?? '') !== board.configId) {
    return reject(key, REJECT_CODES.CONFIG_MISMATCH, '配置 ID 与这一关的当前版本不符');
  }
  const verdict = validateReport(item, now);
  if (!verdict.ok) return reject(key, verdict.code, verdict.reason);
  const depth = depthOf(item);
  if (kind === 'endless' && depth < board.thresholdX) {
    return reject(
      key,
      REJECT_CODES.BELOW_THRESHOLD,
      `无尽榜只收录合成到第 ${board.thresholdX} 级糖（${board.thresholdFormula}）及以上的成绩`,
    );
  }

  const result = buildResult(item);
  const stored = kind === 'level'
    ? await store.readLevelResult(subject.id, key, board.configId)
    : await store.readEndlessResult(subject.id, key, board.configId);
  const current = stored ? { wastePpm: stored.wastePpm, steps: stored.bestSteps } : null;
  if (!isBetterResult(result, current)) {
    return { key, status: REPORT_RESULTS.IGNORED, code: null, reason: '不比已存成绩更好' };
  }

  const common = {
    subjectId: subject.id,
    configId: board.configId,
    wastePpm: result.wastePpm,
    wastedAtoms: result.wasted,
    totalAtoms: result.total,
    bestSteps: result.steps,
    achievedAt: result.achievedAt,
    updatedAt: now,
  };
  if (kind === 'level') await store.writeLevelResult({ ...common, levelKey: key });
  else await store.writeEndlessResult({ ...common, presetKey: key, familyX: depth });
  return { key, status: REPORT_RESULTS.ACCEPTED, code: null, reason: '' };
}

/**
 * Count the verdicts of one batch.
 *
 * @param {object[]} verdicts Verdicts.
 * @returns {{accepted: number, ignored: number, rejected: number}} Counts.
 */
function summarize(verdicts) {
  return {
    accepted: verdicts.filter((verdict) => verdict.status === REPORT_RESULTS.ACCEPTED).length,
    ignored: verdicts.filter((verdict) => verdict.status === REPORT_RESULTS.IGNORED).length,
    rejected: verdicts.filter((verdict) => verdict.status === REPORT_RESULTS.REJECTED).length,
  };
}

/**
 * Handle one upload batch.
 *
 * @param {object} input Input.
 * @param {object} input.store Store.
 * @param {{id: number}} input.subject Uploading subject.
 * @param {object} input.body Request body.
 * @param {number} input.now Current timestamp.
 * @returns {Promise<{status: number, body: object}>} Response.
 */
export async function handleProgress(input) {
  const { store, subject, now } = input;
  const levels = Array.isArray(input.body?.levels) ? input.body.levels : [];
  const endless = Array.isArray(input.body?.endless) ? input.body.endless : [];
  const total = levels.length + endless.length;
  if (total === 0) {
    return { status: 200, body: { levels: [], endless: [], summary: summarize([]) } };
  }
  if (total > MAX_ITEMS_PER_UPLOAD) {
    return {
      status: 400,
      body: { error: `一次最多上传 ${MAX_ITEMS_PER_UPLOAD} 条成绩，本次 ${total} 条` },
    };
  }

  const verdicts = { levels: [], endless: [] };
  for (const item of levels) {
    verdicts.levels.push(await acceptOne({ store, subject, kind: 'level', item, now }));
  }
  for (const item of endless) {
    verdicts.endless.push(await acceptOne({ store, subject, kind: 'endless', item, now }));
  }
  await store.touchSubject(subject.id, now);
  return {
    status: 200,
    body: { ...verdicts, summary: summarize([...verdicts.levels, ...verdicts.endless]) },
  };
}
