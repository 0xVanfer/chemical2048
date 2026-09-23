/**
 * Reactive species table tests.
 *
 * The table answers a different question from the structure table, so what is checked here is that
 * the two answers stay apart: an entry is real chemistry, so a policy that narrows what may appear
 * has to leave it alone, and it cannot be kept, so the status rules must still refuse to make it
 * stable. A table that drifted into either direction would silently change what a level is.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseFormulaStrict } from '../../src/core/formula.js';
import { totalAtoms, targetFamilyIndex } from '../../src/core/formula.js';
import { isKnownStructure, knownStructureName } from '../../src/core/known-structures.js';
import {
  isReactiveSpecies,
  REACTIVE_SPECIES,
  REACTIVE_SPECIES_LIMIT_ATOMS,
  reactiveSpeciesName,
} from '../../src/core/reactive-species.js';
import { hasRealStructure, isRealSpecies } from '../../src/core/status-policy.js';
import { DEFAULT_ELEMENTS } from '../../src/core/elements.js';

test('反应性物种清单本身是自洽的', () => {
  assert.ok(REACTIVE_SPECIES.length >= 10, '清单应当覆盖前两个碳数的反应性物种');
  assert.equal(
    new Set(REACTIVE_SPECIES.map((entry) => entry.formula)).size,
    REACTIVE_SPECIES.length,
    '清单不得有重复物种',
  );
  for (const entry of REACTIVE_SPECIES) {
    const counts = parseFormulaStrict(entry.formula);
    assert.ok(entry.name.length > 0, `${entry.formula} 必须有名称`);
    assert.ok(
      totalAtoms(counts) <= REACTIVE_SPECIES_LIMIT_ATOMS,
      `${entry.formula} 超出了反应性物种的原子数上限`,
    );
    // The table is C/H/O chemistry for this game, and every entry is a species rather than an
    // aggregate, so it can never be a target state member either.
    assert.equal(targetFamilyIndex(counts, DEFAULT_ELEMENTS), 0, `${entry.formula} 不应是目标态家族成员`);
    assert.equal(isReactiveSpecies(entry.formula), true);
    assert.equal(reactiveSpeciesName(entry.formula), entry.name);
  }
});

test('两张清单互不重叠：反应性物种绝不可能是已知稳定结构', () => {
  for (const entry of REACTIVE_SPECIES) {
    assert.equal(isKnownStructure(entry.formula), false, `${entry.formula} 不能同时是稳定结构`);
    assert.equal(knownStructureName(entry.formula), '');
    // The structure rule is the one that decides stability, so every entry here is still refused a
    // stable status: being real is not the same as being keepable.
    assert.equal(
      hasRealStructure(parseFormulaStrict(entry.formula), DEFAULT_ELEMENTS),
      false,
      `${entry.formula} 仍然没有可以留存的真实结构`,
    );
    assert.equal(
      isRealSpecies(parseFormulaStrict(entry.formula), DEFAULT_ELEMENTS),
      true,
      `${entry.formula} 是化学上真实存在的物种`,
    );
  }
});

test('真实物种的判定覆盖单原子、糖、已知结构与反应性物种', () => {
  const real = (formula) => isRealSpecies(parseFormulaStrict(formula), DEFAULT_ELEMENTS);
  assert.equal(real('C'), true, '单原子');
  assert.equal(real('CH2O'), true, '目标态家族');
  assert.equal(real('C6H12O6'), true);
  assert.equal(real('H2O'), true, '已知结构');
  assert.equal(real('HO'), true, '羟基自由基是真实物种');
  assert.equal(real('CH3'), true);
  assert.equal(real('C2H2O'), true, '烯酮是真实物种');
  // What is left is what enumeration produces and chemistry does not have.
  assert.equal(real('H8O4'), false);
  assert.equal(real('C2H8O2'), false);
  assert.equal(real('CH6O'), false);
  assert.equal(real('C5H12O'), false, '清单之外、也没有对应物种的组合不是真实物种');
});
