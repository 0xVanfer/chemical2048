/**
 * Finite world tests.
 *
 * A finite round is an economy, and an economy has to add up. The books are the supply that is left,
 * the atoms that have been placed, and the atoms that disappeared with a tile; the invariant that
 * ties them together is `placed - wasted == atoms on the board`, which holds from the first move to
 * the last and is what makes "how much has been lost" a fact rather than an impression.
 *
 * The endless world is tested for the opposite reason: every question about the supply has to answer
 * "no limit", because the mode has no budget at all.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canAfford,
  createWorld,
  describeWorld,
  familyFormula,
  isFiniteWorld,
  markTargetProduced,
  recordWaste,
  takeFromStock,
} from '../../src/core/world.js';
import { createBaseConfig } from '../../src/core/config/defaults.js';

/** Elements of the game, in the canonical order. */
const ELEMENTS = ['C', 'H', 'O'];

/**
 * Build a finite world.
 *
 * @param {object} [stocks] Supply per element symbol.
 * @param {number} [targetX] Depth of the target sugar.
 * @returns {object} World state.
 */
function finiteWorld(stocks = { C: 24, H: 48, O: 24 }, targetX = 6) {
  return createWorld({ world: { mode: 'finite', stocks, targetX } }, ELEMENTS);
}

test('无尽世界没有库存也没有目标', () => {
  const world = createWorld(createBaseConfig(), ELEMENTS);
  assert.equal(isFiniteWorld(world), false);
  assert.equal(world.targetKey, '');
  assert.equal(canAfford(world, [99, 99, 99]), true, '无尽世界永远付得起');
  assert.equal(takeFromStock(world, [99, 99, 99]), true);
  assert.deepEqual(world.stock, [0, 0, 0], '无尽世界不记库存');
  assert.deepEqual(describeWorld(world).placed, [0, 0, 0]);
});

test('有限世界按元素建立库存与目标', () => {
  const world = finiteWorld({ C: 24, H: 48, O: 24 }, 6);
  assert.equal(isFiniteWorld(world), true);
  assert.deepEqual(world.stock, [24, 48, 24]);
  assert.equal(world.targetKey, 'C6H12O6', '目标由深度算出化学式');
  assert.equal(world.clearedStep, null);
  assert.equal(describeWorld(world).remaining, 96);
});

test('目标化学式随深度线性增长', () => {
  assert.equal(familyFormula(ELEMENTS, 1), 'CH2O');
  assert.equal(familyFormula(ELEMENTS, 6), 'C6H12O6');
  assert.equal(familyFormula(ELEMENTS, 12), 'C12H24O12');
  assert.equal(familyFormula(ELEMENTS, 18), 'C18H36O18');
});

test('取料会扣库存并记账，付不起就不动账', () => {
  const world = finiteWorld({ C: 4, H: 8, O: 4 }, 1);
  assert.equal(canAfford(world, [1, 2, 1]), true);
  assert.equal(takeFromStock(world, [1, 2, 1]), true);
  assert.deepEqual(world.stock, [3, 6, 3]);
  assert.deepEqual(world.placed, [1, 2, 1]);

  assert.equal(canAfford(world, [4, 1, 1]), false, '碳不够时不能整笔取走');
  assert.equal(takeFromStock(world, [4, 1, 1]), false);
  assert.deepEqual(world.stock, [3, 6, 3], '失败的取料不得改动任何一本书');
  assert.deepEqual(world.placed, [1, 2, 1]);

  assert.equal(takeFromStock(world, [3, 6, 3]), true);
  assert.deepEqual(world.stock, [0, 0, 0]);
  assert.equal(canAfford(world, [1, 0, 0]), false, '取空之后连一个原子都拿不出来');
});

test('消失带走原子，且原子不会回到库存', () => {
  const world = finiteWorld({ C: 4, H: 8, O: 4 }, 1);
  takeFromStock(world, [1, 2, 1]);
  recordWaste(world, [1, 2, 1]);
  assert.deepEqual(world.wasted, [1, 2, 1]);
  assert.deepEqual(world.stock, [3, 6, 3], '浪费不会把原子还给库存');
  assert.deepEqual(world.placed, [1, 2, 1]);
  // The books add up: what was placed minus what was wasted is what the board still holds.
  assert.equal(world.placed[0] - world.wasted[0], 0);
});

test('目标只记一次，且只在有限世界里记', () => {
  const world = finiteWorld({ C: 24, H: 48, O: 24 }, 6);
  assert.equal(world.clearedStep, null);
  assert.equal(world.clearedKey, '', '开局没有通关组成');
  // The level asks for depth six, and the composition that reached it is what gets recorded: with a
  // target expressed as a depth, the sugar that cleared the level need not be the one asked for.
  assert.equal(markTargetProduced(world, 12, 'C7H14O7'), true, '第一次达到目标深度就是通关');
  assert.equal(world.clearedStep, 12);
  assert.equal(world.clearedKey, 'C7H14O7', '记录实际达到的那一级糖');
  assert.equal(markTargetProduced(world, 30), false, '同一局不会记第二次');
  assert.equal(world.clearedStep, 12, '通关步数保持第一次的取值');
  assert.equal(world.clearedKey, 'C7H14O7', '通关组成同样保持第一次的取值');

  // Without a composition the helper falls back to what the level asked for, which is what a caller
  // that only knows the depth can rely on.
  const plain = finiteWorld({ C: 24, H: 48, O: 24 }, 6);
  assert.equal(markTargetProduced(plain, 9), true);
  assert.equal(plain.clearedKey, 'C6H12O6');

  const endless = createWorld(createBaseConfig(), ELEMENTS);
  assert.equal(markTargetProduced(endless, 5), false, '无尽玩法没有通关');
  assert.equal(endless.clearedStep, null);
});
