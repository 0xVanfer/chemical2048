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
import { readLevelRecords, STORAGE_KEYS, writeLevelRecord } from '../../src/ui/storage.js';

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

test('损坏的记录被忽略而不是抛错', () => {
  environment.window.localStorage.setItem(STORAGE_KEYS.RECORDS_KEY, '{"a":{"steps":"many"},"b":{"steps":7}}');
  assert.deepEqual(readLevelRecords(), { b: { steps: 7, clearedAt: '' } });

  environment.window.localStorage.setItem(STORAGE_KEYS.RECORDS_KEY, 'not json');
  assert.deepEqual(readLevelRecords(), {});

  environment.window.localStorage.setItem(STORAGE_KEYS.RECORDS_KEY, '[1,2,3]');
  assert.deepEqual(readLevelRecords(), {});
});
