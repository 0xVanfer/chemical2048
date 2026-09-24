/**
 * Finite level construction and level policy tests.
 *
 * A level is four parameters and nothing else, so the tests here are about those four: that a supply
 * multiple turns into the stocks it claims to, that a level the hash cannot hold is refused instead of
 * silently truncated, and that a policy writes exactly the permission it promises — no more, so a
 * level can never quietly narrow a rule it did not mention.
 *
 * The chemical rule the policies must respect is the same one the rest of the game obeys: the sugar
 * ladder has to stay buildable and the single atoms have to stay usable, whoever else is narrowed.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analyzeConfiguration } from '../../src/core/analysis.js';
import { buildAssets } from '../../src/core/config/assets.js';
import {
  configFromDefinition,
  finiteLevel,
  listPresets,
  presetConfig,
  scaleOfStocks,
  validateConfigAssets,
} from '../../src/core/config/index.js';
import { MAX_STOCK } from '../../src/core/config/registry/groups/world.js';
import { combineOutcome, combineProduct, combineRun, combineRunOutcome } from '../../src/core/combining.js';
import { familyCounts, materializeSubstance } from '../../src/core/library.js';
import {
  applyLevelPolicy,
  describeLevelPolicy,
  isTargetedBy,
  LEVEL_POLICIES,
  LEVEL_POLICY_KEYS,
  levelPolicyKeyOf,
} from '../../src/core/reaction-policy.js';
import { hasRealStructure, isUnstableStatus } from '../../src/core/status-policy.js';

/** Parameters shared by the level used in the tests. */
const SPEC = Object.freeze({ targetX: 6, supplyScale: 3, otherStatus: 'unstable3' });

/**
 * Assemble a level as a configuration.
 *
 * @param {object} spec Level parameters.
 * @returns {{ config: object, library: object }} Configuration and its library.
 */
function levelOf(spec) {
  const config = configFromDefinition({ key: 'test', name: '测试', summary: '', ...finiteLevel(spec) });
  return { config, library: buildAssets(config).library };
}

test('原料倍数换算成 1:2:1 的三份库存', () => {
  const level = finiteLevel({ targetX: 6, supplyScale: 3 });
  assert.deepEqual(level.patch.world.stocks, { C: 18, H: 36, O: 18 });
  assert.equal(scaleOfStocks(level.patch.world.stocks, 6), 3);
  // A multiple that does not land on a whole atom of carbon is rounded, and the multiple that is read
  // back is the one the stocks actually describe.
  const rounded = finiteLevel({ targetX: 3, supplyScale: 2.5 });
  assert.deepEqual(rounded.patch.world.stocks, { C: 8, H: 16, O: 8 });
  // The multiple that is read back is the one the stocks actually describe, rounded to two decimals
  // because it is a display value rather than a parameter.
  assert.ok(Math.abs(scaleOfStocks(rounded.patch.world.stocks, 3) - 8 / 3) < 0.01);
  assert.equal(scaleOfStocks({ C: 0, H: 0, O: 0 }, 6), null);
});

test('有限关卡的参数被逐项检查', () => {
  assert.throws(() => finiteLevel({ targetX: 6, supplyScale: 2, 未知项: 1 }), /不认识这些参数/);
  assert.throws(() => finiteLevel({ targetX: 0 }), /目标深度/);
  assert.throws(() => finiteLevel({ targetX: 27 }), /目标深度/);
  assert.throws(() => finiteLevel({ targetX: 6, supplyScale: 0.5 }), /原料倍数/);
  assert.throws(
    () => finiteLevel({ targetX: 6, supplyScale: 2, stocks: { C: 1, H: 2, O: 1 } }),
    /只能给出原料倍数或原料清单之中的一种/,
  );
  assert.throws(() => finiteLevel({ targetX: 6, otherStatus: 'stable' }), /不稳定档位/);
  assert.throws(() => finiteLevel({ targetX: 6, policy: 'unknown' }), /合成策略未知/);
  // The hash stores six ternary digits per element, so a supply the layout cannot hold is refused
  // rather than silently cut down to a level nobody asked for.
  assert.throws(
    () => finiteLevel({ targetX: 24, supplyScale: 32 }),
    new RegExp(`0 至 ${MAX_STOCK}`),
  );
});

test('有限关卡的面板是完整可玩的配置', () => {
  const { config, library } = levelOf(SPEC);
  assert.equal(config.world.mode, 'finite');
  assert.equal(config.world.targetX, 6);
  assert.equal(config.world.stocks.C, 18);
  assert.equal(config.system.undoLimit, 0, '有限关卡不留撤销历史');
  assert.equal(config.countdown.newTileImmune, true);
  assert.equal(config.library.maxAtoms, 12);
  assert.equal(config.library.familyMaxX, 6);
  const validation = validateConfigAssets(config, { elements: library.elements, library, issues: [] });
  assert.deepEqual(validation.errors, []);
  assert.equal(validation.analysis.family.reachable, true);
});

test('什么都能合时不做任何改动', () => {
  const { library } = levelOf({ ...SPEC, policy: 'all' });
  const changed = applyLevelPolicy(library, 'all');
  assert.deepEqual(changed, []);
  assert.equal(library.substances.every((substance) => substance.canReact !== false), true);
  assert.equal(describeLevelPolicy(library), '什么都能合');
});

test('凑不成分子不能再合：单原子、糖与已知分子保留，台阶照旧能搭', () => {
  const { library } = levelOf({ ...SPEC, policy: 'spillOverInert' });
  const unstable = library.substances.filter(
    (substance) => substance.atoms > 1 && isUnstableStatus(substance.status),
  );
  assert.ok(unstable.length > 0, '物质库里必须有组合溢出的物质');
  for (const substance of unstable) {
    assert.equal(substance.canReact, false, `${substance.key} 不稳定，必须不能参与合成`);
    assert.equal(substance.canBeProduct, true, `${substance.key} 仍然可以合成出来`);
  }
  // Everything the board can hold keeps its permission: the elements, the known molecules and the
  // sugar ladder are what such a level is built from.
  for (const key of ['C', 'H', 'O', 'H2O', 'CO2', 'CH4', 'CH2O', 'C2H4O2', 'C6H12O6']) {
    assert.notEqual(library.byFormula.get(key).canReact, false, `${key} 必须仍然可以参与合成`);
  }
  assert.equal(describeLevelPolicy(library), '凑不成分子不能再合');
  // The sugar is still reachable through the molecules the world does have: C + H2O -> CH2O.
  assert.notEqual(combineProduct(library, library.index.get('C'), library.index.get('H2O')), null);
});

test('只合得出真实分子：凑不成分子的组成不出现，整段的总组成成立就一次合成', () => {
  const { library } = levelOf({ ...SPEC, policy: 'spillOverUnproducible' });
  const alien = library.byFormula.get('CH6O');
  assert.equal(alien.canBeProduct, false, '不稳定的组成不能作为产物出现');
  assert.notEqual(alien.canReact, false, '它仍然可以参与合成');
  // Methane plus water adds up to CH6O: more hydrogen than methanol can hold, so the pair cannot
  // combine at all.
  assert.equal(combineOutcome(library, library.index.get('CH4'), library.index.get('H2O')), null);
  // Hydroxyl is unstable, so in this level it does not exist and H + O on its own does nothing…
  assert.equal(combineOutcome(library, library.index.get('H'), library.index.get('O')), null);
  // …but the run is judged as a whole, so the same three tiles are water in one step.
  const water = combineRunOutcome(
    library,
    [library.index.get('H'), library.index.get('O'), library.index.get('H')],
  );
  assert.equal(water?.key, 'H2O', 'H + O + H 必须一次合成水');
  // A pair whose sum the world does hold is unaffected.
  assert.notEqual(combineOutcome(library, library.index.get('C'), library.index.get('H2O')), null);
  assert.equal(describeLevelPolicy(library), '只合得出真实分子');
});

test('小分子不再参与合成：糖链与单原子保留', () => {
  const { library } = levelOf({ ...SPEC, policy: 'knownMoleculeInert' });
  assert.equal(library.byFormula.get('H2O').canReact, false, '水是与糖链无关的已知分子');
  assert.equal(library.byFormula.get('CO2').canReact, false);
  assert.notEqual(library.byFormula.get('C2').canReact, false, '无结构物质不受这条策略影响');
  for (const key of ['C', 'H', 'O', 'CH2O', 'C2H4O2', 'C3H6O3', 'C6H12O6']) {
    assert.notEqual(library.byFormula.get(key).canReact, false, `${key} 必须仍然可以参与合成`);
  }
  assert.equal(describeLevelPolicy(library), '小分子不再参与合成');
});

test('每种策略都让目标糖保持可达', () => {
  for (const key of LEVEL_POLICY_KEYS) {
    const { config, library } = levelOf({ ...SPEC, targetX: 6, policy: key });
    const analysis = analyzeConfiguration(config, library);
    assert.equal(analysis.family.reachable, true, `${key} 下目标糖必须仍然可达`);
    assert.ok(analysis.summary.pairs > 0, `${key} 下必须仍然存在可以合成的组合`);
    // The ladder itself never depends on the policy: two members always add up to the next one.
    const left = materializeSubstance(library, familyCounts(library.elements, 3).at(-1));
    const right = materializeSubstance(library, familyCounts(library.elements, 3).at(-1));
    assert.notEqual(combineRun(library, [left, right]), null, `${key} 下阶梯必须仍然可以继续合成`);
  }
});

test('策略只写它承诺的那一个权限', () => {
  const { library } = levelOf({ ...SPEC, policy: 'all' });
  const before = library.substances.map((substance) => ({
    canReact: substance.canReact,
    canBeProduct: substance.canBeProduct,
    canSpawn: substance.canSpawn,
  }));
  for (const key of LEVEL_POLICY_KEYS) {
    const scratch = levelOf({ ...SPEC, policy: key }).library;
    scratch.substances.forEach((substance, index) => {
      assert.equal(substance.canSpawn, before[index].canSpawn, `${key} 不得改变生成权限`);
      if (key !== 'all') return;
      assert.equal(substance.canReact, before[index].canReact);
      assert.equal(substance.canBeProduct, before[index].canBeProduct);
    });
  }
});

test('未知策略被拒绝，策略表带有可展示的名称', () => {
  const { library } = levelOf(SPEC);
  assert.throws(() => applyLevelPolicy(library, 'no-such-policy'), /未知的关卡策略/);
  assert.deepEqual(LEVEL_POLICY_KEYS, LEVEL_POLICIES.map((entry) => entry.key));
  for (const entry of LEVEL_POLICIES) {
    assert.ok(entry.label, `${entry.key} 必须有名称`);
    assert.ok(entry.summary, `${entry.key} 必须有说明`);
  }
});

test('导入的配置可以还原出它用的是哪一条策略', () => {
  // The policy itself is not stored: only the permissions are. Recognising the policy back out of
  // them is what lets the catalogue describe a level without a second copy of the level's intent.
  for (const entry of LEVEL_POLICIES) {
    const { library } = levelOf({ ...SPEC, policy: entry.key });
    assert.equal(describeLevelPolicy(library), entry.label);
    // The catalogue branches on the key rather than on the label, so the key has to come back too.
    assert.equal(levelPolicyKeyOf(library), entry.key);
  }
  const { library } = levelOf(SPEC);
  const targeted = library.substances.filter((substance) => isTargetedBy('all', substance));
  assert.deepEqual(targeted, []);
});

test('认不出的改动按同一套判据统计', () => {
  // A library can be narrowed without matching any named policy, and the count that describes it has
  // to come from the same set of substances recognition used. Counting only the reactant permission
  // reported a count of zero for a library whose products had all been removed, which reads as a
  // library that was not touched at all.
  const { library } = levelOf(SPEC);
  assert.ok(library.substances.every((substance) => substance.status !== 0), '这一关没有禁用物质');
  for (const substance of library.substances) {
    substance.canBeProduct = false;
  }
  assert.equal(levelPolicyKeyOf(library), null, '这不是任何一条具名策略');
  assert.equal(
    describeLevelPolicy(library),
    `${library.substances.length} 种物质的合成权限被改动`,
  );
});

test('内置的有限关卡都通过校验且目标糖可达', () => {
  const levels = listPresets()
    .map((preset) => ({ key: preset.key, config: presetConfig(preset.key) }))
    .filter(({ config }) => config.world?.mode === 'finite');
  assert.ok(levels.length >= 3, '至少要有三个有限关卡');
  for (const { key, config } of levels) {
    const validation = validateConfigAssets(config);
    assert.deepEqual(validation.errors, [], `${key} 不得有校验错误`);
    assert.equal(validation.analysis.family.reachable, true, `${key} 的目标糖必须可达`);
    assert.ok(validation.analysis.summary.pairs > 0, `${key} 必须存在可以合成的组合`);
    assert.equal(config.system.undoLimit, 0, `${key} 不留撤销历史`);
    const stocks = Object.values(config.world.stocks);
    assert.ok(stocks.every((amount) => amount > 0), `${key} 的每一种原料都必须有库存`);
    assert.equal(stocks[1], stocks[0] * 2, `${key} 的原料必须保持 1:2:1`);
    assert.equal(stocks[2], stocks[0], `${key} 的原料必须保持 1:2:1`);
  }
});

test('每一关的名字互不重复', () => {
  // A name is how a player points at one level out of twenty, both in conversation and on the boards,
  // so two levels sharing a name cannot be told apart. Names are free text — nothing derives them —
  // which is exactly why the property has to be asserted somewhere.
  const levels = listPresets().filter((preset) => presetConfig(preset.key).world?.mode === 'finite');
  assert.ok(levels.length >= 3, '至少要有三个有限关卡');
  const names = levels.map((preset) => preset.name);
  for (const [index, name] of names.entries()) {
    assert.ok(String(name ?? '').trim() !== '', `第 ${index + 1} 关必须有名字`);
  }
  const repeated = names.filter((name, index) => names.indexOf(name) !== index);
  assert.deepEqual(repeated, [], `关卡名字不得重复：${repeated.join('、')}`);
});
