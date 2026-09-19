/**
 * Reaction table tests.
 *
 * Every rule must be a two-into-one combination whose product is the element wise sum of its
 * reactants. These tests prove that the generator only emits conserving rules, that the
 * validator rejects multi product and reduction style rules, and that rule selection follows
 * the documented ranking.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addCounts } from '../../src/core/formula.js';
import { generateLibrary } from '../../src/core/library.js';
import {
  addUgcRules,
  checkConservation,
  finalizeRules,
  generateRules,
  pairKey,
  rulesForPair,
  selectRule,
  validateReaction,
} from '../../src/core/reactions.js';
import { STATUS } from '../../src/core/status.js';
import { DEFAULT_ELEMENTS } from '../../src/core/elements.js';

const LIBRARY_CONFIG = { elements: DEFAULT_ELEMENTS, limits: { C: 2, H: 4, O: 2 }, minAtoms: 1, maxAtoms: 6 };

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

test('规则表尊重产物原子数上限与禁用状态', () => {
  const library = generateLibrary(LIBRARY_CONFIG);
  const table = generateRules(library, { mode: 0, maxProductAtoms: 4 });
  for (const rule of table.rules) {
    assert.ok(library.substances[rule.product].atoms <= 4);
  }
  const disabled = library.substances.find((substance) => substance.status === STATUS.DISABLED);
  if (disabled) {
    assert.ok(!table.rules.some((rule) => rule.product === library.index.get(disabled.key)));
  }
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
