/**
 * Cleared level report tests.
 *
 * A finite level is the only round with an outcome, and the outcome is a decision: stay on the board,
 * play the level again, or move on. What the tests below pin down is that the choice to move on is
 * offered exactly when the catalogue has somewhere to move on to — a report that offers a next level
 * on the last level, or on a hand written configuration that is not a level at all, would send the
 * player to a round that does not exist.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { listPresets, presetConfig } from '../../src/core/config/index.js';
import { clearReport } from '../../src/ui/clear-report.js';
import { nextLevelOf } from '../../src/ui/level-catalog.js';

/**
 * Preset keys of the finite levels, in catalogue order.
 *
 * @returns {string[]} Keys.
 */
function finiteLevelKeys() {
  return listPresets()
    .filter((preset) => presetConfig(preset.key).world?.mode === 'finite')
    .map((preset) => preset.key);
}

/**
 * Describe a cleared level.
 *
 * @param {string} presetKey Preset key.
 * @param {object} [overrides] Fields to override.
 * @returns {object} Report.
 */
function reportFor(presetKey, overrides = {}) {
  return clearReport({
    presetKey,
    steps: 12,
    clearedKey: 'C4H8O4',
    targetKey: 'C4H8O4',
    remaining: 20,
    wasted: 4,
    best: 12,
    ...overrides,
  });
}

test('下一关是目录里的下一个有限关卡，最后一关没有下一关', () => {
  const keys = finiteLevelKeys();
  assert.ok(keys.length >= 3);
  for (let index = 0; index + 1 < keys.length; index += 1) {
    const next = nextLevelOf(keys[index]);
    assert.equal(next.key, keys[index + 1], `${keys[index]} 的下一关应当是 ${keys[index + 1]}`);
    assert.equal(next.index, index + 1);
    assert.ok(next.name.length > 0);
  }
  assert.equal(nextLevelOf(keys[keys.length - 1]), null, '最后一关之后没有关卡');
  // A hand written configuration and an endless round are not levels, so neither has a successor.
  assert.equal(nextLevelOf('standard'), null);
  assert.equal(nextLevelOf('custom'), null);
  assert.equal(nextLevelOf(''), null);
});

test('通关结算写出步数、合成出的糖与原料去向', () => {
  const report = reportFor('finite02');
  assert.equal(report.title, '通关');
  assert.match(report.message, /^用 12 步做出了 C4H8O4。/);
  assert.match(report.message, /剩下的原料 20 个原子/);
  assert.match(report.message, /方块到点消失带走了 4 个/);
  assert.match(report.message, /本机最好成绩是 12 步/);
  // The sugar that cleared the level is the one the level asked for, so the minimum depth needs no
  // extra sentence.
  assert.equal(/本关要求不低于/.test(report.message), false);
});

test('合得更深的一级也算通关，结算写出实际合成的那一级', () => {
  const report = reportFor('finite02', { clearedKey: 'C8H16O8' });
  assert.match(report.message, /做出了 C8H16O8。这一关只要求不低于 C4H8O4，做得更深也一样算过关。/);
});

test('有下一关时给出「下一关」按钮，并说明下一关是哪一关', () => {
  const key = finiteLevelKeys()[0];
  const report = reportFor(key);
  const next = nextLevelOf(key);
  assert.deepEqual(report.choices.map((choice) => choice.label), ['继续玩', '再来一局', '下一关']);
  assert.equal(report.choices.at(-1).key, 'next');
  assert.equal(report.choices.at(-1).variant, 'primary', '下一关是这一屏的主操作');
  assert.equal(report.nextLevelKey, next.key);
  assert.equal(report.note, `下一关是第 ${next.index + 1} 关「${next.name}」。`);
});

test('最后一关只给继续玩与再来一局，且不承诺下一关', () => {
  const report = reportFor(finiteLevelKeys().at(-1));
  assert.deepEqual(report.choices.map((choice) => choice.label), ['继续玩', '再来一局']);
  assert.equal(report.choices.at(-1).variant, 'primary');
  assert.equal(report.nextLevelKey, null);
  assert.equal(report.note, '');
});

test('不是关卡的自定义配置不提供下一关', () => {
  // The round was cleared, but it was not one of the catalogue's levels: there is no order to
  // continue, so the report only offers what staying on this board can mean.
  const report = reportFor('custom');
  assert.deepEqual(report.choices.map((choice) => choice.key), ['stay', 'again']);
  assert.equal(report.nextLevelKey, null);
});

test('三个选项的键互不相同，且都只是键', () => {
  const report = reportFor(finiteLevelKeys()[0]);
  const keys = report.choices.map((choice) => choice.key);
  assert.equal(new Set(keys).size, keys.length, '选项键不得重复');
  assert.deepEqual(keys, ['stay', 'again', 'next']);
  for (const choice of report.choices) {
    assert.equal(choice.label.includes(choice.key), false, '键不展示给玩家');
  }
});
