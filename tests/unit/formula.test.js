/**
 * Element-count formula tests.
 *
 * The formula layer is the foundation of the whole game: reactions are validated by atom
 * conservation, so the parser must accept exactly the canonical notation and reject everything
 * else, including the functional group and abbreviated notations the rules forbid.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  addCounts,
  compareCounts,
  formatFormula,
  isCanonicalFormula,
  isTargetFamily,
  normalizeFormula,
  parseFormulaStrict,
  targetFamilyIndex,
  totalAtoms,
  tryParseFormula,
} from '../../src/core/formula.js';
import { DEFAULT_ELEMENTS, MAX_ELEMENT_COUNT } from '../../src/core/elements.js';

test('解析合法的元素计数式', () => {
  assert.deepEqual(parseFormulaStrict('C'), [1, 0, 0]);
  assert.deepEqual(parseFormulaStrict('H2'), [0, 2, 0]);
  assert.deepEqual(parseFormulaStrict('O'), [0, 0, 1]);
  assert.deepEqual(parseFormulaStrict('H2O'), [0, 2, 1]);
  assert.deepEqual(parseFormulaStrict('CO2'), [1, 0, 2]);
  assert.deepEqual(parseFormulaStrict('CH2O'), [1, 2, 1]);
  assert.deepEqual(parseFormulaStrict('CH4O'), [1, 4, 1]);
  assert.deepEqual(parseFormulaStrict('CHO2'), [1, 1, 2]);
  assert.deepEqual(parseFormulaStrict('C2H4O2'), [2, 4, 2]);
});

test('元素计数式与计数向量可以互相还原', () => {
  for (const formula of ['C', 'H2', 'O', 'H2O', 'CO2', 'CH2O', 'C3H6O3', 'H8O', 'CHO5']) {
    const counts = parseFormulaStrict(formula);
    assert.equal(formatFormula(counts, DEFAULT_ELEMENTS), formula);
    assert.equal(isCanonicalFormula(formula), true);
  }
});

test('拒绝官能团式、结构简式与缩写式写法', () => {
  const rejected = ['HCHO', 'CH3OH', 'COOH', 'CH3COOH', 'CH3CH2OH', 'HOCH2'];
  for (const formula of rejected) {
    const result = tryParseFormula(formula);
    assert.equal(result.ok, false, `${formula} 应当被拒绝`);
  }
});

test('拒绝非规范写法', () => {
  const cases = [
    ['', 'EMPTY'],
    ['C1H4', 'EXPLICIT_ONE'],
    ['C0H4', 'ZERO_COUNT'],
    ['H2C', 'ORDER'],
    ['H2CH2O', 'ORDER'],
    ['CH2OCH2', 'ORDER'],
    ['c2h4o2', 'CASE'],
    ['C-1', 'CHAR'],
    ['C 2H4', 'SPACE'],
    ['2H', 'LEADING_DIGIT'],
    ['C02H4', 'LEADING_ZERO'],
    [`C${MAX_ELEMENT_COUNT + 1}`, 'COUNT_RANGE'],
  ];
  for (const [formula, code] of cases) {
    const result = tryParseFormula(formula);
    assert.equal(result.ok, false, `${formula} 应当被拒绝`);
    assert.equal(result.error.code, code, `${formula} 的错误码应为 ${code}`);
  }
});

test('自动纠正只用于编辑器的辅助输入', () => {
  assert.equal(normalizeFormula('CH3OH'), 'CH4O');
  assert.equal(normalizeFormula('HCHO'), 'CH2O');
  assert.equal(normalizeFormula('COOH'), 'CHO2');
  assert.equal(normalizeFormula('CH3COOH'), 'C2H4O2');
  assert.equal(normalizeFormula('xyz'), null);
});

test('目标态判定与 (CH2O)x 家族', () => {
  assert.equal(isTargetFamily(parseFormulaStrict('CH2O')), true);
  assert.equal(isTargetFamily(parseFormulaStrict('C2H4O2')), true);
  assert.equal(isTargetFamily(parseFormulaStrict('C3H6O3')), true);
  assert.equal(isTargetFamily(parseFormulaStrict('CHO2')), false);
  assert.equal(isTargetFamily(parseFormulaStrict('CH4O')), false);
  assert.equal(isTargetFamily(parseFormulaStrict('C')), false);
  assert.equal(isTargetFamily(parseFormulaStrict('H2O')), false);
  assert.equal(targetFamilyIndex(parseFormulaStrict('C4H8O4')), 4);
  assert.equal(targetFamilyIndex(parseFormulaStrict('CH4O')), 0);
});

test('原子计数工具', () => {
  assert.equal(totalAtoms(parseFormulaStrict('C2H4O2')), 8);
  assert.deepEqual(addCounts([1, 0, 0], [0, 2, 1]), [1, 2, 1]);
  assert.ok(compareCounts([1, 2, 1], [2, 4, 2]) < 0);
  assert.ok(compareCounts([0, 2, 0], [0, 1, 0]) > 0);
  assert.equal(compareCounts([1, 2, 1], [1, 2, 1]), 0);
});
