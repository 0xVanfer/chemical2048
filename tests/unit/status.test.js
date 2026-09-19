/**
 * Substance status tests.
 *
 * The nine statuses fill the whole two ternary digit value range, the stable whitelist is
 * derived from those statuses rather than written down, and the status policy decides which
 * default a freshly generated substance receives.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  STATUS,
  STATUS_COUNT,
  STATUS_TABLE,
  canBeProductWithStatus,
  canSpawnWithStatus,
  isConditionalStatus,
  isUsableStatus,
  isWhitelisted,
  normalizeStatus,
  statusTicks,
} from '../../src/core/status.js';
import {
  DEFAULT_STATUS_POLICY,
  resolveStatusPolicy,
  defaultStatusFor,
  policyIndexByStatus,
  policyStatusByIndex,
} from '../../src/core/status-policy.js';
import { parseFormulaStrict } from '../../src/core/formula.js';
import { DEFAULT_ELEMENTS } from '../../src/core/elements.js';

test('九种状态覆盖两位三进制的全部取值', () => {
  assert.equal(STATUS_COUNT, 9);
  assert.equal(STATUS_TABLE.length, 9);
  STATUS_TABLE.forEach((entry, index) => {
    assert.equal(entry.code, index, '状态表必须按编码顺序排列');
    assert.ok(isUsableStatus(index));
  });
  assert.equal(normalizeStatus(3), STATUS.UNSTABLE_3);
  assert.equal(normalizeStatus('5'), STATUS.STABLE_UNSTABLE_1);
  assert.equal(normalizeStatus(99), STATUS.STABLE, '越界取值回落到稳定');
  assert.equal(normalizeStatus(-1, STATUS.DISABLED), STATUS.DISABLED);
});

test('稳定白名单由状态动态生成，且只包含稳定与稳定加不稳定', () => {
  assert.equal(isWhitelisted(STATUS.STABLE), true);
  assert.equal(isWhitelisted(STATUS.STABLE_UNSTABLE_1), true);
  assert.equal(isWhitelisted(STATUS.STABLE_UNSTABLE_3), true);
  assert.equal(isWhitelisted(STATUS.STABLE_UNSTABLE_5), true);
  assert.equal(isWhitelisted(STATUS.UNSTABLE_1), false);
  assert.equal(isWhitelisted(STATUS.UNSTABLE_3), false);
  assert.equal(isWhitelisted(STATUS.UNSTABLE_5), false);
  assert.equal(isWhitelisted(STATUS.DISABLED), false);
});

test('生成与产物权限随状态决定', () => {
  assert.equal(canSpawnWithStatus(STATUS.STABLE), true);
  assert.equal(canSpawnWithStatus(STATUS.DISABLED), false);
  assert.equal(canSpawnWithStatus(STATUS.EXPERIMENTAL), false, '实验保留态不自动生成');
  assert.equal(canBeProductWithStatus(STATUS.DISABLED), false);
  assert.equal(canBeProductWithStatus(STATUS.EXPERIMENTAL), true);
});

test('倒计时步数与条件触发标记', () => {
  assert.equal(statusTicks(STATUS.STABLE), 0);
  assert.equal(statusTicks(STATUS.UNSTABLE_1), 1);
  assert.equal(statusTicks(STATUS.UNSTABLE_3), 3);
  assert.equal(statusTicks(STATUS.UNSTABLE_5), 5);
  assert.equal(statusTicks(STATUS.STABLE_UNSTABLE_5), 5);
  assert.equal(isConditionalStatus(STATUS.STABLE_UNSTABLE_3), true);
  assert.equal(isConditionalStatus(STATUS.UNSTABLE_3), false);
  assert.equal(isConditionalStatus(STATUS.STABLE), false);
});

test('策略可以写成键名或状态码', () => {
  const byKey = resolveStatusPolicy({ offRatioStatus: 'unstable5', whitelistScale: 'small' });
  assert.equal(byKey.offRatioStatus, STATUS.UNSTABLE_5);
  assert.equal(byKey.stableAtomLimit, 4);
  const byCode = resolveStatusPolicy({ offRatioStatus: STATUS.UNSTABLE_1 });
  assert.equal(byCode.offRatioStatus, STATUS.UNSTABLE_1);
  const fallback = resolveStatusPolicy({ offRatioStatus: '不存在的键' });
  assert.equal(fallback.offRatioStatus, STATUS.STABLE_UNSTABLE_3);
  assert.equal(resolveStatusPolicy(DEFAULT_STATUS_POLICY).whitelistScale, 1);
});

test('策略索引与状态码可以互相换算', () => {
  STATUS_TABLE.forEach((entry) => {
    const index = policyIndexByStatus(entry.code);
    assert.ok(index >= 0);
    assert.equal(policyStatusByIndex(index), entry.code);
  });
});

test('按策略推导物质默认状态', () => {
  const policy = resolveStatusPolicy({
    whitelistScale: 'medium',
    offRatioAtomLimit: 3,
    offRatioStatus: 'unstable3',
    largeAtomStatus: 'conditional5',
  });
  const status = (formula) => defaultStatusFor(parseFormulaStrict(formula), DEFAULT_ELEMENTS, policy);
  assert.equal(status('CH2O'), STATUS.STABLE, '目标态默认稳定');
  assert.equal(status('C'), STATUS.STABLE, '单原子默认稳定');
  assert.equal(status('H2O'), STATUS.UNSTABLE_3, '小分子偏离态使用偏离策略');
  assert.equal(status('H3'), STATUS.UNSTABLE_3);
  assert.equal(status('C3H6O3'), STATUS.STABLE, '目标态优先于尺寸判断');
  assert.equal(status('C4H6O4'), STATUS.STABLE_UNSTABLE_5, '大分子偏离态使用大分子策略');
});
