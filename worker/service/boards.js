/**
 * Reading the boards.
 *
 * Three boards are answered from one shape. A level board and an endless board differ only in which
 * table the rows come from and in the extra depth a reader sees on an endless row; the overall board
 * ranks a summary per player instead. All three rank with the shared comparison, so a change to what
 * "better" means reaches every board at once.
 *
 * Nothing about a result is recomputed here: the service stores the waste ratio it was given in parts
 * per million, and the ranking is a comparison of integers. Two players who wasted exactly as much
 * land on the same rank, which is why the rows carry the raw atom counts as well — a reader can see
 * that the two numbers behind a tie really are the same two numbers.
 */

import {
  boardOf,
  compareOverall,
  compareResults,
  listBoards,
  listBoardsOfKind,
  rankOverall,
  rankOfOverall,
  rankOfResult,
  rankRows,
} from '../../src/core/leaderboard/index.js';
import { buildPage, parseWindow } from './page.js';

/**
 * Present one row of a level or endless board.
 *
 * @param {object} row Ranked row.
 * @returns {object} Wire row.
 */
function presentResultRow(row) {
  return {
    rank: row.rank,
    name: row.name,
    wastePpm: row.wastePpm,
    wastedAtoms: row.wastedAtoms,
    totalAtoms: row.totalAtoms,
    steps: row.steps,
    achievedAt: row.achievedAt,
    ...(row.familyX === undefined ? {} : { familyX: row.familyX }),
  };
}

/**
 * Present one row of the overall board.
 *
 * The average is shown rounded, but it is not what the ranking compares: the ranking compares the sum
 * and the count behind it, so two players whose shown averages collide are still ordered correctly and
 * only share a rank when their averages are really equal.
 *
 * @param {object} row Ranked row.
 * @returns {object} Wire row.
 */
function presentOverallRow(row) {
  const count = Math.max(1, Math.trunc(Number(row.wasteCount) || 1));
  return {
    rank: row.rank,
    name: row.name,
    cleared: row.cleared,
    averageWastePpm: Math.round((Number(row.wasteSum) || 0) / count),
    steps: row.steps,
  };
}

/**
 * Read one page of one board.
 *
 * @param {object} input Input.
 * @param {object} input.store Store.
 * @param {object} input.query Query parameters.
 * @param {object|null} input.subject Viewer, for their own rank.
 * @param {{boardOpen: boolean, pageSize: number, maxRows: number}} input.settings Settings.
 * @returns {Promise<{status: number, body: object}>} Response.
 */
export async function handleBoard(input) {
  const { store, settings } = input;
  if (!settings.boardOpen) return { status: 403, body: { error: '榜单暂未开放' } };

  const window = parseWindow(input.query?.window);
  if (!window) return { status: 400, body: { error: '榜期只能是 all 或 YYYY-MM' } };
  const page = Math.max(1, Math.trunc(Number(input.query?.page) || 1));
  const subjectId = input.subject?.id ?? null;

  if (input.query?.board === 'overall') {
    const configIds = listBoardsOfKind('level').map((board) => board.configId);
    const rows = await store.selectOverallRows(configIds, settings.maxRows);
    const built = buildPage({
      rows,
      compare: compareOverall,
      rank: rankOverall,
      page,
      pageSize: settings.pageSize,
      subjectId,
      present: presentOverallRow,
    });
    return {
      status: 200,
      body: {
        board: 'overall',
        name: '总榜',
        window: window.key,
        levelCount: configIds.length,
        ...built,
      },
    };
  }

  const kind = input.query?.board;
  if (kind !== 'level' && kind !== 'endless') {
    return { status: 400, body: { error: 'board 只能是 level、endless 或 overall' } };
  }
  const board = boardOf(kind, String(input.query?.key ?? ''));
  if (!board) return { status: 404, body: { error: '没有这张榜' } };

  const range = { from: window.from, to: window.to, maxRows: settings.maxRows };
  const rows = kind === 'level'
    ? await store.selectLevelRows(board.configId, range)
    : await store.selectEndlessRows(board.configId, range);
  const built = buildPage({
    rows,
    compare: compareResults,
    rank: rankRows,
    page,
    pageSize: settings.pageSize,
    subjectId,
    present: presentResultRow,
  });
  return {
    status: 200,
    body: {
      board: kind,
      key: board.key,
      name: board.name,
      summary: board.summary,
      version: board.version,
      configId: board.configId,
      window: window.key,
      thresholdX: board.thresholdX,
      thresholdFormula: board.thresholdFormula,
      targetFormula: board.targetFormula,
      // A board that hit the row ceiling is served truncated, and says so, rather than quietly
      // pretending to be complete.
      truncated: rows.length >= settings.maxRows,
      ...built,
    },
  };
}

/**
 * Read this machine's own results and where they stand.
 *
 * Only the results stored for the board's current version are ranked: a result played on a version
 * that has since been changed is still stored and still readable, but it is not on the board that is
 * being shown, and pretending otherwise would put a player somewhere they are not.
 *
 * @param {object} input Input.
 * @param {object} input.store Store.
 * @param {{id: number, name: string}} input.subject Viewer.
 * @param {{boardOpen: boolean, pageSize: number, maxRows: number}} input.settings Settings.
 * @returns {Promise<{status: number, body: object}>} Response.
 */
export async function handleMine(input) {
  const { store, subject, settings } = input;
  const boards = listBoards();
  const byId = new Map(boards.map((board) => [board.configId, board]));
  const range = { from: null, to: null, maxRows: settings.maxRows };

  async function rankLevel(row) {
    const board = byId.get(row.configId);
    if (!board || board.kind !== 'level') return null;
    const rows = await store.selectLevelRows(board.configId, range);
    const result = { wastePpm: row.wastePpm, steps: row.bestSteps };
    return { rank: rankOfResult(rows, result), total: rows.length };
  }

  async function rankEndless(row) {
    const board = byId.get(row.configId);
    if (!board || board.kind !== 'endless') return null;
    const rows = await store.selectEndlessRows(board.configId, range);
    const result = { wastePpm: row.wastePpm, steps: row.bestSteps };
    return { rank: rankOfResult(rows, result), total: rows.length };
  }

  const levels = [];
  for (const row of await store.listLevelResults(subject.id)) {
    const board = byId.get(row.configId);
    const standing = board ? await rankLevel(row) : null;
    levels.push({
      key: row.levelKey,
      name: board?.name ?? row.levelKey,
      version: board?.version ?? '',
      current: Boolean(board),
      wastePpm: row.wastePpm,
      wastedAtoms: row.wastedAtoms,
      totalAtoms: row.totalAtoms,
      steps: row.bestSteps,
      achievedAt: row.achievedAt,
      rank: standing?.rank ?? null,
      total: standing?.total ?? null,
    });
  }

  const endless = [];
  for (const row of await store.listEndlessResults(subject.id)) {
    const board = byId.get(row.configId);
    const standing = board ? await rankEndless(row) : null;
    endless.push({
      key: row.presetKey,
      name: board?.name ?? row.presetKey,
      version: board?.version ?? '',
      current: Boolean(board),
      familyX: row.familyX,
      wastePpm: row.wastePpm,
      wastedAtoms: row.wastedAtoms,
      totalAtoms: row.totalAtoms,
      steps: row.bestSteps,
      achievedAt: row.achievedAt,
      rank: standing?.rank ?? null,
      total: standing?.total ?? null,
    });
  }

  const configIds = boards.filter((board) => board.kind === 'level').map((board) => board.configId);
  const overallRows = await store.selectOverallRows(configIds, settings.maxRows);
  const ownOverall = overallRows.find((row) => row.subjectId === subject.id) ?? null;
  const overall = ownOverall
    ? {
      rank: rankOfOverall(overallRows, ownOverall),
      total: overallRows.length,
      cleared: ownOverall.cleared,
      averageWastePpm: Math.round((Number(ownOverall.wasteSum) || 0) / Math.max(1, ownOverall.wasteCount)),
      steps: ownOverall.steps,
    }
    : null;

  return {
    status: 200,
    body: {
      name: subject.name,
      registered: true,
      levelCount: configIds.length,
      levels,
      endless,
      overall,
    },
  };
}
