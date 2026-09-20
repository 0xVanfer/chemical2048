/**
 * Substance library tests.
 *
 * The library is enumerated from parameters, so these tests pin down three properties: the
 * enumeration is deterministic and respects the limits, the resulting order is stable, and the
 * status policy decides which substances are stable, spawnable and volatile without any hard
 * coded substance list.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  addSubstance,
  buildLibraryView,
  defaultColorFor,
  enumerateCounts,
  familyCounts,
  generateLibrary,
  libraryFormulas,
  refreshSubstance,
} from '../../src/core/library.js';
import { STATUS } from '../../src/core/status.js';
import { parseFormulaStrict, targetFamilyIndex, totalAtoms } from '../../src/core/formula.js';
import { DEFAULT_ELEMENTS } from '../../src/core/elements.js';

const ATOM_LIMITS = { C: 1, H: 2, O: 1 };

test('枚举结果确定且不超出限制', () => {
  const config = {
    elements: DEFAULT_ELEMENTS,
    limits: ATOM_LIMITS,
    minAtoms: 1,
    maxAtoms: 4,
    familyMaxX: 1,
  };
  const first = enumerateCounts(config);
  const second = enumerateCounts(config);
  assert.deepEqual(first, second, '同样的参数必须得到同样的枚举顺序');
  for (const counts of first) {
    assert.ok(totalAtoms(counts) >= 1 && totalAtoms(counts) <= 4);
    for (let index = 0; index < DEFAULT_ELEMENTS.length; index += 1) {
      assert.ok(counts[index] <= ATOM_LIMITS[DEFAULT_ELEMENTS[index]]);
    }
  }
  // Compounds are ordered by increasing atom count, and within the same count by element order.
  for (let index = 1; index < first.length; index += 1) {
    const previous = totalAtoms(first[index - 1]);
    const current = totalAtoms(first[index]);
    assert.ok(previous <= current, '物质库按原子数从少到多排列');
  }
});

test('目标态阶梯不受元素上限与原子数上限约束', () => {
  // The limits only allow x=1, but the ladder must still be enumerated up to the configured level, otherwise two target states of the same level could never merge into a higher one.
  const ladder = enumerateCounts({
    elements: DEFAULT_ELEMENTS,
    limits: ATOM_LIMITS,
    minAtoms: 1,
    maxAtoms: 4,
    familyMaxX: 4,
  });
  const family = ladder.filter((counts) => targetFamilyIndex(counts, DEFAULT_ELEMENTS) > 0);
  assert.deepEqual(
    family.map((counts) => targetFamilyIndex(counts, DEFAULT_ELEMENTS)),
    [1, 2, 3, 4],
    '阶梯必须逐级枚举到配置的级数',
  );
  const deepest = family[family.length - 1];
  assert.deepEqual(deepest, [4, 8, 4], 'C4H8O4 正是两个 C2H4O2 相加的结果');
  assert.ok(totalAtoms(deepest) > ATOM_LIMITS.C + ATOM_LIMITS.H + ATOM_LIMITS.O, '阶梯成员超出元素上限是预期行为');
  // Non-target substances still obey the limits strictly.
  for (const counts of ladder) {
    if (targetFamilyIndex(counts, DEFAULT_ELEMENTS) > 0) continue;
    assert.ok(totalAtoms(counts) <= 4);
  }
  assert.deepEqual(familyCounts(DEFAULT_ELEMENTS, 2).length, 2);
  assert.deepEqual(familyCounts(['C', 'O'], 3), [], '缺少氢元素时不存在目标态阶梯');
});

test('物质库由参数生成并保持索引一致', () => {
  const library = generateLibrary({ elements: DEFAULT_ELEMENTS, limits: ATOM_LIMITS, minAtoms: 1, maxAtoms: 4 });
  const formulas = libraryFormulas(library);
  assert.equal(formulas.length, library.substances.length);
  assert.ok(formulas.includes('C'));
  assert.ok(formulas.includes('H2O'));
  assert.ok(formulas.includes('CH2O'));
  assert.ok(!formulas.includes('C2H4'), '超出元素上限的组合不应出现');
  formulas.forEach((formula, index) => {
    assert.equal(library.index.get(formula), index);
    assert.equal(library.byFormula.get(formula).key, formula);
  });
  assert.ok(library.stats.total > 0);
  assert.equal(library.stats.disabled, library.substances.filter((item) => item.status === STATUS.DISABLED).length);
  assert.deepEqual(library.whitelist, library.substances.filter((item) => item.whitelisted).map((item) => item.key));
  assert.deepEqual(library.spawnable, library.substances.filter((item) => item.canSpawn).map((item) => item.key));
});

test('目标态优先排序把 (CH2O)x 放到最前', () => {
  const library = generateLibrary({
    elements: DEFAULT_ELEMENTS,
    limits: ATOM_LIMITS,
    minAtoms: 1,
    maxAtoms: 4,
    order: 1,
  });
  const first = library.substances[0];
  assert.ok(first.familyX > 0, '排序方式为目标态优先时，首个物质应属于目标态家族');
});

test('状态策略决定默认状态', () => {
  const library = generateLibrary({
    elements: DEFAULT_ELEMENTS,
    limits: { C: 3, H: 6, O: 3 },
    minAtoms: 1,
    maxAtoms: 12,
    statusPolicy: {
      singleAtomStatus: 'stable',
      targetFamilyStatus: 'stable',
      knownStructureStatus: 'stable',
      otherStatus: 'unstable3',
    },
  });
  const statusOf = (formula) => library.byFormula.get(formula)?.status;
  assert.equal(statusOf('C'), STATUS.STABLE, '单原子稳定');
  assert.equal(statusOf('CH2O'), STATUS.STABLE, '目标态稳定');
  assert.equal(statusOf('C3H6O3'), STATUS.STABLE, '目标态稳定');
  assert.equal(statusOf('H2O'), STATUS.STABLE, '水是已知稳定结构');
  assert.equal(statusOf('CO2'), STATUS.STABLE, '二氧化碳是已知稳定结构');
  assert.equal(statusOf('HO3'), STATUS.UNSTABLE_3, '库里有但不存在命名结构，默认不稳定');
  assert.equal(statusOf('H3'), STATUS.UNSTABLE_3);
  assert.equal(library.byFormula.get('HO3').ticks, 3);
  assert.equal(library.byFormula.get('H2O').ticks, 0);
  assert.equal(library.byFormula.get('CH2O').ticks, 0);
});

test('默认配色区分目标态、单原子与偏离态', () => {
  assert.equal(defaultColorFor(parseFormulaStrict('CH2O'), DEFAULT_ELEMENTS, 4, 1), 4);
  assert.equal(defaultColorFor(parseFormulaStrict('C'), DEFAULT_ELEMENTS, 1, 0), 1);
  assert.equal(defaultColorFor(parseFormulaStrict('H'), DEFAULT_ELEMENTS, 1, 0), 2);
  assert.equal(defaultColorFor(parseFormulaStrict('O'), DEFAULT_ELEMENTS, 1, 0), 3);
  assert.equal(defaultColorFor(parseFormulaStrict('H2'), DEFAULT_ELEMENTS, 2, 0), 5, '多原子偏离态使用警告色');
  assert.equal(defaultColorFor(parseFormulaStrict('H2O'), DEFAULT_ELEMENTS, 3, 0), 5);
});

test('追加物质会重建索引与派生集合', () => {
  const library = generateLibrary({ elements: DEFAULT_ELEMENTS, limits: ATOM_LIMITS, minAtoms: 1, maxAtoms: 4 });
  const before = library.substances.length;
  const { library: extended, index } = addSubstance(library, parseFormulaStrict('C2H5O'), { source: 'ugc' });
  assert.equal(extended.substances.length, before + 1);
  assert.equal(index, before);
  assert.equal(extended.byFormula.get('C2H5O').source, 'ugc');
  assert.equal(extended.substances[before].key, 'C2H5O');
  assert.equal(library.substances.length, before, '原物质库不应被就地修改');
});

test('状态刷新会同步派生字段', () => {
  const library = generateLibrary({ elements: DEFAULT_ELEMENTS, limits: ATOM_LIMITS, minAtoms: 1, maxAtoms: 4 });
  const substance = library.byFormula.get('H2O');
  refreshSubstance(substance, { status: STATUS.STABLE_UNSTABLE_5 });
  assert.equal(substance.ticks, 5);
  assert.equal(substance.whitelisted, true);
  refreshSubstance(substance, { status: STATUS.DISABLED });
  assert.equal(substance.canSpawn, false);
  assert.equal(substance.canBeProduct, false);
  assert.equal(substance.ticks, 0);
});

test('显式库视图按传入顺序建立索引', () => {
  const view = buildLibraryView({
    elements: DEFAULT_ELEMENTS,
    substances: [
      { key: 'CH2O', counts: [1, 2, 1], status: STATUS.STABLE, canSpawn: true, canReact: true, canBeProduct: true },
      { key: 'H2O', counts: [0, 2, 1], status: STATUS.STABLE, canSpawn: true, canReact: true, canBeProduct: true },
    ],
  });
  assert.equal(view.index.get('CH2O'), 0);
  assert.equal(view.index.get('H2O'), 1);
  assert.equal(view.stats.total, 2);
});
