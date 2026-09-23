/**
 * Leaderboard core tests.
 *
 * The rules here are the ones both sides of the wire obey: which board a result belongs to, what
 * makes one result better than another, and when two results are equal. They are asserted against the
 * real presets, because the whitelist is the preset table — a board that drifted away from it would
 * admit results for a configuration the game does not ship.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BOARD_KINDS,
  ENDLESS_THRESHOLD_X,
  REJECT_CODES,
  FIRST_BOARD_VERSION,
  boardByConfigId,
  boardOf,
  buildResult,
  compareOverall,
  compareResults,
  depthOf,
  formatWasteRatio,
  hasBoard,
  isBetterResult,
  listBoards,
  listBoardsOfKind,
  normalizeRange,
  rankOfOverall,
  rankOfResult,
  rankOverall,
  rankResults,
  validateReport,
  wastePpm,
} from '../../src/core/leaderboard/index.js';
import { listPresets, presetId } from '../../src/core/config/index.js';

test('浪费率以百万分比表示，且是纯函数', () => {
  assert.equal(wastePpm(0, 72), 0);
  assert.equal(wastePpm(72, 72), 1000000);
  assert.equal(wastePpm(4, 72), 55556);
  // Rounding is half up on integers: the same two counts always produce the same ratio.
  assert.equal(wastePpm(1, 8), 125000);
  assert.equal(wastePpm(1, 3), 333333);
  assert.equal(wastePpm(2, 3), 666667);
  // A round that never placed an atom has nothing to waste.
  assert.equal(wastePpm(0, 0), 0);
  assert.equal(wastePpm(5, 0), 0);
  // Negative and non numeric input is clamped rather than propagated.
  assert.equal(wastePpm(-3, 10), 0);
  assert.equal(wastePpm('many', 10), 0);
});

test('比较先看浪费率，再看步数', () => {
  const clean = buildResult({ wasted: 0, total: 100, steps: 40 });
  const dirty = buildResult({ wasted: 10, total: 100, steps: 10 });
  assert.equal(compareResults(clean, dirty), -1, '浪费更少者靠前，即使步数更多');
  assert.equal(compareResults(dirty, clean), 1);
  assert.equal(isBetterResult(dirty, clean), false);
  assert.equal(isBetterResult(clean, dirty), true);

  const sameWasteFewerSteps = buildResult({ wasted: 5, total: 100, steps: 20 });
  const sameWasteMoreSteps = buildResult({ wasted: 5, total: 100, steps: 30 });
  assert.equal(compareResults(sameWasteFewerSteps, sameWasteMoreSteps), -1);
  assert.equal(isBetterResult(sameWasteMoreSteps, sameWasteFewerSteps), false);
});

test('两个数完全一致才并列，并列后名次跳号', () => {
  const rows = [
    { wastePpm: 1000, steps: 5 },
    { wastePpm: 1000, steps: 5 },
    { wastePpm: 1000, steps: 6 },
    { wastePpm: 2000, steps: 1 },
  ];
  assert.deepEqual(rankResults(rows).map((row) => row.rank), [1, 1, 3, 4]);

  // A result that is not on the page is ranked by counting what is strictly better than it.
  assert.equal(rankOfResult(rows, { wastePpm: 1000, steps: 5 }), 1);
  assert.equal(rankOfResult(rows, { wastePpm: 1000, steps: 6 }), 3);
  assert.equal(rankOfResult(rows, { wastePpm: 9999, steps: 99 }), 5);
  // Nothing beats a result that is already the best, so it shares the top rank.
  assert.equal(rankOfResult(rows, { wastePpm: 500, steps: 1 }), 1);
});

test('第一次写入即视为更好，之后只接受更优值', () => {
  assert.equal(isBetterResult({ wastePpm: 1, steps: 1 }, null), true);
  assert.equal(isBetterResult({ wastePpm: 1, steps: 1 }, { wastePpm: 1, steps: 1 }), false);
});

test('浪费率按百分比显示，去掉多余的零', () => {
  assert.equal(formatWasteRatio(0), '0%');
  assert.equal(formatWasteRatio(55556), '5.56%');
  assert.equal(formatWasteRatio(125000), '12.5%');
  assert.equal(formatWasteRatio(1000000), '100%');
  assert.equal(formatWasteRatio(-5), '0%');
});

test('形态校验只拦明显不成立的成绩', () => {
  const now = 1790000000000;
  const good = { wasted: 4, total: 72, steps: 14, achievedAt: now - 1000 };
  assert.equal(validateReport(good, now).ok, true);

  // Zero waste is the best possible result, not a broken one.
  assert.equal(validateReport({ ...good, wasted: 0 }, now).ok, true);

  const cases = [
    [{ ...good, wasted: -1 }, '浪费原子数不能是负数'],
    [{ ...good, wasted: 100 }, '浪费不能超过总原子数'],
    [{ ...good, total: -1 }, '总原子数不能是负数'],
    [{ ...good, steps: 0 }, '步数必须至少为 1'],
    [{ ...good, steps: 1.5 }, '步数必须是整数'],
    [{ ...good, achievedAt: 0 }, '达成时间不能缺失'],
    [{ ...good, achievedAt: now + 7200000 }, '达成时间不能是未来'],
  ];
  for (const [report, why] of cases) {
    const verdict = validateReport(report, now);
    assert.equal(verdict.ok, false, why);
    assert.equal(verdict.code, REJECT_CODES.IMPLAUSIBLE);
  }
  // A clock that runs a few minutes ahead is normal.
  assert.equal(validateReport({ ...good, achievedAt: now + 60000 }, now).ok, true);
});

test('结果统一由原始原子数构造', () => {
  const result = buildResult({ wasted: 4, total: 72, steps: 14, achievedAt: 123 });
  assert.deepEqual(result, { wastePpm: 55556, wasted: 4, total: 72, steps: 14, achievedAt: 123 });
  assert.equal(depthOf({ familyX: 48 }), 48);
  assert.equal(depthOf({ familyX: 'x' }), 0);
});

test('总榜先看通关数，再看平均浪费，最后看步数和', () => {
  const moreCleared = { cleared: 5, wasteSum: 500000, wasteCount: 5, steps: 900 };
  const fewerCleared = { cleared: 4, wasteSum: 0, wasteCount: 4, steps: 10 };
  assert.equal(compareOverall(moreCleared, fewerCleared), -1, '通关更多者靠前');

  const cleaner = { cleared: 4, wasteSum: 100, wasteCount: 4, steps: 900 };
  const dirtier = { cleared: 4, wasteSum: 400, wasteCount: 4, steps: 100 };
  assert.equal(compareOverall(cleaner, dirtier), -1, '平均浪费更少者靠前，即使步数更多');

  // 10/4 and 15/6 are the same average, and the comparison is exact rather than a rounded one.
  const sameAverage = { cleared: 4, wasteSum: 15, wasteCount: 6, steps: 100 };
  const otherAverage = { cleared: 4, wasteSum: 10, wasteCount: 4, steps: 100 };
  assert.equal(compareOverall(sameAverage, otherAverage), 0, '平均浪费完全一致即并列');
  assert.equal(compareOverall(sameAverage, { ...otherAverage, steps: 90 }), 1, '再比步数和');

  const rows = [
    { cleared: 4, wasteSum: 10, wasteCount: 4, steps: 100 },
    { cleared: 4, wasteSum: 10, wasteCount: 4, steps: 100 },
    { cleared: 3, wasteSum: 0, wasteCount: 3, steps: 5 },
  ];
  assert.deepEqual(rankOverall(rows).map((row) => row.rank), [1, 1, 3]);
  assert.equal(rankOfOverall(rows, { cleared: 4, wasteSum: 10, wasteCount: 4, steps: 100 }), 1);
});

test('时间窗口是闭区间，缺省表示不限', () => {
  const range = normalizeRange({ from: 100, to: 200, maxRows: 50 });
  assert.deepEqual(range, { from: 100, to: 200, maxRows: 50 });
  assert.deepEqual(normalizeRange(), { from: null, to: null, maxRows: 1 });
  assert.deepEqual(normalizeRange({ from: null, to: null, maxRows: 0 }), { from: null, to: null, maxRows: 1 });
});

test('白名单就是内置预设表，关卡与无尽分开', () => {
  const boards = listBoards();
  assert.equal(boards.length, listPresets().length, '每一份内置预设都是一张榜');
  assert.equal(listBoardsOfKind(BOARD_KINDS.LEVEL).length, 20);
  assert.equal(listBoardsOfKind(BOARD_KINDS.ENDLESS).length, 8);

  const configured = new Set(listPresets().map((preset) => preset.key));
  for (const board of boards) {
    assert.ok(configured.has(board.key), `${board.key} 必须来自预设表`);
    // The board is keyed by the configuration it ranks, and by nothing else: the ID is what a result
    // claims to belong to.
    assert.equal(board.configId, presetId(board.key), `${board.key} 的配置 ID 必须来自预设`);
    assert.match(board.version, /^[0-9a-f]{4}$/, `${board.key} 的版本号必须是 4 位十六进制`);
    assert.ok(board.name.length > 0, `${board.key} 必须有名字`);
  }

  // A level is ranked by the sugar it asks for; an endless board by the sugar it admits.
  for (const board of listBoardsOfKind(BOARD_KINDS.LEVEL)) {
    assert.ok(board.targetX >= 1, `${board.key} 必须有目标深度`);
    assert.match(board.targetFormula, /^C\d+H\d+O\d+$/);
    assert.equal(board.thresholdX, 0);
  }
  for (const board of listBoardsOfKind(BOARD_KINDS.ENDLESS)) {
    assert.equal(board.targetX, 0, '无尽玩法没有目标');
    assert.equal(board.thresholdX, ENDLESS_THRESHOLD_X);
    assert.equal(board.thresholdFormula, `C${ENDLESS_THRESHOLD_X}H${ENDLESS_THRESHOLD_X * 2}O${ENDLESS_THRESHOLD_X}`);
  }
});

test('白名单查得到、也认得配置 ID', () => {
  assert.equal(boardOf('level', 'finite03')?.kind, 'level');
  assert.equal(boardOf('endless', 'standard')?.kind, 'endless');
  assert.equal(boardOf('level', 'standard'), null, '关卡榜里没有无尽预设');
  assert.equal(boardOf('endless', 'finite03'), null);
  assert.equal(boardOf('level', 'nope'), null);
  assert.equal(hasBoard('level', 'finite03'), true);
  assert.equal(hasBoard('level', 'nope'), false);

  const board = boardOf('level', 'finite03');
  assert.equal(boardByConfigId(board.configId)?.key, 'finite03');
  assert.equal(boardByConfigId('CHO-4-not-a-board'), null);
  assert.equal(boardByConfigId(''), null);
});

test('版本号从 0001 起，未登记的关卡就是第一版', () => {
  for (const board of listBoards()) {
    assert.equal(board.version, FIRST_BOARD_VERSION);
  }
});
