/**
 * Direct combination tests.
 *
 * The rule under test is the one that replaced the reaction table: a pair combines when the sum of
 * its reactants can come into being. Inside the enumerated range that means the library holds the
 * composition and allows it as a product; outside it, only a (CH2O)x composition is allowed, and it
 * comes into being at that moment. The ladder is the reason: it has no depth limit, and every other
 * large combination stays impossible.
 *
 * Two invariants are guarded here because breaking either is silent. The configuration hash only
 * covers the enumerated range, so a member that comes into being during a round must not change the
 * hash; and only the merge layer may bring a member into being, so the functions the analysis and
 * the interface use must never extend the library while they are walking it.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { encodeConfig } from '../../src/core/config/hash.js';
import { assetsOf, presetConfig } from '../../src/core/config/index.js';
import { combineForPlay, combineOutcome, combineProduct, foldRun, listProducerPairs } from '../../src/core/combining.js';
import { materializeSubstance } from '../../src/core/library.js';
import { STATUS } from '../../src/core/status.js';

/**
 * Build the assets of a preset with a fresh library.
 *
 * @param {string} [key] Preset key.
 * @returns {{ config: object, library: object }} Configuration and library.
 */
function assetsFor(key = 'standard') {
  const config = presetConfig(key);
  const { library } = assetsOf(config);
  return { config, library };
}

/**
 * Look up a substance index, insisting that it exists.
 *
 * @param {object} library Library object.
 * @param {string} key Substance key.
 * @returns {number} Substance index.
 */
function indexOf(library, key) {
  const index = library.index.get(key);
  assert.notEqual(index, undefined, `物质库里应当有 ${key}`);
  return index;
}

test('枚举范围内：相加得到的组成在库中且允许作产物才能合成', () => {
  const { library } = assetsFor();
  assert.equal(
    combineProduct(library, indexOf(library, 'C'), indexOf(library, 'H2O')),
    indexOf(library, 'CH2O'),
  );
  // A pair whose sum the library does not hold cannot combine, and nothing invents it.
  assert.equal(combineProduct(library, indexOf(library, 'C6H12O6'), indexOf(library, 'C2H6O2')), null);
});

test('超过枚举范围：只有 (CH2O)x 可以出现，且不需要预先枚举', () => {
  const { library } = assetsFor();
  const deepest = library.substances
    .filter((substance) => substance.familyX > 0)
    .reduce((best, substance) => Math.max(best, substance.familyX), 0);

  // The enumerated ladder stops here; nothing at or above this composition is in the library yet.
  assert.equal(indexOf(library, 'C6H12O6'), library.index.get('C6H12O6'));
  assert.equal(library.index.has('C12H24O12'), false, '更深的一级不应被预先枚举');

  // A sugar plus a sugar is allowed even though the product does not exist yet.
  const outcome = combineOutcome(library, indexOf(library, 'C6H12O6'), indexOf(library, 'C6H12O6'));
  assert.notEqual(outcome, null, '两个葡萄糖必须可以相加');
  assert.equal(outcome.key, 'C12H24O12');
  assert.equal(outcome.index, null, '判定阶段只说明它尚未存在，不把它造出来');
  assert.equal(combineProduct(library, indexOf(library, 'C6H12O6'), indexOf(library, 'C6H12O6')), null);

  // Anything that is not a sugar stays impossible at that size.
  const notSugar = combineOutcome(library, indexOf(library, 'C6H12O6'), indexOf(library, 'C2H6O2'));
  assert.equal(notSugar, null, '非糖的大分子组合必须被拒绝');
  assert.ok(deepest >= 6, '默认预设至少要枚举到葡萄糖');
});

test('阶梯没有深度上限：一层层相加可以一直往上', () => {
  const { library } = assetsFor();
  let current = indexOf(library, 'C6H12O6');
  const trail = ['C6H12O6'];
  for (let round = 0; round < 6; round += 1) {
    const next = combineForPlay(library, current, indexOf(library, 'C6H12O6'));
    assert.notEqual(next, null, `第 ${round + 1} 次相加必须成立`);
    current = next;
    trail.push(library.substances[current].key);
  }
  assert.deepEqual(trail, [
    'C6H12O6',
    'C12H24O12',
    'C18H36O18',
    'C24H48O24',
    'C30H60O30',
    'C36H72O36',
    'C42H84O42',
  ]);
  // Every member that came into being is a stable, whitelisted sugar.
  for (const key of trail.slice(1)) {
    const substance = library.byFormula.get(key);
    assert.equal(substance.familyX > 0, true, `${key} 必须是糖类家族成员`);
    assert.equal(substance.status, STATUS.STABLE, `${key} 必须稳定`);
    assert.equal(substance.canBeProduct, true);
  }
});

test('落地是幂等的，且同一组合永远得到同一个物质', () => {
  const { library } = assetsFor();
  const first = combineForPlay(library, indexOf(library, 'C6H12O6'), indexOf(library, 'C6H12O6'));
  const size = library.substances.length;
  const second = combineForPlay(library, indexOf(library, 'C6H12O6'), indexOf(library, 'C6H12O6'));
  assert.equal(first, second, '重复落地必须返回同一个下标');
  assert.equal(library.substances.length, size, '重复落地不得重复添加物质');
  assert.equal(materializeSubstance(library, library.substances[first].counts), first);
});

test('深层的合成路径可以反查，与浅层一致', () => {
  const { library } = assetsFor();
  const materialized = combineForPlay(library, indexOf(library, 'C6H12O6'), indexOf(library, 'C6H12O6'));
  const pairs = listProducerPairs(library, materialized, { limit: 8 });
  assert.ok(pairs.length > 0, '造出来的物质必须能反查合成路径');
  for (const [first, second] of pairs) {
    assert.equal(
      library.substances[first].atoms + library.substances[second].atoms,
      library.substances[materialized].atoms,
      '反查出来的路径必须守恒',
    );
  }
});

test('造出深层成员不改变配置 ID', () => {
  const { config, library } = assetsFor();
  const before = encodeConfig(config).id;
  const digits = encodeConfig(config).digitsCount;
  // Bring several members into being, then encode the very same configuration again.
  let current = indexOf(library, 'C6H12O6');
  for (let round = 0; round < 4; round += 1) {
    current = combineForPlay(library, current, indexOf(library, 'C6H12O6'));
  }
  assert.ok(library.substances.length > Object.keys(config.substances).length, '库应当已经比配置记录的更长');
  assert.equal(encodeConfig(config).id, before, '配置 ID 必须只描述枚举范围，不随运行时增长而改变');
  assert.equal(encodeConfig(config).digitsCount, digits, '位数也不得变化');
});

test('纯判定不会在遍历库的过程中扩展库', () => {
  const { library } = assetsFor();
  // A pair whose product is a deeper ladder member exists in this library; asking about every pair
  // must not create anything, otherwise a walk over the library would never finish.
  const size = library.substances.length;
  for (let first = 0; first < size; first += 1) {
    for (let second = first; second < size; second += 1) {
      combineOutcome(library, first, second);
      combineProduct(library, first, second);
    }
  }
  assert.equal(library.substances.length, size, '纯判定与落地判定必须是两个不同的入口');
  assert.equal(foldRun(library, [indexOf(library, 'C6H12O6'), indexOf(library, 'C6H12O6')], combineProduct), null);
  assert.equal(library.substances.length, size);
});
