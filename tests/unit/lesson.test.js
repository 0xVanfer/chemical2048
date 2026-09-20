/**
 * Mini lesson content tests.
 *
 * The lesson tables are hand written chemistry, so what needs guarding is not their wording but
 * their completeness: every known stable structure must have an explanation, every entry must
 * describe a structure that actually exists in the model, and the two tables must never describe
 * the same formula twice. Without these checks a structure could ship as a stable tile with
 * nothing to say about it, which is exactly the silence the lesson module was added to remove.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ELEMENT_LESSONS,
  FAMILY_LESSONS,
  STRUCTURE_LESSONS,
  lessonFor,
  unknownLesson,
} from '../../src/core/lesson.js';
import { KNOWN_STRUCTURES, isKnownStructure } from '../../src/core/known-structures.js';
import { parseFormulaStrict, targetFamilyIndex } from '../../src/core/formula.js';
import { DEFAULT_ELEMENTS } from '../../src/core/elements.js';
import { resolveStatusPolicy, defaultStatusFor } from '../../src/core/status-policy.js';
import { STATUS_TABLE } from '../../src/core/status.js';

test('每个已知稳定结构都有讲解', () => {
  const missing = KNOWN_STRUCTURES
    .filter((entry) => !STRUCTURE_LESSONS[entry.formula])
    .map((entry) => entry.formula);
  assert.deepEqual(missing, [], '已知稳定结构缺少讲解');
  const orphan = Object.keys(STRUCTURE_LESSONS).filter((formula) => !isKnownStructure(formula));
  assert.deepEqual(orphan, [], '讲解表里出现了不在结构清单里的物质');
});

test('讲解表之间没有重复描述同一个物质', () => {
  const structureKeys = new Set(Object.keys(STRUCTURE_LESSONS));
  const familyKeys = new Set(FAMILY_LESSONS.map((entry) => `(CH2O)${entry.x}`));
  const elementKeys = new Set(Object.keys(ELEMENT_LESSONS));
  for (const key of structureKeys) {
    assert.equal(familyKeys.has(key), false, `${key} 同时出现在结构讲解与家族讲解里`);
    assert.equal(elementKeys.has(key), false, `${key} 同时出现在结构讲解与元素讲解里`);
  }

  // 家族讲解里的每一级都必须真的是目标态，反之结构讲解里不得混入目标态。
  for (const entry of FAMILY_LESSONS) {
    const counts = [entry.x, entry.x * 2, entry.x];
    assert.equal(targetFamilyIndex(counts, DEFAULT_ELEMENTS), entry.x, `x=${entry.x} 的配方不对`);
  }
  for (const formula of structureKeys) {
    assert.equal(
      targetFamilyIndex(parseFormulaStrict(formula), DEFAULT_ELEMENTS),
      0,
      `${formula} 是目标态，应放在家族讲解里`,
    );
  }
});

test('每篇讲解都有名称、摘要与解释', () => {
  for (const [formula, text] of Object.entries(STRUCTURE_LESSONS)) {
    assert.ok(text.summary.length >= 6, `${formula} 的摘要太短`);
    assert.ok(text.detail.length >= 16, `${formula} 的解释太短`);
  }
  for (const entry of FAMILY_LESSONS) {
    assert.ok(entry.name.length > 0, `x=${entry.x} 缺少名称`);
    assert.ok(entry.summary.length >= 6, `x=${entry.x} 的摘要太短`);
    assert.ok(entry.detail.length >= 16);
  }
  for (const [symbol, text] of Object.entries(ELEMENT_LESSONS)) {
    assert.ok(text.summary.length >= 6, `${symbol} 的摘要太短`);
    assert.ok(text.detail.length >= 16, `${symbol} 的解释太短`);
  }
});

test('查讲解按结构、家族、元素的顺序命中', () => {
  const water = lessonFor('H2O', 0);
  assert.equal(water.kind, 'structure');
  assert.equal(water.name, '水');
  assert.ok(water.summary.includes('水') || water.summary.includes('氢'));

  const sugar = lessonFor('C3H6O3', 3);
  assert.equal(sugar.kind, 'family');
  assert.equal(sugar.name, '甘油醛');
  assert.ok(sugar.tips.length > 0, '家族讲解应当给出合成方式');

  const carbon = lessonFor('C', 0);
  assert.equal(carbon.kind, 'element');
  assert.ok(carbon.summary.length > 0);

  // 家族之外的越级成员仍然有讲解，只是名称由规则生成。
  const beyond = lessonFor('C7H14O7', 7);
  assert.equal(beyond.kind, 'family');
  assert.match(beyond.name, /7/);

  // 库里存在但化学上不存在的组合没有讲解。
  assert.equal(lessonFor('HO3', 0), null);
  assert.equal(lessonFor('H8O4', 0), null);
});

test('扩展元素的单质也有讲解', () => {
  const lesson = lessonFor('N', 0);
  assert.equal(lesson.kind, 'element');
  assert.ok(lesson.detail.includes('扩展'));
});

test('未命名组合的讲解说明它为什么会过期', () => {
  const policy = resolveStatusPolicy();
  const counts = parseFormulaStrict('HO3');
  const status = defaultStatusFor(counts, DEFAULT_ELEMENTS, policy);
  const lesson = unknownLesson(
    { key: 'HO3', atoms: 4, familyX: 0 },
    STATUS_TABLE[status].label,
  );
  assert.equal(lesson.kind, 'unknown');
  assert.ok(lesson.detail.includes(STATUS_TABLE[status].label), '讲解必须说明它当前的状态');
  assert.ok(lesson.detail.includes('过期'), '讲解必须说明它会消失');
  assert.ok(lesson.tips.length > 0);
});
