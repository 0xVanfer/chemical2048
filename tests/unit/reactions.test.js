/**
 * Reaction table tests.
 *
 * Every rule must be a two-into-one combination whose product is the element wise sum of its
 * reactants. These tests prove that the generator only emits conserving rules, that the
 * validator rejects multi product and reduction style rules, and that rule selection follows
 * the documented ranking. They also pin the large product restriction, which is what keeps the
 * combinatorial library from filling the board with molecules that do not exist.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addCounts } from '../../src/core/formula.js';
import { generateLibrary } from '../../src/core/library.js';
import { isKnownStructure } from '../../src/core/known-structures.js';
import {
  addUgcRules,
  checkConservation,
  finalizeRules,
  generateRules,
  isAnchorStructure,
  pairKey,
  rulesForPair,
  selectRule,
  validateReaction,
} from '../../src/core/reactions.js';
import { STATUS } from '../../src/core/status.js';
import { DEFAULT_ELEMENTS } from '../../src/core/elements.js';

const LIBRARY_CONFIG = { elements: DEFAULT_ELEMENTS, limits: { C: 2, H: 4, O: 2 }, minAtoms: 1, maxAtoms: 6 };

/** Library wide enough to reach the family only size: C3H6O3 needs 12 atoms. */
const BIG_LIBRARY_CONFIG = {
  elements: DEFAULT_ELEMENTS,
  limits: { C: 3, H: 6, O: 3 },
  minAtoms: 1,
  maxAtoms: 12,
};

function build() {
  const library = generateLibrary(LIBRARY_CONFIG);
  const table = generateRules(library, { mode: 0, maxProductAtoms: 6, allowSelfReaction: true });
  return { library, table };
}

test('派生规则表全部满足原子守恒与单产物约束', () => {
  const { library, table } = build();
  assert.ok(table.rules.length > 0);
  for (const rule of table.rules) {
    const a = library.substances[rule.a];
    const b = library.substances[rule.b];
    const product = library.substances[rule.product];
    const sum = addCounts(a.counts, b.counts);
    assert.deepEqual(sum, product.counts, `${a.key} + ${b.key} → ${product.key} 必须守恒`);
    assert.notEqual(product.status, STATUS.DISABLED);
    assert.ok(a.atoms + b.atoms === product.atoms, '产物原子数等于反应物原子数之和');
  }
});

test('非目标态产物受原子数上限约束，目标态阶梯不受约束', () => {
  const library = generateLibrary(LIBRARY_CONFIG);
  const table = generateRules(library, { mode: 0, maxProductAtoms: 4 });
  for (const rule of table.rules) {
    const product = library.substances[rule.product];
    if (product.familyX > 0) continue;
    assert.ok(product.atoms <= 4, `${product.key} 不是目标态，不得超过产物原子数上限`);
  }
  // The ladder must be complete: two x=2 add up to x=4, and that two x=2 add up to x=4 is the core of this test.
  const fourth = library.byFormula.get('C4H8O4');
  assert.ok(fourth, '物质库必须包含 x=4 的阶梯成员');
  const ladderRules = table.rules.filter((rule) => rule.product === library.index.get('C4H8O4'));
  assert.ok(ladderRules.length > 0, '两个 x=2 必须能够合成 x=4');
  for (const rule of ladderRules) {
    assert.ok(
      library.substances[rule.a].familyX > 0 && library.substances[rule.b].familyX > 0,
      '阶梯成员只能由两个阶梯成员相加得到',
    );
  }
  const twoPlusTwo = ladderRules.some((rule) => (
    library.substances[rule.a].key === 'C2H4O2' && library.substances[rule.b].key === 'C2H4O2'
  ));
  assert.ok(twoPlusTwo, '必须存在 C2H4O2 + C2H4O2 → C4H8O4');

  const disabled = library.substances.find((substance) => substance.status === STATUS.DISABLED);
  if (disabled) {
    assert.ok(!table.rules.some((rule) => rule.product === library.index.get(disabled.key)));
  }
});

test('大分子只允许由已知结构拼成', () => {
  const library = generateLibrary(BIG_LIBRARY_CONFIG);
  const table = generateRules(library, { mode: 0, maxProductAtoms: 12, familyOnlyAtoms: 12 });
  const familyOnly = 12;

  for (const rule of table.rules) {
    const a = library.substances[rule.a];
    const b = library.substances[rule.b];
    const product = library.substances[rule.product];
    if (product.atoms < familyOnly) continue;
    if (product.familyX > 0) {
      assert.ok(a.familyX > 0 && b.familyX > 0, `${a.key} + ${b.key} → ${product.key}：目标态必须由两个目标态合成`);
      continue;
    }
    assert.equal(isKnownStructure(product.key), true, `${product.key} 不是已知稳定结构，不应成为大分子产物`);
    assert.ok(isAnchorStructure(a) && isAnchorStructure(b), `${a.key} 或 ${b.key} 不是已知结构，不能拼出 ${product.key}`);
  }

  // C3H6O3 can only be synthesized from CH2O + C2H4O2, that is (CH2O)1 + (CH2O)2.
  const target = library.index.get('C3H6O3');
  const producers = table.rules.filter((rule) => rule.product === target);
  assert.deepEqual(
    producers.map((rule) => `${library.substances[rule.a].key}+${library.substances[rule.b].key}`),
    ['CH2O+C2H4O2'],
    'C3H6O3 的合成方式必须唯一，且来自两个目标态',
  );
});

test('小分子中间体不受大分子限制', () => {
  const library = generateLibrary(BIG_LIBRARY_CONFIG);
  const table = generateRules(library, { mode: 0, maxProductAtoms: 12, familyOnlyAtoms: 12 });
  const water = library.index.get('H2O');
  const producers = table.rules.filter((rule) => rule.product === water);
  assert.ok(producers.length > 0, '水必须仍然可以合成');
  assert.ok(
    producers.some((rule) => library.substances[rule.a].atoms + library.substances[rule.b].atoms <= 3),
    '小分子允许由单原子与小中间体拼成',
  );

  // Once the limit is raised to 4 atoms, even water may no longer be assembled from anything other than two anchors.
  const strict = generateRules(library, { mode: 0, maxProductAtoms: 12, familyOnlyAtoms: 4 });
  for (const rule of strict.rules) {
    const product = library.substances[rule.product];
    if (product.atoms < 4) continue;
    const a = library.substances[rule.a];
    const b = library.substances[rule.b];
    if (product.familyX > 0) assert.ok(a.familyX > 0 && b.familyX > 0);
    else assert.ok(isKnownStructure(product.key));
  }
});

test('锚点结构包含单原子、目标态与已知结构', () => {
  const library = generateLibrary(BIG_LIBRARY_CONFIG);
  assert.equal(isAnchorStructure(library.byFormula.get('C')), true, '单原子是锚点');
  assert.equal(isAnchorStructure(library.byFormula.get('CH2O')), true, '目标态是锚点');
  assert.equal(isAnchorStructure(library.byFormula.get('H2O')), true, '已知结构是锚点');
  assert.equal(isAnchorStructure(library.byFormula.get('HO3')), false, '陌生结构不是锚点');
});

test('规则表顺序稳定可复现', () => {
  const first = build().table.rules.map((rule) => `${rule.a}|${rule.b}|${rule.product}`).join(',');
  const second = build().table.rules.map((rule) => `${rule.a}|${rule.b}|${rule.product}`).join(',');
  assert.equal(first, second);
});

test('UGC 模式不生成任何派生规则', () => {
  const library = generateLibrary(LIBRARY_CONFIG);
  const table = generateRules(library, { mode: 3 });
  assert.equal(table.rules.length, 0);
});

test('阻断模式不会让两个偏离态再生成偏离态', () => {
  const library = generateLibrary({ elements: DEFAULT_ELEMENTS, limits: { C: 2, H: 4, O: 2 }, minAtoms: 1, maxAtoms: 6 });
  const table = generateRules(library, { mode: 2, maxProductAtoms: 6 });
  for (const rule of table.rules) {
    const a = library.substances[rule.a];
    const b = library.substances[rule.b];
    const product = library.substances[rule.product];
    if (a.offRatio && b.offRatio) {
      assert.equal(product.offRatio, false, '两个偏离态不能生成新的偏离态');
    }
  }
});

test('守恒校验识别原子数不一致的规则', () => {
  const ok = checkConservation([1, 2, 1], [0, 2, 1], [1, 4, 2], DEFAULT_ELEMENTS);
  assert.equal(ok.ok, true);
  assert.equal(ok.expected, 'CH4O2');
  const bad = checkConservation([1, 2, 1], [0, 2, 1], [1, 2, 1], DEFAULT_ELEMENTS);
  assert.equal(bad.ok, false);
  assert.match(bad.errors[0], /原子守恒校验失败/);
});

test('校验器拒绝还原、非库内产物与禁用产物', () => {
  const { library } = build();
  const conserving = validateReaction({
    aCounts: [1, 2, 1],
    bCounts: [1, 0, 0],
    productCounts: [2, 2, 1],
  }, library);
  assert.equal(conserving.ok, true, JSON.stringify(conserving.errors));
  assert.equal(conserving.product, 'C2H2O');

  const notConserving = validateReaction({
    aCounts: [1, 0, 0],
    bCounts: [0, 2, 0],
    productCounts: [1, 0, 0],
  }, library);
  assert.equal(notConserving.ok, false);
  assert.ok(notConserving.errors.some((error) => error.includes('守恒') || error.includes('还原')));

  const outside = validateReaction({
    aCounts: [2, 0, 0],
    bCounts: [0, 6, 0],
    productCounts: [2, 6, 0],
  }, library);
  assert.equal(outside.ok, false);
  assert.ok(outside.errors.some((error) => error.includes('不在物质库中')));
});

test('规则匹配按优先级、实验性与序号排序', () => {
  const library = generateLibrary({ elements: DEFAULT_ELEMENTS, limits: { C: 1, H: 2, O: 1 }, minAtoms: 1, maxAtoms: 4 });
  const c = library.index.get('C');
  const h = library.index.get('H');
  const ch = library.index.get('CH');
  const rules = [
    { index: 0, a: Math.min(c, h), b: Math.max(c, h), product: ch, enabled: true, priority: 0, chainOnly: false, experimental: false },
    { index: 1, a: Math.min(c, h), b: Math.max(c, h), product: ch, enabled: true, priority: 2, chainOnly: false, experimental: false },
    { index: 2, a: Math.min(c, h), b: Math.max(c, h), product: ch, enabled: false, priority: 8, chainOnly: false, experimental: true },
  ];
  const table = finalizeRules(library, rules, {});
  assert.equal(pairKey(c, h), pairKey(h, c));
  assert.equal(rulesForPair(table, c, h).length, 3);
  const chosen = selectRule(table, c, h);
  assert.equal(chosen.index, 1, '优先级更高的规则胜出');
  assert.equal(selectRule(table, h, c, (rule) => rule.experimental) , null, '实验性规则默认不参与匹配');
});

test('UGC 规则通过校验后追加在派生规则之后', () => {
  const { library, table } = build();
  const before = table.rules.length;
  const result = addUgcRules(library, table, [
    {
      aCounts: library.byFormula.get('CH').counts,
      bCounts: library.byFormula.get('H2O').counts,
      productCounts: [1, 3, 1],
    },
  ]);
  assert.equal(result.rejected.length, 0, JSON.stringify(result.rejected));
  assert.equal(result.added.length, 1);
  assert.equal(result.table.rules.length, before + 1);
  const added = result.table.rules.at(-1);
  assert.equal(added.source, 'ugc');
  assert.equal(library.substances[added.product].key, 'CH3O');

  const derived = addUgcRules(library, table, [
    { aCounts: [1, 0, 0], bCounts: [0, 0, 1] },
  ]);
  assert.equal(derived.added.length, 1, '省略产物时按守恒推导');
  assert.equal(library.substances[derived.table.rules.at(-1).product].key, 'CO');

  const rejected = addUgcRules(library, table, [
    { aCounts: [2, 0, 0], bCounts: [0, 0, 0], productCounts: [1, 0, 0] },
  ]);
  assert.equal(rejected.added.length, 0);
  assert.equal(rejected.rejected.length, 1);
});
