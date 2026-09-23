/**
 * Local storage tests.
 *
 * The records of the finite levels are the only thing the game stores that is not a configuration:
 * they are a note to the player about their own best attempt, so the fewest steps have to win no
 * matter what order the results arrive in, and a damaged entry must be ignored rather than crash a
 * page that is only trying to show a menu.
 */

import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

import { installDomShim } from '../support/dom-shim.js';
import {
  clearSnapshot,
  loadSnapshot,
  readLevelRecords,
  readPrefs,
  saveSnapshot,
  STORAGE_KEYS,
  writeLevelRecord,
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

test('没有记录时返回空表', () => {
  assert.deepEqual(readLevelRecords(), {});
});

test('第一次通关写入步数', () => {
  const result = writeLevelRecord('finiteIntro', 40);
  assert.deepEqual(result, { best: 40, improved: true });
  const records = readLevelRecords();
  assert.equal(records.finiteIntro.steps, 40);
  assert.ok(records.finiteIntro.clearedAt, '记录应当带上时间');
});

test('更好的成绩会覆盖，更差的不会', () => {
  writeLevelRecord('finiteIntro', 40);
  const better = writeLevelRecord('finiteIntro', 25);
  assert.deepEqual(better, { best: 25, improved: true });
  assert.equal(readLevelRecords().finiteIntro.steps, 25);

  const worse = writeLevelRecord('finiteIntro', 33);
  assert.deepEqual(worse, { best: 25, improved: false });
  assert.equal(readLevelRecords().finiteIntro.steps, 25, '更差的一次不该改写记录');
});

test('各关的记录互不影响', () => {
  writeLevelRecord('finiteIntro', 12);
  writeLevelRecord('finiteStandard', 300);
  const records = readLevelRecords();
  assert.equal(records.finiteIntro.steps, 12);
  assert.equal(records.finiteStandard.steps, 300);
  assert.deepEqual(Object.keys(records).sort(), ['finiteIntro', 'finiteStandard']);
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
  environment.window.localStorage.setItem(STORAGE_KEYS.RECORDS_KEY, '{"a":{"steps":"many"},"b":{"steps":7}}');
  assert.deepEqual(readLevelRecords(), { b: { steps: 7, clearedAt: '' } });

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
