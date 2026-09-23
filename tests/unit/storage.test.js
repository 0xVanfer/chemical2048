/**
 * Local storage tests.
 *
 * What the game stores outside a configuration is what a player owns: the results of the levels and
 * the endless boards, the identity the leaderboard uploads under, and the marker left behind when an
 * upload fails. The records are the authority — uploading only copies them — so the rules that decide
 * which result is kept have to be the same ones the service applies, and a damaged entry has to be
 * ignored rather than crash a page that is only trying to show a menu.
 */

import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

import { installDomShim } from '../support/dom-shim.js';
import {
  clearPending,
  clearSnapshot,
  loadSnapshot,
  readEndlessRecords,
  readIdentity,
  readLevelRecords,
  readPending,
  readPrefs,
  saveSnapshot,
  STORAGE_KEYS,
  writeEndlessRecord,
  writeIdentity,
  writeLevelRecord,
  writePending,
  writePref,
} from '../../src/ui/storage.js';

let environment = null;

beforeEach(() => {
  environment?.restore();
  environment = installDomShim();
});

after(() => {
  environment?.restore();
});

/**
 * Build a level result.
 *
 * @param {number} steps Steps.
 * @param {number} wasted Wasted atoms.
 * @param {number} total Atoms in play.
 * @param {string} [configId] Configuration ID.
 * @returns {object} Result.
 */
function level(steps, wasted, total, configId = 'CHO-4-board') {
  return { steps, wasted, total, configId };
}

test('没有记录时返回空表', () => {
  assert.deepEqual(readLevelRecords(), {});
  assert.deepEqual(readEndlessRecords(), {});
  assert.equal(readIdentity(), null);
  assert.equal(readPending(), null);
});

test('第一次通关写入整份成绩', () => {
  const outcome = writeLevelRecord('finiteIntro', level(40, 6, 96));
  assert.equal(outcome.improved, true);
  const records = readLevelRecords();
  assert.equal(records.finiteIntro.steps, 40);
  assert.equal(records.finiteIntro.wasted, 6);
  assert.equal(records.finiteIntro.total, 96);
  assert.equal(records.finiteIntro.configId, 'CHO-4-board');
  assert.ok(records.finiteIntro.clearedAt, '记录应当带上时间');
});

test('浪费更少的成绩覆盖，浪费更多的不会', () => {
  writeLevelRecord('finiteIntro', level(40, 6, 96));
  const better = writeLevelRecord('finiteIntro', level(52, 2, 96));
  assert.equal(better.improved, true, '浪费减半比步数少更值得记');
  assert.equal(readLevelRecords().finiteIntro.steps, 52);

  const worse = writeLevelRecord('finiteIntro', level(20, 9, 96));
  assert.equal(worse.improved, false);
  assert.equal(readLevelRecords().finiteIntro.wasted, 2, '更差的一次不该改写记录');
  assert.equal(readLevelRecords().finiteIntro.steps, 52);
});

test('浪费相同才比步数，两个数都相同则不改写', () => {
  writeLevelRecord('finiteIntro', level(40, 6, 96));
  const fewerSteps = writeLevelRecord('finiteIntro', level(35, 6, 96));
  assert.equal(fewerSteps.improved, true, '浪费相同、步数更少算更好');
  assert.equal(readLevelRecords().finiteIntro.steps, 35);

  const timeBefore = readLevelRecords().finiteIntro.clearedAt;
  const same = writeLevelRecord('finiteIntro', level(35, 6, 96));
  assert.equal(same.improved, false, '两个数完全一致不算更好');
  assert.equal(readLevelRecords().finiteIntro.clearedAt, timeBefore, '并列不该改写达成时间');
});

test('各关的记录互不影响', () => {
  writeLevelRecord('finiteIntro', level(12, 0, 48));
  writeLevelRecord('finiteStandard', level(300, 12, 480));
  const records = readLevelRecords();
  assert.equal(records.finiteIntro.steps, 12);
  assert.equal(records.finiteStandard.steps, 300);
  assert.deepEqual(Object.keys(records).sort(), ['finiteIntro', 'finiteStandard']);
});

test('没有配置 ID 的记录不会被采纳', () => {
  // A result whose board version is unknown cannot be placed on a board at all, and guessing the
  // version would put it somewhere it does not belong.
  writeLevelRecord('finiteIntro', { steps: 12, wasted: 0, total: 48, configId: '' });
  assert.deepEqual(readLevelRecords(), {});
});

test('无尽成绩记住深度，并按同一套规则保留更优的', () => {
  const first = writeEndlessRecord('standard', {
    familyX: 48, steps: 300, wasted: 20, total: 240, configId: 'CHO-4-endless',
  });
  assert.equal(first.improved, true);
  assert.equal(readEndlessRecords().standard.familyX, 48);

  writeEndlessRecord('standard', {
    familyX: 60, steps: 400, wasted: 30, total: 240, configId: 'CHO-4-endless',
  });
  assert.equal(readEndlessRecords().standard.familyX, 48, '更浪费的一次不该覆盖');
  assert.equal(readEndlessRecords().standard.steps, 300);

  writeEndlessRecord('standard', {
    familyX: 52, steps: 280, wasted: 12, total: 240, configId: 'CHO-4-endless',
  });
  const records = readEndlessRecords();
  assert.equal(records.standard.wasted, 12);
  assert.equal(records.standard.familyX, 52, '深度跟着这一份成绩走');
});

test('身份可以写入、读出，非法令牌被拒', () => {
  const token = 'a'.repeat(64);
  assert.equal(writeIdentity({ token, name: '玩家 test' }), true);
  assert.deepEqual(readIdentity(), { token, name: '玩家 test', registeredAt: 0 });

  assert.equal(writeIdentity({ token: 'short', name: 'x' }), false);
  environment.window.localStorage.setItem(STORAGE_KEYS.IDENTITY_KEY, '{"token":"nope"}');
  assert.equal(readIdentity(), null, '损坏的身份当作没有身份');
});

test('待传标记可以写入、读出与清除', () => {
  assert.equal(readPending(), null);
  writePending('连不上榜单服务');
  const pending = readPending();
  assert.equal(pending.reason, '连不上榜单服务');
  assert.ok(pending.at > 0);
  clearPending();
  assert.equal(readPending(), null);
});

test('每一份配置各自保留自己的对局', () => {
  saveSnapshot({ configId: 'CHO-A', state: { cells: [1], step: 3 } });
  saveSnapshot({ configId: 'CHO-B', state: { cells: [2], step: 7 } });
  assert.equal(loadSnapshot('CHO-A').state.step, 3, '看过另一局之后原来那一局必须还在');
  assert.equal(loadSnapshot('CHO-B').state.step, 7);
  assert.equal(loadSnapshot('CHO-C'), null, '没有存过的配置没有对局');

  // Clearing one round leaves the other alone
  clearSnapshot('CHO-A');
  assert.equal(loadSnapshot('CHO-A'), null);
  assert.equal(loadSnapshot('CHO-B').state.step, 7);

  // Without an ID every round is cleared
  clearSnapshot();
  assert.equal(loadSnapshot('CHO-B'), null);
});

test('保留的对局数量有上限，最久没玩过的先丢', () => {
  for (const id of ['A', 'B', 'C', 'D', 'E']) {
    saveSnapshot({ configId: id, state: { cells: [], step: 1 } });
  }
  const kept = ['A', 'B', 'C', 'D', 'E'].filter((id) => loadSnapshot(id) !== null);
  assert.equal(kept.length, 4, `最多保留四份对局，实际 ${kept.join('、')}`);
  assert.equal(kept.includes('A'), false, '最早的一份应当被丢掉');
  assert.ok(kept.includes('E'), '最近的一份必须保留');
});

test('没有 configId 的对局不会被写入', () => {
  assert.equal(saveSnapshot({ state: { cells: [] } }), false);
  assert.equal(loadSnapshot(''), null);
});

test('界面偏好与配置存档分开存放', () => {
  assert.deepEqual(readPrefs(), {});
  writePref('tileLesson', 'dismissed');
  assert.deepEqual(readPrefs(), { tileLesson: 'dismissed' });
  writePref('other', 2);
  assert.equal(readPrefs().tileLesson, 'dismissed', '写一项不得丢掉另一项');
  assert.equal(readPrefs().other, 2);
  assert.equal(
    environment.window.localStorage.getItem(STORAGE_KEYS.CONFIG_KEY),
    null,
    '界面偏好不得写进配置存档',
  );
});

test('损坏的记录被忽略而不是抛错', () => {
  environment.window.localStorage.setItem(
    STORAGE_KEYS.RECORDS_KEY,
    '{"a":{"steps":"many"},"b":{"steps":7,"wasted":1,"total":40,"configId":"CHO-B","clearedAt":"2026-09-23T00:00:00.000Z"}}',
  );
  const records = readLevelRecords();
  assert.deepEqual(Object.keys(records), ['b']);
  assert.equal(records.b.steps, 7);

  // An entry from before the records carried a waste ratio has no configuration ID either, so it is
  // dropped: a result that cannot be ranked is not a record.
  environment.window.localStorage.setItem(
    STORAGE_KEYS.RECORDS_KEY,
    '{"b":{"steps":7,"clearedAt":"2026-09-23T00:00:00.000Z"}}',
  );
  assert.deepEqual(readLevelRecords(), {});

  // A ratio that is larger than its denominator is not a result either.
  environment.window.localStorage.setItem(
    STORAGE_KEYS.RECORDS_KEY,
    '{"b":{"steps":7,"wasted":40,"total":40,"configId":"CHO-B"}}',
  );
  assert.equal(readLevelRecords().b.wasted, 40, '浪费等于总量是合法的（全部消失）');
  environment.window.localStorage.setItem(
    STORAGE_KEYS.RECORDS_KEY,
    '{"b":{"steps":7,"wasted":41,"total":40,"configId":"CHO-B"}}',
  );
  assert.deepEqual(readLevelRecords(), {});

  environment.window.localStorage.setItem(STORAGE_KEYS.RECORDS_KEY, 'not json');
  assert.deepEqual(readLevelRecords(), {});

  environment.window.localStorage.setItem(STORAGE_KEYS.RECORDS_KEY, '[1,2,3]');
  assert.deepEqual(readLevelRecords(), {});
});

test('损坏的对局与偏好被忽略而不是抛错', () => {
  environment.window.localStorage.setItem(STORAGE_KEYS.SNAPSHOT_KEY, 'not json');
  assert.equal(loadSnapshot('CHO-A'), null);
  environment.window.localStorage.setItem(STORAGE_KEYS.SNAPSHOT_KEY, '[1,2,3]');
  assert.equal(loadSnapshot('CHO-A'), null);
  environment.window.localStorage.setItem(STORAGE_KEYS.PREFS_KEY, '[1,2,3]');
  assert.deepEqual(readPrefs(), {});
});
