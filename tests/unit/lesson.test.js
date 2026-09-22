/**
 * Mini lesson content tests.
 *
 * The lesson tables are hand written chemistry, so what needs guarding is not their wording but
 * three properties that are easy to lose while editing:
 * - completeness: every known stable structure has an explanation, and no entry describes a
 *   composition the structure table does not hold;
 * - separation: the lesson prose is chemistry and never slips into game vocabulary, and the real
 *   routes are written the way chemistry writes them rather than in the notation the board uses;
 * - uniqueness: the groups (elements, sugar series, known structures, compositions that do not
 *   exist) never describe the same composition twice.
 *
 * Without these checks a structure could ship with nothing to say about it, or the panel could
 * slowly turn back into a restatement of the rules the player is already playing by.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ABSENT_LESSONS,
  ELEMENT_LESSONS,
  FAMILY_LESSONS,
  STRUCTURE_LESSONS,
  hasAbsentLesson,
  lessonFor,
} from '../../src/core/lessons/index.js';
import { KNOWN_STRUCTURES, isKnownStructure } from '../../src/core/known-structures.js';
import { parseFormulaStrict, targetFamilyIndex } from '../../src/core/formula.js';
import { DEFAULT_ELEMENTS } from '../../src/core/elements.js';

/** Every authored lesson of every group, flattened for the cross cutting checks. */
function allAuthored() {
  const entries = [];
  for (const [formula, entry] of Object.entries(STRUCTURE_LESSONS)) entries.push({ owner: formula, entry });
  for (const entry of FAMILY_LESSONS) entries.push({ owner: `x=${entry.x}`, entry });
  for (const [formula, entry] of Object.entries(ABSENT_LESSONS)) entries.push({ owner: formula, entry });
  for (const [symbol, entry] of Object.entries(ELEMENT_LESSONS)) entries.push({ owner: symbol, entry });
  return entries;
}

/** Every piece of prose in a lesson, with the field it came from. */
const TEXT_FIELDS = Object.freeze([
  'name', 'category', 'summary', 'structure', 'detail',
]);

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
  const absentKeys = new Set(Object.keys(ABSENT_LESSONS));
  for (const key of structureKeys) {
    assert.equal(familyKeys.has(key), false, `${key} 同时出现在结构讲解与家族讲解里`);
    assert.equal(elementKeys.has(key), false, `${key} 同时出现在结构讲解与元素讲解里`);
    assert.equal(absentKeys.has(key), false, `${key} 同时出现在结构讲解与不成立组成讲解里`);
  }
  for (const key of absentKeys) {
    assert.ok(isKnownStructure(key) === false, `${key} 同时在结构清单与不成立组成讲解里`);
  }

  // Every level in the family lessons must really be a target state, and conversely the structure
  // lessons must not contain any target state.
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

test('每篇讲解都有名称、分类、结构要点、摘要与化学事实', () => {
  for (const { owner, entry } of allAuthored()) {
    for (const field of TEXT_FIELDS) {
      assert.equal(typeof entry[field], 'string', `${owner} 缺少 ${field}`);
      assert.ok(entry[field].length >= 6, `${owner} 的 ${field} 太短：${entry[field]}`);
    }
    // A hazard is optional: harmless substances leave it empty rather than writing a filler line.
    if (entry.hazard !== null && entry.hazard !== undefined) {
      assert.equal(typeof entry.hazard, 'string', `${owner} 的危害字段类型不对`);
      assert.ok(entry.hazard.length >= 6, `${owner} 的危害太短：${entry.hazard}`);
    }
    assert.ok(entry.structure.length >= 24, `${owner} 的结构要点太短`);
    assert.ok(entry.detail.length >= 32, `${owner} 的详解太短`);
    assert.ok(entry.facts.length >= 2, `${owner} 至少要给出两条化学事实`);
    for (const fact of entry.facts) assert.ok(fact.length >= 6, `${owner} 的化学事实太短：${fact}`);
    assert.ok(entry.related.length >= 1, `${owner} 至少要给出一个相关物质`);
    assert.ok(entry.pathways.length >= 2, `${owner} 至少要给出两条真实路径`);
  }
});

test('讲解正文里不出现游戏用语', () => {
  // The lesson is chemistry: every sentence has to remain true with the board, the configuration and
  // the win condition removed. A single mention of tiles, countdowns or the library would make the
  // text a game manual instead.
  const banned = ['棋盘', '方块', '倒计时', '物质库', '目标态', '配置', '过期', '通关',
    '关卡', '撤销', '状态策略', '生成池', '元素计数式', '游戏'];
  const problems = [];
  for (const { owner, entry } of allAuthored()) {
    const texts = [
      ...TEXT_FIELDS.map((field) => entry[field]),
      ...(entry.facts ?? []),
      ...(entry.pathways ?? []),
      ...(entry.related ?? []),
    ];
    for (const text of texts) {
      for (const word of banned) {
        if (String(text).includes(word)) problems.push(`${owner} 的讲解里出现了游戏用语「${word}」：${text}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('真实路径用真实化学排版，正文不写棋盘上的写法', () => {
  // Two notations describe the same composition: the board writes element counts (C6H12O6), chemistry
  // writes subscripts (C₆H₁₂O₆). A lesson is chemistry, so it uses the second everywhere - and the
  // routes in particular, because a player comparing the two must be able to tell them apart at a
  // glance. The pattern below matches an element symbol followed by an ASCII digit.
  const boardNotation = /[A-Z][a-z]?\d/;
  /** Arrows a real route may use: single step, or an equilibrium. */
  const arrows = /[→⇌⇋]/;
  const problems = [];
  for (const { owner, entry } of allAuthored()) {
    for (const field of TEXT_FIELDS) {
      if (boardNotation.test(entry[field])) problems.push(`${owner} 的 ${field} 用了棋盘写法：${entry[field]}`);
    }
    for (const fact of entry.facts) {
      if (boardNotation.test(fact)) problems.push(`${owner} 的化学事实用了棋盘写法：${fact}`);
    }
    for (const route of entry.pathways) {
      if (route.length < 8) problems.push(`${owner} 的真实路径过短：${route}`);
      if (boardNotation.test(route)) problems.push(`${owner} 的真实路径用了棋盘写法：${route}`);
    }
    // A route may describe a source rather than a reaction, so not every line carries an arrow - but
    // every entry has to show at least one real transformation.
    if (!entry.pathways.some((route) => arrows.test(route))) {
      problems.push(`${owner} 的真实路径里没有一条真正的反应式`);
    }
  }
  assert.deepEqual(problems, []);
});

test('查讲解按家族、结构、元素、不成立的顺序命中', () => {
  const water = lessonFor('H2O', 0);
  assert.equal(water.kind, 'structure');
  assert.match(water.name, /水/);
  assert.equal(water.hazard, null, '水没有需要单独警示的危害');

  const sugar = lessonFor('C3H6O3', 3);
  assert.equal(sugar.kind, 'family');
  assert.match(sugar.name, /甘油醛/);
  assert.ok(sugar.pathways.length > 0, '家族讲解应当给出真实路径');

  const carbon = lessonFor('C', 0);
  assert.equal(carbon.kind, 'element');
  assert.match(carbon.name, /碳/);

  // Members deeper than the authored levels still have a lesson. The name says what kind of
  // substance it is rather than repeating the composition: the lesson block already prints the
  // composition next to the name, so a name built from it would show the same text twice.
  const beyond = lessonFor('C7H14O7', 7);
  assert.equal(beyond.kind, 'family');
  assert.equal(beyond.name, '更深的糖');
  assert.notEqual(beyond.name, 'C7H14O7', '名称不得与组成写法重复');
  assert.ok(beyond.detail.length > 0);

  // Compositions chemistry does not recognise still get chemistry: the authored entries first, the
  // generic rule for everything else.
  const peroxideLike = lessonFor('HO3', 0);
  assert.equal(peroxideLike.kind, 'absent');
  assert.match(peroxideLike.name, /HO₃/);
  const aggregate = lessonFor('H4O2', 0);
  assert.equal(aggregate.kind, 'absent');
  assert.match(aggregate.name, /水/);
  const generic = lessonFor('CH8O2', 0);
  assert.equal(generic.kind, 'absent');
  assert.equal(generic.name, '没有稳定对应物的组成');
  assert.ok(hasAbsentLesson('HO3'), 'HO₃ 应当有专门讲解');
  assert.equal(hasAbsentLesson('CH8O2'), false, '普通组合不应有专门讲解');

  // Text that is not a composition at all has no lesson.
  assert.equal(lessonFor('', 0), null);
  assert.equal(lessonFor('氧化', 0), null);
});

test('扩展元素的单质也有讲解', () => {
  const nitrogen = lessonFor('N', 0);
  assert.equal(nitrogen.kind, 'element');
  assert.match(nitrogen.name, /氮/);

  // An element nobody wrote an entry for still gets the general statement about free atoms.
  const unknown = lessonFor('Xe', 0);
  assert.equal(unknown.kind, 'element');
  assert.equal(unknown.name, '元素 Xe');
  assert.ok(unknown.structure.length > 0);
});

test('家族与不成立组都给出了真实路径', () => {
  for (const entry of FAMILY_LESSONS) {
    assert.ok(entry.pathways.length > 0, `x=${entry.x} 缺少真实路径`);
  }
  for (const [formula, entry] of Object.entries(ABSENT_LESSONS)) {
    assert.ok(entry.pathways.length > 0, `${formula} 缺少真实路径`);
  }
});
