/**
 * Rules panel tests.
 *
 * The panel shown during a round is the only place a player is told what the round asks for, so the
 * tests here are about coverage and honesty rather than about wording: every configuration gets a
 * panel, the numbers in it are the ones that configuration really plays with, and no row describes a
 * rule the round does not play. The generic case is the point — every built in level is walked and
 * expected to be described from its own configuration, with no text written for it anywhere.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildAssets } from '../../src/core/config/assets.js';
import { configFromDefinition, createBaseConfig } from '../../src/core/config/index.js';
import { finiteLevel } from '../../src/core/config/levels.js';
import { listPresets, presetConfig } from '../../src/core/config/index.js';
import { createWorld } from '../../src/core/world.js';
import { UNSTABLE_STATUS_POLICIES } from '../../src/core/status-policy.js';
import { roundRules, rulesBlock } from '../../src/ui/round-rules.js';
import { installDomShim } from '../support/dom-shim.js';

/** The group names of a finite level's panel, in reading order. */
const FINITE_GROUPS = ['目标与原料', '合成', '物质与稳定'];

/** The group names of an endless round's panel, in reading order. */
const ENDLESS_GROUPS = ['目标与生成', '合成', '物质与稳定'];

/**
 * Read the countdown tier a configuration plays with, as the panel spells it out.
 *
 * The tier is a level parameter, so a test may not assume one: it is read from the configuration the
 * same way the panel reads it.
 *
 * @param {object} config Configuration object.
 * @returns {RegExp} Pattern matching the number of steps it survives.
 */
function tierOf(config) {
  const key = config.statusPolicy?.otherStatus ?? 'unstable3';
  const label = UNSTABLE_STATUS_POLICIES.find((entry) => entry.key === key)?.label ?? key;
  return new RegExp(`能留 ${label.replace(/[^\d]/g, '')} 步`);
}

/**
 * Build the rules of a configuration.
 *
 * @param {object} config Configuration object.
 * @returns {object} Rule groups.
 */
function rulesOf(config) {
  return roundRules(config, buildAssets(config).library);
}

/**
 * Read one group of a rules panel.
 *
 * @param {object} rules Rule groups.
 * @param {string} name Group name.
 * @returns {Array<{label: string, text: string}>} Rows.
 */
function rowsOf(rules, name) {
  const group = rules.groups.find((entry) => entry.name === name);
  assert.ok(group, `规则面板应当有「${name}」分组`);
  return group.rows;
}

/**
 * Read the row of one label.
 *
 * @param {object} rules Rule groups.
 * @param {string} name Group name.
 * @param {string} label Row label.
 * @returns {{label: string, text: string}} Row.
 */
function rowOf(rules, name, label) {
  const row = rowsOf(rules, name).find((entry) => entry.label === label);
  assert.ok(row, `「${name}」分组应当有「${label}」一行`);
  return row;
}

/**
 * Every finite level the game ships.
 *
 * @returns {Array<{key: string, config: object}>} Levels.
 */
function finiteLevels() {
  return listPresets()
    .map((preset) => ({ key: preset.key, config: presetConfig(preset.key) }))
    .filter(({ config }) => config.world?.mode === 'finite');
}

test('无尽玩法给出目标、生成与终点，不出现有限玩法的原料', () => {
  const rules = rulesOf(createBaseConfig());
  assert.deepEqual(rules.groups.map((group) => group.name), ENDLESS_GROUPS);
  assert.match(rowOf(rules, '目标与生成', '目标').text, /做出糖/);
  assert.match(rowOf(rules, '目标与生成', '生成').text, /C 1 · H 2 · O 1/);
  assert.match(rowOf(rules, '目标与生成', '终点').text, /不会结束/);
  assert.equal(rowsOf(rules, '目标与生成').some((row) => row.label === '原料总量'), false);
  // Undo is a rule of this round and is read from the configuration rather than from the mode.
  assert.match(rowOf(rules, '合成', '撤销').text, /最多可以撤销最近 5 步/);
});

test('有限玩法写出目标糖、原料倍数与原子去向', () => {
  const config = presetConfig('finite01');
  const world = createWorld(config, config.library.elements);
  const rules = rulesOf(config);
  assert.deepEqual(rules.groups.map((group) => group.name), FINITE_GROUPS);
  assert.equal(rowOf(rules, '目标与原料', '目标').text, `做出 ${world.targetKey} 就是通关；做出比它更深的糖也一样算过关`);
  const supply = rowOf(rules, '目标与原料', '原料总量').text;
  assert.match(
    supply,
    new RegExp(`^C ${world.stock[0]} · H ${world.stock[1]} · O ${world.stock[2]}，共 \\d+ 个原子`),
  );
  // How much may be lost is stated as counts rather than as a multiple: it is the difference between
  // what the level hands out and what the goal costs, which a player should not have to work out.
  const allowance = /共 (\d+) 个原子。做出目标要用 (\d+) 个，多出来的 (\d+) 个可以浪费。$/.exec(supply);
  assert.ok(allowance, `原料总量一行必须写出可以浪费的额度：${supply}`);
  assert.equal(Number(allowance[1]) - Number(allowance[2]), Number(allowance[3]));
  assert.equal(Number(allowance[2]), 4 * world.targetX, '目标用掉的原子数就是目标糖的原子数');
  assert.match(rowOf(rules, '目标与原料', '发放').text, /扣完不再补/);
  assert.match(rowOf(rules, '目标与原料', '浪费').text, /原子不够做出目标就只能重开/);
  // A finite round takes its atoms from the supply, so there is no generation rule to describe.
  assert.equal(rowsOf(rules, '目标与原料').some((row) => row.label === '生成'), false);
  assert.match(rowOf(rules, '合成', '撤销').text, /不留撤销历史/);
});

test('每一个内置关卡都由自己的配置描述出来', () => {
  const levels = finiteLevels();
  assert.ok(levels.length >= 3, '至少要有三个有限关卡');
  for (const { key, config } of levels) {
    const rules = rulesOf(config);
    const world = createWorld(config, config.library.elements);
    assert.ok(
      rowOf(rules, '目标与原料', '目标').text.includes(world.targetKey),
      `${key} 的目标糖必须写出来`,
    );
    // The supply line is the level's own stocks: a number that is not in the configuration cannot
    // appear in the panel, and a stock the configuration does have cannot be left out.
    const supply = rowOf(rules, '目标与原料', '原料总量').text;
    for (const [symbol, amount] of Object.entries(config.world.stocks)) {
      assert.ok(supply.includes(`${symbol} ${amount}`), `${key} 的原料必须写出 ${symbol} ${amount}`);
    }
  }
});

test('合成限制只在配置真的限制了物质权限时才出现', () => {
  const open = rulesOf(presetConfig('finite01'));
  assert.equal(rowsOf(open, '合成').some((row) => row.label === '合成限制'), false);
  assert.ok(rowOf(open, '合成', '合成条件'), '合成的成立条件必须写出来');
  assert.match(rowOf(open, '物质与稳定', '凑不成分子').text, tierOf(presetConfig('finite01')));

  const unproducible = rulesOf(presetConfig('finite03'));
  assert.match(rowOf(unproducible, '合成', '合成限制').text, /只合得出真实分子/);
  // Nothing unstable can come into being in such a level, so there is no countdown to describe and
  // the tier is not printed: it belongs to the configuration, but it never runs.
  const spill = rowOf(unproducible, '物质与稳定', '凑不成分子').text;
  assert.match(spill, /根本合不出来/);
  assert.equal(tierOf(presetConfig('finite03')).test(spill), false, '没有倒计时的关卡不得写档位');

  // The two policies no shipped level uses are still described correctly, which is what makes the
  // panel about the configuration rather than about the catalogue.
  for (const [policy, phrase] of [['spillOverInert', /凑不成分子不能再合/], ['knownMoleculeInert', /小分子不再参与合成/]]) {
    const config = configFromDefinition({
      key: 'probe',
      name: '探针',
      summary: '',
      ...finiteLevel({ targetX: 4, supplyScale: 3, policy }),
    });
    assert.match(rowOf(rulesOf(config), '合成', '合成限制').text, phrase, `${policy} 必须被描述出来`);
  }

  // A hand written configuration narrows substances without matching a named policy: the panel then
  // counts what was changed instead of claiming a policy the configuration does not play.
  const custom = presetConfig('finite01');
  const library = buildAssets(custom).library;
  const target = library.substances.find((substance) => substance.atoms > 1 && substance.canReact !== false);
  target.canReact = false;
  const rows = roundRules(custom, library).groups.flatMap((group) => group.rows);
  assert.match(rows.find((row) => row.label === '合成限制').text, /种物质的合成权限被改动/);
  // The labels are words a player uses, not the vocabulary of the implementation.
  for (const internal of ['成立', '物质库', '目标态']) {
    assert.equal(rows.some((row) => row.label === internal), false, `标签不得使用内部术语「${internal}」`);
  }
});

test('手动生成的配置说明这一局不会自动生成方块', () => {
  const manual = createBaseConfig();
  manual.spawn = { ...manual.spawn, timing: 'manual' };
  assert.match(rowOf(rulesOf(manual), '目标与生成', '生成').text, /不会自动生成新方块/);

  const finite = presetConfig('finite01');
  finite.spawn = { ...finite.spawn, timing: 'manual' };
  assert.match(rowOf(rulesOf(finite), '目标与原料', '生成').text, /不会自动生成新方块/);
});

test('自定义袋序列的配置不会被描述成比例生成', () => {
  const custom = createBaseConfig();
  custom.spawn = { ...custom.spawn, poolMode: 'custom', bagSequence: ['C', 'H2O', 'O'] };
  const text = rowOf(rulesOf(custom), '目标与生成', '生成').text;
  assert.match(text, /自己定的顺序/);
  assert.match(text, /3 个方块/);
  assert.equal(/比例/.test(text), false);
});

test('可用物质一行写的是这一局的元素与物质数', () => {
  const config = createBaseConfig();
  const library = buildAssets(config).library;
  assert.equal(
    rowOf(roundRules(config, library), '物质与稳定', '可用物质').text,
    `这一局用到 ${library.elements.join(' · ')}，一共 ${library.substances.length} 种物质`,
  );
  // The same panel built for a different configuration describes a different library, which is what
  // makes the row a description of the round rather than a written out fact.
  const other = presetConfig('atom');
  const otherLibrary = buildAssets(other).library;
  assert.notEqual(
    rowOf(roundRules(other, otherLibrary), '物质与稳定', '可用物质').text,
    rowOf(roundRules(config, library), '物质与稳定', '可用物质').text,
  );
});

test('原料不足目标的配置如实说明，而不是给出负的额度', () => {
  // A hand written configuration can hand out fewer atoms than the goal costs. It cannot be cleared,
  // but the panel is where that is visible, and a negative allowance would read as nonsense.
  const short = configFromDefinition({
    key: 'probe',
    name: '探针',
    summary: '',
    ...finiteLevel({ targetX: 6, supplyScale: 1 }),
  });
  short.world.stocks = { C: 1, H: 2, O: 1 };
  assert.match(
    rowOf(rulesOf(short), '目标与原料', '原料总量').text,
    /，共 4 个原子。做出目标要用 24 个原子，这份原料还差 20 个。$/,
  );
});

test('每一行都有非空标签与说明，标签短到能当词条读', () => {
  const configs = [createBaseConfig(), ...finiteLevels().map(({ config }) => config)];
  for (const config of configs) {
    const rules = rulesOf(config);
    const endless = config.world?.mode !== 'finite';
    assert.deepEqual(rules.groups.map((group) => group.name), endless ? ENDLESS_GROUPS : FINITE_GROUPS);
    for (const group of rules.groups) {
      assert.ok(group.rows.length > 0, `「${group.name}」分组不得为空`);
      for (const row of group.rows) {
        assert.ok(row.label.length > 0 && row.label.length <= 6, `标签过长：${row.label}`);
        assert.ok(row.text.length >= 8 && row.text.length <= 64, `${row.label} 的说明长度不合适：${row.text}`);
      }
    }
  }
});

test('规则面板渲染成一个分组一张定义列表', () => {
  const environment = installDomShim();
  try {
    const rules = rulesOf(presetConfig('finite02'));
    const block = rulesBlock(rules);
    assert.equal(block.className, 'rules');
    const groups = block.querySelectorAll('.rules-group');
    assert.equal(groups.length, rules.groups.length);
    rules.groups.forEach((group, index) => {
      assert.equal(groups[index].querySelectorAll('dl').length, 1, `「${group.name}」应当恰好有一张列表`);
      assert.deepEqual(
        groups[index].querySelectorAll('dt').map((node) => node.textContent),
        group.rows.map((row) => row.label),
      );
      assert.deepEqual(
        groups[index].querySelectorAll('dd').map((node) => node.textContent),
        group.rows.map((row) => row.text),
      );
    });
  } finally {
    environment.restore();
  }
});
