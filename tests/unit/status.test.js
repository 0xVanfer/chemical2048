/**
 * Substance status tests.
 *
 * The nine statuses fill the whole two ternary digit value range, the stable whitelist is
 * derived from those statuses rather than written down, and the status policy decides which
 * default a freshly generated substance receives. The policy is what keeps the combinatorial
 * library honest: only elements, the (CH2O)x family and the known stable structures are stable,
 * everything else is a transient.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  STATUS,
  STATUS_COUNT,
  STATUS_TABLE,
  canBeProductWithStatus,
  canSpawnWithStatus,
  isConditionalStatus,
  isUsableStatus,
  isWhitelisted,
  normalizeStatus,
  statusTicks,
} from '../../src/core/status.js';
import {
  DEFAULT_STATUS_POLICY,
  UNSTABLE_STATUS_POLICIES,
  defaultStatusFor,
  enforceStructureStatus,
  hasRealStructure,
  isSpillOverStatus,
  resolveStatusPolicy,
} from '../../src/core/status-policy.js';
import { generateLibrary } from '../../src/core/library.js';
import {
  KNOWN_STRUCTURES,
  KNOWN_STRUCTURE_LIMIT_ATOMS,
  isKnownStructure,
  knownStructureName,
} from '../../src/core/known-structures.js';
import { parseFormulaStrict, targetFamilyIndex, totalAtoms } from '../../src/core/formula.js';
import { DEFAULT_ELEMENTS } from '../../src/core/elements.js';

test('九种状态覆盖两位三进制的全部取值', () => {
  assert.equal(STATUS_COUNT, 9);
  assert.equal(STATUS_TABLE.length, 9);
  STATUS_TABLE.forEach((entry, index) => {
    assert.equal(entry.code, index, '状态表必须按编码顺序排列');
    assert.ok(isUsableStatus(index));
  });
  assert.equal(normalizeStatus(3), STATUS.UNSTABLE_3);
  assert.equal(normalizeStatus('5'), STATUS.STABLE_UNSTABLE_1);
  assert.equal(normalizeStatus(99), STATUS.STABLE, '越界取值回落到稳定');
  assert.equal(normalizeStatus(-1, STATUS.DISABLED), STATUS.DISABLED);
});

test('稳定白名单由状态动态生成，且只包含稳定与稳定加不稳定', () => {
  assert.equal(isWhitelisted(STATUS.STABLE), true);
  assert.equal(isWhitelisted(STATUS.STABLE_UNSTABLE_1), true);
  assert.equal(isWhitelisted(STATUS.STABLE_UNSTABLE_3), true);
  assert.equal(isWhitelisted(STATUS.STABLE_UNSTABLE_5), true);
  assert.equal(isWhitelisted(STATUS.UNSTABLE_1), false);
  assert.equal(isWhitelisted(STATUS.UNSTABLE_3), false);
  assert.equal(isWhitelisted(STATUS.UNSTABLE_5), false);
  assert.equal(isWhitelisted(STATUS.DISABLED), false);
});

test('生成与产物权限随状态决定', () => {
  assert.equal(canSpawnWithStatus(STATUS.STABLE), true);
  assert.equal(canSpawnWithStatus(STATUS.DISABLED), false);
  assert.equal(canSpawnWithStatus(STATUS.EXPERIMENTAL), false, '实验保留态不自动生成');
  assert.equal(canBeProductWithStatus(STATUS.DISABLED), false);
  assert.equal(canBeProductWithStatus(STATUS.EXPERIMENTAL), true);
});

test('倒计时步数与条件触发标记', () => {
  assert.equal(statusTicks(STATUS.STABLE), 0);
  assert.equal(statusTicks(STATUS.UNSTABLE_1), 1);
  assert.equal(statusTicks(STATUS.UNSTABLE_3), 3);
  assert.equal(statusTicks(STATUS.UNSTABLE_5), 5);
  assert.equal(statusTicks(STATUS.STABLE_UNSTABLE_5), 5);
  assert.equal(isConditionalStatus(STATUS.STABLE_UNSTABLE_3), true);
  assert.equal(isConditionalStatus(STATUS.UNSTABLE_3), false);
  assert.equal(isConditionalStatus(STATUS.STABLE), false);
});

test('策略可以写成键名或状态码', () => {
  const byKey = resolveStatusPolicy({ otherStatus: 'unstable5' });
  assert.equal(byKey.otherStatus, STATUS.UNSTABLE_5);
  const byCode = resolveStatusPolicy({ otherStatus: STATUS.UNSTABLE_1 });
  assert.equal(byCode.otherStatus, STATUS.UNSTABLE_1);
  const fallback = resolveStatusPolicy({ otherStatus: '不存在的键' });
  assert.equal(fallback.otherStatus, STATUS.UNSTABLE_3);
  const defaults = resolveStatusPolicy(DEFAULT_STATUS_POLICY);
  assert.equal(defaults.singleAtomStatus, STATUS.STABLE);
  assert.equal(defaults.targetFamilyStatus, STATUS.STABLE);
  assert.equal(defaults.knownStructureStatus, STATUS.STABLE);
  assert.equal(defaults.otherStatus, STATUS.UNSTABLE_3, '其余物质默认必须是不稳定态');
});

test('按策略推导物质默认状态', () => {
  const policy = resolveStatusPolicy({
    singleAtomStatus: 'stable',
    targetFamilyStatus: 'stable',
    knownStructureStatus: 'stable',
    otherStatus: 'unstable3',
  });
  const status = (formula) => defaultStatusFor(parseFormulaStrict(formula), DEFAULT_ELEMENTS, policy);
  assert.equal(status('C'), STATUS.STABLE, '单原子默认稳定');
  assert.equal(status('CH2O'), STATUS.STABLE, '目标态默认稳定');
  assert.equal(status('C3H6O3'), STATUS.STABLE, '目标态优先于结构清单');
  assert.equal(status('H2O'), STATUS.STABLE, '水是已知稳定结构');
  assert.equal(status('CH4'), STATUS.STABLE, '甲烷是已知稳定结构');
  assert.equal(status('H3'), STATUS.UNSTABLE_3, '库里有但不存在的结构默认不稳定');
  assert.equal(status('HO3'), STATUS.UNSTABLE_3, 'HO3 不存在命名结构，默认不稳定');
  assert.equal(status('C4H6O4'), STATUS.STABLE, '琥珀酸是已知稳定结构');
  assert.equal(status('C4H8O4'), STATUS.STABLE, 'C4H8O4 就是 (CH2O)4，属于目标态');
  assert.equal(status('C4H8O3'), STATUS.UNSTABLE_3, '陌生大分子默认不稳定');
  assert.equal(status('H8O4'), STATUS.UNSTABLE_3);
});

test('策略允许把其余物质设成别的状态', () => {
  const policy = resolveStatusPolicy({ otherStatus: 'unstable1' });
  const status = (formula) => defaultStatusFor(parseFormulaStrict(formula), DEFAULT_ELEMENTS, policy);
  assert.equal(status('HO3'), STATUS.UNSTABLE_1);
  assert.equal(status('H2O'), STATUS.STABLE, '已知结构不受其余物质策略影响');
});

test('已知稳定结构清单本身是自洽的', () => {
  assert.ok(KNOWN_STRUCTURES.length > 30, '清单应当覆盖常见的已知分子');
  assert.equal(new Set(KNOWN_STRUCTURES.map((entry) => entry.formula)).size, KNOWN_STRUCTURES.length, '清单不得有重复结构');
  for (const entry of KNOWN_STRUCTURES) {
    const counts = parseFormulaStrict(entry.formula);
    assert.equal(
      totalAtoms(counts),
      counts.reduce((sum, value) => sum + value, 0),
      `${entry.formula} 的原子数计算必须自洽`,
    );
    assert.ok(entry.name.length > 0, `${entry.formula} 必须有名称`);
    // The list only describes non-family structures: the family is handled separately by the target state policy, so the two must not define the same thing.
    assert.equal(targetFamilyIndex(counts, DEFAULT_ELEMENTS), 0, `${entry.formula} 不应是目标态家族成员`);
    // Only structures within the limit may be stable; beyond the limit only target states remain.
    assert.ok(
      totalAtoms(counts) <= KNOWN_STRUCTURE_LIMIT_ATOMS,
      `${entry.formula} 超出了已知结构上限`,
    );
    assert.equal(isKnownStructure(entry.formula), true);
    assert.equal(knownStructureName(entry.formula), entry.name);
  }
  assert.equal(isKnownStructure('HO3'), false, 'HO3 不在清单中');
  assert.equal(knownStructureName('HO3'), '');
});

test('只有真实存在的结构才配得上稳定态', () => {
  const real = (formula) => hasRealStructure(parseFormulaStrict(formula), DEFAULT_ELEMENTS);
  assert.equal(real('C'), true, '单原子是结构');
  assert.equal(real('CH2O'), true, '目标态是结构');
  assert.equal(real('C6H12O6'), true);
  assert.equal(real('H2O'), true, '清单里的分子是结构');
  assert.equal(real('C6H6'), true);
  assert.equal(real('HO3'), false, 'HO3 没有任何真实结构');
  assert.equal(real('H8O4'), false);
  assert.equal(real('C2H8O2'), false);
  assert.equal(real('C5H12O'), false, '清单之外的组合不是结构');
});

test('无结构物质的稳定态请求会被压回不稳定态', () => {
  const policy = resolveStatusPolicy({ otherStatus: 'unstable1' });
  const spill = (status, formula = 'HO3') => enforceStructureStatus(
    status,
    parseFormulaStrict(formula),
    DEFAULT_ELEMENTS,
    policy,
  );
  assert.equal(spill(STATUS.STABLE), STATUS.UNSTABLE_1, '稳定请求按策略回落到无结构物质的默认状态');
  assert.equal(spill(STATUS.STABLE_UNSTABLE_3), STATUS.UNSTABLE_1, '稳定加不稳定同样是稳定态，必须回落');
  assert.equal(spill(STATUS.UNSTABLE_5), STATUS.UNSTABLE_5, '不稳定档位可以自由选择');
  assert.equal(spill(STATUS.DISABLED), STATUS.DISABLED, '禁用是允许的');
  // Experimental is not a stable status, but it carries no countdown either: a spill-over substance
  // given that status would never leave the board, so it has to fall back like any other request.
  assert.equal(spill(STATUS.EXPERIMENTAL), STATUS.UNSTABLE_1, '没有倒计时的状态同样必须回落');
  // Real structures are not affected by this rule.
  assert.equal(spill(STATUS.STABLE, 'H2O'), STATUS.STABLE);
  assert.equal(spill(STATUS.STABLE_UNSTABLE_5, 'CH2O'), STATUS.STABLE_UNSTABLE_5);
  assert.equal(spill(STATUS.EXPERIMENTAL, 'H2O'), STATUS.EXPERIMENTAL, '真实结构可以取实验保留');
});

test('能自己离开棋盘的状态只有不稳定档位与禁用', () => {
  assert.equal(isSpillOverStatus(STATUS.UNSTABLE_1), true);
  assert.equal(isSpillOverStatus(STATUS.UNSTABLE_3), true);
  assert.equal(isSpillOverStatus(STATUS.UNSTABLE_5), true);
  assert.equal(isSpillOverStatus(STATUS.DISABLED), true);
  assert.equal(isSpillOverStatus(STATUS.STABLE), false);
  assert.equal(isSpillOverStatus(STATUS.STABLE_UNSTABLE_3), false, '条件触发状态默认不倒计时');
  assert.equal(isSpillOverStatus(STATUS.EXPERIMENTAL), false, '实验保留没有倒计时');
  assert.equal(isSpillOverStatus('unstable5'), true, '策略键名同样可以判定');
  assert.equal(isSpillOverStatus('不存在的键'), false);
});

test('无结构物质的默认状态只能取不稳定或禁用', () => {
  for (const entry of UNSTABLE_STATUS_POLICIES) {
    assert.equal(isSpillOverStatus(entry.status), true, `${entry.label} 必须让无结构物质能离开棋盘`);
  }
  const keys = UNSTABLE_STATUS_POLICIES.map((entry) => entry.key);
  assert.ok(keys.includes('unstable1') && keys.includes('unstable3') && keys.includes('unstable5'));
  assert.ok(keys.includes('disabled'));
  assert.equal(keys.includes('stable'), false);
  assert.equal(keys.includes('conditional3'), false);
  assert.equal(keys.includes('experimental'), false, '实验保留没有倒计时，不能作为无结构物质的默认状态');
  // When the stored configuration says stable, the resolved result must be unstable as well.
  assert.equal(resolveStatusPolicy({ otherStatus: 'stable' }).otherStatus, STATUS.UNSTABLE_3);
  assert.equal(resolveStatusPolicy({ otherStatus: 'conditional5' }).otherStatus, STATUS.UNSTABLE_3);
  assert.equal(resolveStatusPolicy({ otherStatus: STATUS.STABLE }).otherStatus, STATUS.UNSTABLE_3);
  assert.equal(resolveStatusPolicy({ otherStatus: 'experimental' }).otherStatus, STATUS.UNSTABLE_3);
  assert.equal(resolveStatusPolicy({ otherStatus: STATUS.EXPERIMENTAL }).otherStatus, STATUS.UNSTABLE_3);
  assert.equal(resolveStatusPolicy({ otherStatus: 'disabled' }).otherStatus, STATUS.DISABLED);
  assert.equal(resolveStatusPolicy({ otherStatus: 'unstable5' }).otherStatus, STATUS.UNSTABLE_5);
});

test('按“实验保留”策略生成的物质库里没有一个无结构方块能留下', () => {
  // The case this guards: the policy is about the default status of a composition without a
  // structure, and experimental carries no countdown and never spawns on its own, so a composition
  // that received it would occupy the board for the rest of the round.
  const library = generateLibrary({
    limits: { C: 2, H: 4, O: 2 },
    maxAtoms: 8,
    statusPolicy: { ...DEFAULT_STATUS_POLICY, otherStatus: 'experimental' },
  });
  const spillOver = library.substances.filter(
    (substance) => !hasRealStructure(substance.counts, library.elements),
  );
  assert.ok(spillOver.length > 0, '这个物质库必须含有无结构的组成');
  for (const substance of spillOver) {
    assert.equal(
      isSpillOverStatus(substance.status),
      true,
      `${substance.key} 必须能自己离开棋盘，实际状态 ${substance.status}`,
    );
    assert.ok(
      statusTicks(substance.status) > 0 || substance.status === STATUS.DISABLED,
      `${substance.key} 要么带倒计时，要么被禁用`,
    );
  }
});
