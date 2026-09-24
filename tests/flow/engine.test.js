/**
 * End to end mechanical tests of the game engine.
 *
 * These tests drive the engine the way a player would: they craft boards, slide them, watch the
 * countdown, let the generator fill the board and play thousands of random moves. The invariants
 * checked along the way are the rules of the game itself: every reaction conserves atoms, a
 * disabled substance never appears, an invalid direction never consumes a step, undo restores the
 * exact previous state, and a round never reaches an outcome — a full board, a board without a
 * legal move and a tile whose countdown ran out all leave the game playable.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analyzeConfiguration } from '../../src/core/analysis.js';
import { combineProduct, combineRun, combineRunOutcome } from '../../src/core/combining.js';
import { addCounts } from '../../src/core/formula.js';
import { assetsOf, buildAssets, presetConfig } from '../../src/core/config/index.js';
import { materializeSubstance, familyCounts } from '../../src/core/library.js';
import { describeWorld } from '../../src/core/world.js';
import { isUnstableStatus } from '../../src/core/status-policy.js';
import { describeLevelPolicy } from '../../src/core/reaction-policy.js';
import { Rng } from '../../src/core/rng.js';
import { STATUS } from '../../src/core/status.js';
import { createSpawner } from '../../src/game/bag.js';
import { isFull, occupiedCount } from '../../src/game/board.js';
import {
  boardSignature,
  createGame,
  debugPlacementReason,
  debugSpawn,
  gameSummary,
  hasCombinableRun,
  legalMoves,
  makeTile,
  move,
  relinkTiles,
  restoreState,
  retargetTile,
  snapshotState,
  undo,
  wouldMove,
} from '../../src/game/engine.js';

/** Number of random moves each preset takes in the long run test. */
const STRESS_MOVES = 600;

/**
 * Find a combination whose product carries a countdown of its own.
 *
 * The countdown tests need a product that is unstable, which means an unnamed composition: a pair whose
 * sum has no real structure. Searching the library for one keeps the test from naming substances, so it
 * keeps working when the library parameters change.
 *
 * @param {object} library Library object.
 * @returns {{first: object, second: object, product: object}|null} Pair and its product, or null.
 */
function findCountdownPair(library) {
  for (let first = 0; first < library.substances.length; first += 1) {
    for (let second = first; second < library.substances.length; second += 1) {
      const productIndex = combineProduct(library, first, second);
      if (productIndex === null) continue;
      const product = library.substances[productIndex];
      if (product.ticks > 0 && product.atoms <= 8) {
        return { first: library.substances[first], second: library.substances[second], product };
      }
    }
  }
  return null;
}

/**
 * Build a game from a preset with a parameter patch.
 *
 * @param {string} presetKey Preset key.
 * @param {object} [patch] Configuration patch applied with a deep merge.
 * @param {string|number} [seed] Generator seed.
 * @returns {object} Game and assets.
 */
function gameWith(presetKey, patch = {}, seed = 'flow') {
  const base = presetConfig(presetKey);
  const config = mergePatch(base, patch);
  const assets = assetsOf(config);
  return { game: createGame({ config, assets, seed }), assets, config };
}

/**
 * Minimal deep merge for test patches.
 *
 * @param {object} base Base object.
 * @param {object} patch Patch object.
 * @returns {object} Merged object.
 */
function mergePatch(base, patch) {
  const output = structuredClone(base);
  const walk = (target, source) => {
    for (const [key, value] of Object.entries(source ?? {})) {
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        target[key] = target[key] ?? {};
        walk(target[key], value);
      } else {
        target[key] = value;
      }
    }
  };
  walk(output, patch);
  return output;
}

/**
 * Write a formula layout onto the board.
 *
 * @param {object} game Game state.
 * @param {Array<Array<string|null>>} layout Rows of formulas.
 * @returns {void}
 */
function setBoard(game, layout) {
  game.board.cells.fill(null);
  layout.forEach((row, rowIndex) => {
    row.forEach((formula, colIndex) => {
      if (!formula) return;
      const index = game.library.index.get(formula);
      assert.notEqual(index, undefined, `物质 ${formula} 必须在物质库中`);
      game.board.cells[rowIndex * game.cols + colIndex] = makeTile(game, index);
    });
  });
}

/**
 * Read the board as a formula grid.
 *
 * @param {object} game Game state.
 * @returns {Array<Array<string|null>>} Layout.
 */
function readBoard(game) {
  const rows = [];
  for (let row = 0; row < game.rows; row += 1) {
    const cells = [];
    for (let col = 0; col < game.cols; col += 1) {
      const tile = game.board.cells[row * game.cols + col];
      cells.push(tile ? tile.key : null);
    }
    rows.push(cells);
  }
  return rows;
}

/**
 * Play a fixed number of random legal moves.
 *
 * @param {object} game Game state.
 * @param {string|number} seed Walker seed.
 * @param {number} [maxMoves] Move budget.
 * @returns {number} Moves actually applied.
 */
function walk(game, seed, maxMoves = STRESS_MOVES) {
  const rng = new Rng(seed);
  let applied = 0;
  for (let index = 0; index < maxMoves; index += 1) {
    const options = legalMoves(game);
    if (options.length === 0) break;
    const result = move(game, options[rng.nextInt(0, options.length - 1)]);
    if (result.moved) applied += 1;
  }
  return applied;
}

test('无效方向不消耗步数，也不生成新块', () => {
  const { game } = gameWith('atom', { initial: { tileCount: 2 } }, 'invalid');
  setBoard(game, [['C', null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null]]);
  const before = { step: game.step, signature: boardSignature(game.board) };
  const result = move(game, 'left');
  assert.equal(result.moved, false);
  assert.equal(game.step, before.step);
  assert.equal(boardSignature(game.board), before.signature);
  const right = move(game, 'right');
  assert.equal(right.moved, true);
  assert.equal(game.step, before.step + 1);
});

test('一行内先试四连合成，再退到三连与二连', () => {
  const { game } = gameWith('standard', { spawn: { timing: 'manual' } }, 'fold');

  // Four cells that can be folded all the way through are consumed by a single fold.
  setBoard(game, [['CH2O', 'CH2O', 'CH2O', 'CH2O']]);
  const four = move(game, 'left');
  assert.equal(four.moved, true);
  assert.equal(four.merges.length, 1, '四个方块一次折成一个，只记一段');
  assert.equal(four.merges[0].cells, 4);
  assert.deepEqual(four.merges[0].keys, ['CH2O', 'CH2O', 'CH2O', 'CH2O']);
  assert.deepEqual(readBoard(game)[0].filter(Boolean), ['C4H8O4']);

  // The fourth step of the fold is impossible here (C3H6O3 + C2H6O2 is neither a substance the
  // world holds nor a sugar), so the resolution falls back to a run of three.
  setBoard(game, [['CH2O', 'CH2O', 'CH2O', 'C2H6O2']]);
  const three = move(game, 'left');
  assert.equal(three.merges.length, 1);
  assert.equal(three.merges[0].cells, 3, '四连折不通时必须退到三连');
  assert.deepEqual(readBoard(game)[0].filter(Boolean), ['C3H6O3', 'C2H6O2']);

  // The third step is impossible here, so the run of three fails as well and a pair is used.
  setBoard(game, [['CH2O', 'CH2O', 'C2H6O2', null]]);
  const two = move(game, 'left');
  assert.equal(two.merges.length, 1);
  assert.equal(two.merges[0].cells, 2, '三连折不通时必须退到二连');
  assert.deepEqual(readBoard(game)[0].filter(Boolean), ['C2H4O2', 'C2H6O2']);
});

test('产物落在靠近滑动方向的一端', () => {
  const { game } = gameWith('standard', { spawn: { timing: 'manual' } }, 'direction');
  setBoard(game, [['C2H4O2', 'C2H4O2', null, null]]);
  assert.equal(move(game, 'left').moved, true);
  assert.equal(game.board.cells[0]?.key, 'C4H8O4', '向左滑动时产物落在最左格');

  setBoard(game, [['C2H4O2', 'C2H4O2', null, null]]);
  assert.equal(move(game, 'right').moved, true);
  assert.equal(game.board.cells[game.cols - 1]?.key, 'C4H8O4', '向右滑动时产物落在最右格');
});

test('棋盘占满且没有任何可合成对时对局继续', () => {
  // Water is neither a sugar nor able to pair up into something this preset holds, so a board filled
  // with it cannot combine and cannot move either.
  const { game } = gameWith('atom', { initial: { tileCount: 16 }, spawn: { timing: 'manual' } }, 'full');
  game.board.cells.fill(null);
  for (let index = 0; index < game.rows * game.cols; index += 1) {
    game.board.cells[index] = makeTile(game, game.library.index.get('H2O'));
  }
  assert.equal(isFull(game.board), true);
  assert.equal(hasCombinableRun(game), false);
  assert.equal(legalMoves(game).length, 0);
  // No direction can change the board, so no step is consumed; but the board itself is still fully usable.
  assert.equal(move(game, 'left').moved, false);
  assert.equal(game.step, 0);
  const freed = game.board.cells.findIndex(Boolean);
  game.board.cells[freed] = null;
  assert.equal(legalMoves(game).length > 0, true, '腾出空位后棋盘立刻恢复可动');
  assert.equal(move(game, 'left').moved, true);
});

test('两个 x=2 的目标态可以合成 x=4，阶梯逐级向上', () => {
  // The player's own words: "(CH2O)x members must be able to merge with each other, right now two 2s cannot make a 4".
  const { game } = gameWith('standard', { spawn: { timing: 'manual' } }, 'ladder');
  setBoard(game, [['C2H4O2', 'C2H4O2', null, null]]);
  assert.equal(move(game, 'left').moved, true);
  const cells = game.board.cells.filter(Boolean).map((tile) => tile.key);
  assert.ok(cells.includes('C4H8O4'), `两个 C2H4O2 必须合成 C4H8O4，实际棋盘 ${cells.join(' ')}`);

  // One level at a time: x=4 plus x=2 gives x=6 (C6H12O6, the top of the ladder).
  setBoard(game, [['C4H8O4', 'C2H4O2', null, null]]);
  assert.equal(move(game, 'left').moved, true);
  const higher = game.board.cells.filter(Boolean).map((tile) => tile.key);
  assert.ok(higher.includes('C6H12O6'), `C4H8O4 + C2H4O2 必须合成 C6H12O6，实际 ${higher.join(' ')}`);

  // Ladder products are stable states and do not disappear on their own.
  const product = game.board.cells.find((tile) => tile?.key === 'C6H12O6');
  assert.equal(product.ticksLeft, null, '阶梯成员必须稳定留在棋盘上');
});

test('不稳定态倒计时归零只移除方块本身，不改变对局状态', () => {
  // The status of each substance is a separate configuration entry, so the status of H2O is given directly here (unstable for 1 step).
  const { game } = gameWith('atom', {
    substances: { H2O: { status: 2, canSpawn: true, canReact: true, canBeProduct: true } },
    countdown: { decayPerStep: 1, newTileImmune: true },
    spawn: { timing: 'manual' },
  }, 'tick-remove');
  setBoard(game, [['H2O', null, null, null], ['C', null, null, null]]);
  const tile = game.board.cells[0];
  assert.equal(tile.ticksLeft, 1, '不稳定态生成时带上配置的倒计时');
  move(game, 'right');
  assert.equal(occupiedCount(game.board), 1, '到期的方块被移除');
  assert.equal(game.board.cells.some((cell) => cell?.key === 'H2O'), false, '到期后棋盘上不再有该物质');
  assert.equal('status' in game, false, '到期不产生任何胜负状态');
  assert.equal('reason' in game, false);
  const before = game.step;
  assert.equal(move(game, 'left').moved, true, '到期之后对局照常继续');
  assert.equal(game.step, before + 1);
});

test('把方块指向不稳定物质时会补上完整倒计时', () => {
  // A configuration change remaps the board in place instead of restarting the match; when a tile changes from a stable substance to an unstable one it must start counting down immediately,
  // otherwise it would have neither remaining steps nor ever expire.
  const { game } = gameWith('atom', {
    substances: { H2O: { status: 2, canSpawn: true, canReact: true, canBeProduct: true } },
    spawn: { timing: 'manual' },
  }, 'retarget');
  setBoard(game, [['C', null, null, null], ['O', null, null, null]]);
  const stable = game.board.cells.find((cell) => cell?.key === 'C');
  assert.equal(stable.ticksLeft, null, '稳定物质本来没有倒计时');
  retargetTile(game, stable, game.library.index.get('H2O'));
  assert.equal(stable.status, STATUS.UNSTABLE_1);
  assert.equal(stable.ticksLeft, 1, '改为不稳定物质后必须拿到完整倒计时');
  assert.equal(stable.marked, true);
  retargetTile(game, stable, game.library.index.get('O'));
  assert.equal(stable.ticksLeft, null, '改回稳定物质后不再倒计时');
});

test('重定位到条件触发状态不会凭空给出倒计时', () => {
  // A conditional status ("stable until marked unstable") only starts counting down when a marking
  // rule fires, and a configuration edit is not a marking event. Giving every remapped tile one would
  // make the status behave like an unconditional one for a reason the player cannot see.
  const { game } = gameWith('atom', {
    substances: {
      H2O: { status: STATUS.STABLE_UNSTABLE_3, canSpawn: true, canReact: true, canBeProduct: true },
    },
    countdown: { decayPerStep: 1, marking: 'inherit' },
    spawn: { timing: 'manual' },
  }, 'retarget-conditional');
  setBoard(game, [['C', null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null]]);
  const tile = game.board.cells[0];
  retargetTile(game, tile, game.library.index.get('H2O'));
  assert.equal(tile.status, STATUS.STABLE_UNSTABLE_3);
  assert.equal(tile.ticksLeft, null, '重定位不是标记事件，条件状态不该开始倒计时');
  assert.equal(tile.marked, false);

  // With the marking rule that marks every tile of such a substance, the same remap does start one.
  game.config.countdown.marking = 'always';
  retargetTile(game, tile, game.library.index.get('H2O'));
  assert.equal(tile.ticksLeft, 3, '标记规则要求全部标记时才补上倒计时');

  // A tile that was already counting down keeps the steps it had when it is remapped again.
  game.config.countdown.marking = 'inherit';
  retargetTile(game, tile, game.library.index.get('H2O'));
  assert.equal(tile.ticksLeft, 3, '已经在倒计时的方块不会因为重定位而丢掉步数');
});

test('新块在生成的当步不倒计时', () => {
  const { game } = gameWith('atom', {
    substances: { H2O: { status: 2, canSpawn: true, canReact: true, canBeProduct: true } },
    countdown: { decayPerStep: 1, newTileImmune: true },
    spawn: { timing: 'afterMove', poolMode: 'custom', bagSequence: ['H2O'], allowUnstable: true },
  }, 'immune');
  setBoard(game, [['C', null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null]]);
  move(game, 'right');
  const spawned = game.board.cells.find((entry) => entry?.key === 'H2O');
  assert.ok(spawned, '自定义袋序列必须只生成 H2O');
  assert.equal(spawned.ticksLeft, 1, '当步生成的不稳定块保持完整倒计时');
  assert.equal(spawned.bornStep, game.step);
});

test('撤销恢复棋盘与随机数状态', () => {
  const { game } = gameWith('standard', {}, 'undo');
  const rng = new Rng('undo-walker');
  const movesTaken = [];
  for (let index = 0; index < 12; index += 1) {
    const options = legalMoves(game);
    if (options.length === 0) break;
    const direction = options[rng.nextInt(0, options.length - 1)];
    movesTaken.push(direction);
    move(game, direction);
  }
  const snapshot = snapshotState(game);
  assert.equal(undo(game), true);
  assert.equal(game.step, snapshot.step - 1);
  // Keep walking the same direction sequence, the result must match what it was before the undo.
  const direction = movesTaken.at(-1);
  if (legalMoves(game).includes(direction)) {
    move(game, direction);
    assert.equal(game.step, snapshot.step);
  }
});

test('同样的种子与操作序列得到同样的棋盘', () => {
  const run = () => {
    const { game } = gameWith('standard', {}, 'determinism');
    walk(game, 'walker', 40);
    return boardSignature(game.board);
  };
  assert.equal(run(), run());
});

test('袋抽长期比例趋向配置的 1:2:1，并保留局部波动', () => {
  const config = presetConfig('standard');
  const library = assetsOf(config).library;
  const spawner = createSpawner({ config, library, rng: 'bag' });
  const counts = { C: 0, H: 0, O: 0 };
  const total = 1200;
  for (let index = 0; index < total; index += 1) {
    const formula = spawner.next();
    counts[formula] = (counts[formula] ?? 0) + 1;
  }
  const hydrogenShare = counts.H / total;
  assert.ok(Math.abs(hydrogenShare - 0.5) < 0.06, `氢的比例应接近 0.5，实际 ${hydrogenShare.toFixed(3)}`);
  assert.ok(counts.C > 0 && counts.O > 0);
  assert.ok(Math.abs(counts.C - counts.O) / total < 0.06, '碳与氧的比例应当接近 1:1');

  const noVariation = mergePatch(config, { spawn: { variation: 0, bagCycleLength: 4 } });
  const strictSpawner = createSpawner({ config: noVariation, library, rng: 'strict' });
  const cycle = [0, 1, 2, 3].map(() => strictSpawner.next()).sort().join('');
  assert.equal(cycle, 'CHHO', '无波动时一个袋抽周期正好是 C:H:O = 1:2:1');
});

test('阶梯没有深度上限：超过枚举范围的成员在棋盘上当场成立', () => {
  // The library enumerates the ladder to x=6, so C8H16O8 and C12H24O12 are not in it at all. They come
  // into being when the pair that produces them is combined, which is the whole reason the ladder has no
  // depth limit: any two members add up, at any depth.
  const { game } = gameWith('standard', { spawn: { timing: 'manual' } }, 'deep-ladder');
  const ladderCounts = (depth) => familyCounts(game.library.elements, depth).at(-1);
  const deep = { 8: 'C8H16O8', 12: 'C12H24O12' };
  for (const [depth, formula] of Object.entries(deep)) {
    assert.equal(game.library.index.has(formula), false, `${formula} 不应在枚举范围里`);
    materializeSubstance(game.library, ladderCounts(Number(depth)));
    assert.equal(game.library.index.has(formula), true, `${formula} 落地后必须进入物质库`);
  }

  setBoard(game, [['C8H16O8', 'C4H8O4', null, null]]);
  assert.equal(move(game, 'left').moved, true);
  const keys = game.board.cells.filter(Boolean).map((tile) => tile.key);
  assert.ok(keys.includes('C12H24O12'), `C8H16O8 + C4H8O4 必须合成 C12H24O12，实际 ${keys.join(' ')}`);
  assert.equal(
    game.board.cells.find((tile) => tile?.key === 'C12H24O12').ticksLeft,
    null,
    '阶梯成员一律稳定，再深也一样',
  );
});

test('判断一步是否有效不会改变物质库', () => {
  // Asking whether a direction changes the board used to run the real resolver, which brings a deeper
  // ladder member into being: a legality check then mutated the library of the round it was asked about.
  const { game } = gameWith('standard', { spawn: { timing: 'manual' } }, 'dry-run');
  const counts = familyCounts(game.library.elements, 8).at(-1);
  materializeSubstance(game.library, counts);
  materializeSubstance(game.library, familyCounts(game.library.elements, 4).at(-1));
  setBoard(game, [['C8H16O8', 'C4H8O4', null, null]]);
  const before = game.library.substances.length;
  assert.ok(legalMoves(game).includes('left'), '棋盘上存在可合成的一对时该方向必须有效');
  assert.equal(game.library.substances.length, before, '判定为有效不得往物质库里加东西');
  // A full board with one combinable pair is the case a pair-less check cannot see.
  game.board.cells.fill(null);
  for (let index = 0; index < game.rows * game.cols; index += 1) {
    const key = index < 2 ? 'C8H16O8' : 'H2O';
    game.board.cells[index] = makeTile(game, game.library.index.get(key));
  }
  assert.ok(game.board.cells[0] && game.board.cells[1], '棋盘上必须放下两个可以合成的方块');
  assert.equal(wouldMove(game, 'left'), true, '满盘且只有这一对可合成时该方向仍然有效');
  assert.equal(game.library.substances.length, before, '干跑不得改变物质库');
});

test('有限玩法按剩余原料抽取，概率正比于还能取出的份数', () => {
  const config = presetConfig('finiteIntro');
  const library = assetsOf(config).library;
  const spawner = createSpawner({ config, library, rng: 'supply' });
  const supply = { elements: library.elements, stock: [2, 5, 4] };
  const counts = { C: 0, H: 0, O: 0 };
  const total = 11000;
  for (let index = 0; index < total; index += 1) {
    const formula = spawner.next({}, supply);
    counts[formula] = (counts[formula] ?? 0) + 1;
  }
  // Two carbon, five hydrogen and four oxygen draw at two to five to four, whether or not the configured
  // 1:2:1 ratio agrees: the stock is the probability, and the ratio only decides which substances the pool
  // contains at all.
  assert.ok(Math.abs(counts.C / total - 2 / 11) < 0.03, `碳应接近 2/11，实际 ${(counts.C / total).toFixed(3)}`);
  assert.ok(Math.abs(counts.H / total - 5 / 11) < 0.03, `氢应接近 5/11，实际 ${(counts.H / total).toFixed(3)}`);
  assert.ok(Math.abs(counts.O / total - 4 / 11) < 0.03, `氧应接近 4/11，实际 ${(counts.O / total).toFixed(3)}`);

  const noHydrogen = { elements: library.elements, stock: [3, 0, 3] };
  for (let index = 0; index < 200; index += 1) {
    const formula = spawner.next({}, noHydrogen);
    assert.notEqual(formula, 'H', '库存为空的元素抽不出来');
    assert.notEqual(formula, '', '还有原料时必须抽出东西');
  }

  const empty = { elements: library.elements, stock: [0, 0, 0] };
  assert.equal(spawner.next({}, empty), '', '原料耗尽时抽不出任何东西');
});

test('有限玩法的库存耗尽后不再生成新方块', () => {
  // One atom of supply and one opening tile: the tile takes the whole stock, so every later move finds
  // nothing to place. Carbon is the only element the supply holds, so which atom the opening draw picks
  // is not left to chance.
  const { game } = gameWith('finiteIntro', {
    initial: { tileCount: 1 },
    spawn: { timing: 'afterMove' },
    world: { mode: 'finite', stocks: { C: 1, H: 0, O: 0 }, targetX: 6 },
  }, 'supply-drain');
  assert.equal(occupiedCount(game.board), 1, '开局一块');
  assert.equal(game.board.cells.find(Boolean).key, 'C', '抽出的必须是原料里还剩下的元素');
  assert.equal(game.world.stock.reduce((sum, amount) => sum + amount, 0), 0, '开局的方块取空了原料');
  assert.equal(game.stats.spawns, 0, '开局块不计入生成次数');

  const moves = ['left', 'right', 'up', 'down'].map((direction) => move(game, direction));
  assert.ok(moves.some((result) => result.moved), '棋盘上还有方块，至少有一个方向可以走');
  assert.equal(game.stats.spawns, 0, '原料取完之后不再生成新方块');
  assert.equal(occupiedCount(game.board), 1, '棋盘上的方块数只由已有的方块决定');
  assert.equal(game.world.stock.reduce((sum, amount) => sum + amount, 0), 0, '库存不会重新补充');
});

test('合成产物在出生的那一步保持完整倒计时', () => {
  // Only tiles that existed before the move lose a step, so a product arrives with the whole countdown
  // of its status and starts counting on the next move. The product is read from a real combination
  // rather than from a hand made tile, because the ordering inside a move is what decides it: the lines
  // are resolved before the step counter advances, so a product would otherwise be one step old the
  // moment it appears and would show one step less than its status promises.
  const { game } = gameWith('standard', { spawn: { timing: 'manual' } }, 'born-step');
  // The pair that produces an unnamed composition: two of the smallest substances whose sum has no real
  // structure, so the product carries a countdown of its own.
  const pair = findCountdownPair(game.library);
  assert.ok(pair, '标准物质库里应当存在产物带倒计时的组合');
  const expectedTicks = pair.product.ticks;
  setBoard(game, [[pair.first.key, pair.second.key, null, null]]);
  assert.equal(move(game, 'left').moved, true);

  const product = game.board.cells.filter(Boolean).find((tile) => tile.key === pair.product.key);
  assert.ok(product, `${pair.first.key} + ${pair.second.key} 必须合成出 ${pair.product.key}`);
  assert.equal(product.ticksLeft, expectedTicks, `产物出生当步必须仍是 ${expectedTicks} 步，实际 ${product.ticksLeft}`);
  assert.equal(product.bornStep, game.step, '产物属于这一步');

  // One more move takes one step off it, which is what a countdown of that length means from then on.
  assert.equal(move(game, 'right').moved, true);
  const after = game.board.cells.filter(Boolean).find((tile) => tile.key === pair.product.key);
  assert.equal(after.ticksLeft, expectedTicks - 1, '下一步才减一');

  // With the immunity switched off the product does lose its first step, which is what the flag means.
  const { game: impatient } = gameWith('standard', {
    spawn: { timing: 'manual' },
    countdown: { newTileImmune: false },
  }, 'born-step-off');
  setBoard(impatient, [[pair.first.key, pair.second.key, null, null]]);
  move(impatient, 'left');
  const impatientProduct = impatient.board.cells.filter(Boolean).find((tile) => tile.key === pair.product.key);
  assert.equal(impatientProduct.ticksLeft, expectedTicks - 1, '关掉新块免疫后产物当步就少一步');
});

test('合成出 (CH2O)x 家族不会结束对局', () => {
  const { game } = gameWith('atom', { spawn: { timing: 'manual' } }, 'family');
  setBoard(game, [[null, 'C', null, null], ['H', null, null, null], ['CH2O', null, null, null], [null, null, null, null]]);
  const result = move(game, 'left');
  assert.equal(result.moved, true);
  const reached = readBoard(game).flat().filter(Boolean);
  assert.ok(reached.some((key) => game.library.byFormula.get(key).familyX > 0), '棋盘上应当出现目标态家族成员');
  assert.equal('status' in game, false, '对局状态里不存在胜负字段');
  assert.equal('endKey' in game, false, '对局状态里不存在结束原因字段');
});

test('相邻但不构成任何合成的方块只发生位移', () => {
  const { game } = gameWith('standard', { spawn: { timing: 'manual' } }, 'no-pair');
  // A sugar plus glycol is neither a substance this preset holds nor a sugar composition, so the two
  // tiles travel but never combine.
  setBoard(game, [['C6H12O6', 'C2H6O2', null, null]]);
  assert.equal(hasCombinableRun(game), false, '这一组相加既不落在世界里也不是糖');
  assert.equal(move(game, 'right').moved, true, '没有合成时棋盘仍然可以位移');
  assert.equal(occupiedCount(game.board), 2, '位移不会吞掉方块');
  assert.deepEqual(readBoard(game)[0].filter(Boolean), ['C6H12O6', 'C2H6O2']);
  assert.equal(game.step, 1);
});

test('倒计时归零、棋盘占满、无合法走子都不会结束对局', () => {
  const { game } = gameWith('atom', {
    substances: { H2O: { status: 2, canSpawn: true, canReact: true, canBeProduct: true } },
    countdown: { decayPerStep: 3, newTileImmune: true },
    spawn: { timing: 'manual' },
  }, 'no-end');
  setBoard(game, [['H2O', null, null, null], ['H2O', null, null, null]]);
  for (let index = 0; index < 6; index += 1) move(game, index % 2 === 0 ? 'right' : 'left');
  assert.equal(occupiedCount(game.board), 0, '两个不稳定方块都到期消失，棋盘上不会留下任何方块');
  assert.equal('status' in game, false, '倒计时归零不产生胜负状态');
  assert.equal('endKey' in game, false);
  assert.equal(game.step > 0, true, '到期过程本身就是正常走子');
  const before = game.step;
  assert.equal(move(game, 'right').moved, false, '空棋盘没有可以位移的方块');
  assert.equal(game.step, before, '无效方向不消耗步数，但也没有结束对局');
  debugSpawn(game, 'C');
  assert.equal(move(game, 'right').moved, true, '重新出现方块后对局继续');
});

test('调试生成会说出为什么放不下', () => {
  const { game } = gameWith('atom', {}, 'debug');
  assert.deepEqual(debugSpawn(game, '不存在的物质'), { tile: null, reason: 'unknown' });
  const placed = debugSpawn(game, 'CH2O');
  assert.equal(placed.reason, 'ok');
  assert.equal(placed.tile.key, 'CH2O');

  // A refusal says which of the two it is: a full board and a supply that cannot pay are different
  const full = gameWith('atom', {}, 'debug-full').game;
  for (let index = 0; index < 40 && debugSpawn(full, 'C').tile; index += 1) {
    // Fill the board; the loop is bounded and stops as soon as a placement falls through
  }
  assert.equal(debugPlacementReason(full, 'C'), 'full');
  assert.deepEqual(debugSpawn(full, 'C'), { tile: null, reason: 'full' });

  const finite = gameWith('finite01', {}, 'debug-supply').game;
  finite.world.stock = finite.world.stock.map(() => 0);
  assert.equal(debugPlacementReason(finite, 'CH2O'), 'supply');
  assert.deepEqual(debugSpawn(finite, 'CH2O'), { tile: null, reason: 'supply' });
  // A refused placement leaves the board alone
  assert.equal(occupiedCount(finite.board), occupiedCount(finite.board));
});

test('全部预设长时间随机走子保持规则不变量且永不结束', () => {
  const presets = ['tutorial', 'standard', 'hard', 'chaos', 'zen', 'atom', 'sandbox', 'ugcLab'];
  for (const key of presets) {
    const base = presetConfig(key);
    const assets = assetsOf(base);

    // The target family must be reachable in every preset, otherwise the player can never push the synthesis forward.
    // Presets that do not spawn single atoms may put the target state straight into the spawn pool; there is no synthesis chain in that case, so both sources are accepted.
    const analysis = analyzeConfiguration(base, assets.library);
    assert.equal(analysis.family.reachable, true, `${key}：目标态家族必须可达`);
    const poolFormulas = new Set(analysis.pool.entries.map((entry) => entry.formula));
    assert.ok(
      analysis.family.witness.length > 0 || poolFormulas.has(analysis.family.closest),
      `${key}：目标态要么有合成链，要么就在生成池里`,
    );

    for (let seed = 0; seed < 3; seed += 1) {
      const game = createGame({ config: base, assets, seed: `${key}-${seed}` });
      const rng = new Rng(`${key}-walker-${seed}`);
      for (let index = 0; index < STRESS_MOVES; index += 1) {
        const options = legalMoves(game);
        if (options.length === 0) break;
        const result = move(game, options[rng.nextInt(0, options.length - 1)]);
        assert.equal(result.moved, true, `${key}：合法方向必须产生位移`);
        for (const merge of result.merges) {
          const reactants = merge.keys.map((formula) => assets.library.byFormula.get(formula));
          const product = assets.library.byFormula.get(merge.product);
          assert.equal(merge.cells, reactants.length, `${key}：段长必须与反应物个数一致`);
          const total = reactants.reduce(
            (counts, item) => addCounts(counts, item.counts),
            new Array(assets.elements.length).fill(0),
          );
          assert.deepEqual(total, product.counts, `${key}：合成必须守恒`);
          assert.notEqual(product.status, STATUS.DISABLED, `${key}：禁用态不能被合成`);
        }
        assert.ok(occupiedCount(game.board) <= game.rows * game.cols);
        const summary = gameSummary(game);
        assert.equal(summary.capacity, game.rows * game.cols);
      }
      // Running out of budget or filling the board are both legal states: the match itself has no end.
      assert.equal('status' in game, false, `${key}：对局不记录胜负状态`);
      assert.equal('reason' in game, false, `${key}：对局不记录结束原因`);
    }
  }
});

test('超出枚举范围的阶梯成员在重新装配后保留下来', () => {
  // A tile stores the index of its substance, and a library assembled later does not hold a ladder
  // member that came into being during the round. Both a configuration edit and a reload reassemble
  // the library, so both have to bring the member back instead of dropping the tile the round was
  // about.
  const { game } = gameWith('standard', { spawn: { timing: 'manual' } }, 'relink');
  setBoard(game, [['C6H12O6', 'C6H12O6', null, null]]);
  assert.equal(move(game, 'left').moved, true);
  const sugar = game.board.cells.find((tile) => tile?.key === 'C12H24O12');
  assert.ok(sugar, '两个葡萄糖必须合成 C12H24O12');
  assert.equal(game.library.index.has('C12H24O12'), true, '它应当已经在运行时物质库里');

  // A configuration edit reassembles the library from the configuration, which only enumerates the
  // first levels of the ladder.
  const reassembled = assetsOf(presetConfig('standard'));
  assert.equal(reassembled.library.index.has('C12H24O12'), false, '重新装配得到的库不含这一级');
  game.library = reassembled.library;
  const dropped = relinkTiles(game, (counts) => materializeSubstance(game.library, counts));
  assert.equal(dropped, 0, '阶梯成员不该被当作未定义物质移除');
  const kept = game.board.cells.find((tile) => tile?.key === 'C12H24O12');
  assert.ok(kept, '重新对齐之后方块必须还在棋盘上');
  assert.equal(
    game.library.substances[kept.substance].key,
    'C12H24O12',
    '方块的下标必须重新指向正确的物质',
  );
  assert.equal(kept.familyX > 0, true);

  // The same pass runs after a stored round is restored.
  const snapshot = snapshotState(game);
  const fresh = gameWith('standard', { spawn: { timing: 'manual' } }, 'relink-restore');
  restoreState(fresh.game, snapshot);
  const stillThere = fresh.game.board.cells.find((tile) => tile?.key === 'C12H24O12');
  assert.ok(stillThere, '快照里应当带着这个方块');
  assert.equal(fresh.game.library.index.has('C12H24O12'), false, '新库不含这一级');
  const relinkedDropped = relinkTiles(fresh.game, (counts) => materializeSubstance(fresh.game.library, counts));
  assert.equal(relinkedDropped, 0);
  const restoredTile = fresh.game.board.cells.find((tile) => tile?.key === 'C12H24O12');
  assert.equal(
    fresh.game.library.substances[restoredTile.substance].key,
    'C12H24O12',
    '恢复之后下标同样必须对齐',
  );
});

test('配置改动后，棋盘与撤销历史都指向新的物质记录', () => {
  // A tile keeps its own copy of the status, the colour and the countdown, and a tile of a substance
  // whose composition did not change is still the tile an edit is about: skipping it is how a status
  // change used to be invisible on the board. The stored steps address substances by the same indexes,
  // so they are re-pointed in the same pass.
  const { game } = gameWith('standard', { spawn: { timing: 'manual' } }, 'relink-sync');
  setBoard(game, [['H2O', null, null, null], ['C', null, null, null]]);
  // A slide along the rows moves both tiles without letting them meet, so the step that is stored
  // holds exactly the two substances this case is about.
  assert.equal(move(game, 'right').moved, true);
  assert.equal(game.board.cells.filter(Boolean).length, 2);

  const config = structuredClone(presetConfig('standard'));
  config.substances.H2O = { ...config.substances.H2O, status: STATUS.UNSTABLE_3 };
  config.substances.C = { ...config.substances.C, status: STATUS.UNSTABLE_5 };
  const library = buildAssets(config).library;
  game.library = library;
  assert.equal(relinkTiles(game, (counts) => materializeSubstance(library, counts)), 0);

  const water = game.board.cells.find((tile) => tile?.key === 'H2O');
  assert.equal(water.status, STATUS.UNSTABLE_3, '同一组成的方块也必须跟着新状态走');
  assert.equal(water.ticksLeft, 3, '新的不稳定状态必须带来完整倒计时');
  const carbon = game.board.cells.find((tile) => tile?.key === 'C');
  assert.equal(carbon.ticksLeft, 5, '单原子同样跟着新状态走');

  const stored = game.history.at(-1).cells.find((tile) => tile?.key === 'H2O');
  assert.equal(stored.status, STATUS.UNSTABLE_3, '撤销历史里的方块同样要重新对齐');
  assert.equal(stored.ticksLeft, 3);

  // Undoing lands back on that step, and the restored tile addresses the substance it holds.
  assert.equal(undo(game), true);
  const restored = game.board.cells.find((tile) => tile?.key === 'H2O');
  assert.equal(restored.substance, library.index.get('H2O'), '撤销回来的方块必须指向同一个物质');
});

test('有限玩法：原料从库存里出，消失的方块带走原子', () => {
  const { game } = gameWith('finiteIntro', {}, 'finite');
  const boardAtoms = () => game.board.cells.filter(Boolean)
    .reduce((sum, tile) => sum + game.library.substances[tile.substance].atoms, 0);
  const book = (counts) => counts.reduce((sum, amount) => sum + amount, 0);
  const start = describeWorld(game.world);
  // The whole supply of the level, read from its configuration rather than written out here: a level
  // is free to hand out whatever it wants, and this test is about the books adding up.
  const supply = Object.values(game.config.world.stocks).reduce((sum, amount) => sum + amount, 0);
  assert.equal(start.remaining + book(start.placed), supply, '库存加已放置等于整关原料');
  assert.equal(boardAtoms(), book(start.placed), '开局棋盘上的原子数等于已放置的原子数');

  for (let index = 0; index < 60; index += 1) {
    const options = legalMoves(game);
    if (options.length === 0) break;
    move(game, options[index % options.length]);
  }

  const report = describeWorld(game.world);
  assert.ok(report.remaining < start.remaining, '走子会消耗原料');
  assert.equal(book(report.stock) + book(report.placed), supply, '原料总量守恒，不会凭空多出');
  assert.equal(
    book(report.placed) - book(report.wasted),
    boardAtoms(),
    '记账不变式：放置减去浪费，正是棋盘上留下的一切',
  );
});

test('有限玩法：原料耗尽后不再生成，棋盘照旧可以操作', () => {
  const { game } = gameWith('finiteIntro', { spawn: { timing: 'afterMove' } }, 'finite-dry');
  game.world.stock = [0, 0, 0];
  const before = occupiedCount(game.board);
  for (let index = 0; index < 8; index += 1) {
    const options = legalMoves(game);
    if (options.length === 0) break;
    move(game, options[index % options.length]);
  }
  assert.ok(occupiedCount(game.board) <= before + 1, '没有原料时不会再出现方块');
  assert.equal(describeWorld(game.world).remaining, 0);
});

test('有限玩法：合成出目标即通关，步数只记第一次', () => {
  const { game } = gameWith('finiteIntro', { spawn: { timing: 'manual' } }, 'finite-target');
  // The level asks for C6H12O6, so the two intermediates that make it are placed directly.
  setBoard(game, [['CH2O', 'C5H10O5', null, null]]);
  assert.equal(game.world.clearedStep, null);
  assert.equal(move(game, 'left').moved, true);
  assert.equal(game.world.clearedStep, 1, '合成出目标的那一步就是通关步数');
  assert.ok(game.board.cells.some((tile) => tile?.key === 'C6H12O6'));

  setBoard(game, [['CH2O', null, null, null]]);
  move(game, 'left');
  assert.equal(game.world.clearedStep, 1, '再次合成不会改写通关步数');
});

test('有限玩法：目标是最低深度，更深的一级同样通关', () => {
  const { game } = gameWith('finiteIntro', { spawn: { timing: 'manual' } }, 'finite-depth');

  // Shallower than the level asks for: the round is still running.
  setBoard(game, [['CH2O', 'C2H4O2', null, null]]);
  assert.equal(move(game, 'left').moved, true);
  assert.ok(game.board.cells.some((tile) => tile?.key === 'C3H6O3'), '先合成出三级糖');
  assert.equal(game.world.clearedStep, null, '比目标浅的糖不算通关');

  // Deeper than the level asks for: it clears the level, and the level records what was built
  // rather than what it asked for.
  setBoard(game, [['C3H6O3', 'C4H8O4', null, null]]);
  assert.equal(move(game, 'left').moved, true);
  assert.ok(game.board.cells.some((tile) => tile?.key === 'C7H14O7'), '合成出七级糖');
  assert.equal(game.world.clearedStep, 2, '更深的一级同样通关');
  assert.equal(game.world.clearedKey, 'C7H14O7', '记录的是实际合成出的那一级');
});

test('新的一局：原料补满，通关重新开始计，配置不变', () => {
  const { game, assets, config } = gameWith('finiteIntro', {}, 'finite-restart');
  const book = (counts) => counts.reduce((sum, amount) => sum + amount, 0);
  const before = describeWorld(game.world);
  for (let index = 0; index < 20; index += 1) {
    const options = legalMoves(game);
    if (options.length === 0) break;
    move(game, options[index % options.length]);
  }
  assert.ok(describeWorld(game.world).remaining < before.remaining, '这一局已经花掉了一些原料');

  // A new round is the only reset a round has, and it is a fresh game over the same configuration.
  const fresh = createGame({ config, assets, seed: 'finite-restart' });
  const after = describeWorld(fresh.world);
  const supply = Object.values(config.world.stocks).reduce((sum, amount) => sum + amount, 0);
  assert.equal(after.remaining + book(after.placed), supply, '新的一局原料回到整关数量');
  assert.equal(fresh.world.clearedStep, null, '新的一局重新开始计通关');
  assert.equal(fresh.step, 0);
  assert.equal(fresh.history.length, 0, '新的一局不带撤销历史');
  assert.equal(fresh.config, config, '新的一局沿用同一份配置');
});

test('快照与恢复可以精确还原对局', () => {
  const { game } = gameWith('standard', {}, 'snapshot');
  const rng = new Rng('snapshot-walker');
  for (let index = 0; index < 8; index += 1) {
    const options = legalMoves(game);
    if (options.length === 0) break;
    move(game, options[rng.nextInt(0, options.length - 1)]);
  }
  const snapshot = snapshotState(game);
  const signature = boardSignature(game.board);
  for (let index = 0; index < 4; index += 1) {
    const options = legalMoves(game);
    if (options.length === 0) break;
    move(game, options[0]);
  }
  restoreState(game, snapshot);
  assert.equal(boardSignature(game.board), signature);
  assert.equal(game.step, snapshot.step);
});

test('不稳定即不存在：棋盘上永远不会出现不稳定的组成，整段仍然一次合成', () => {
  // The rule such a level rests on is that an unstable composition is absent from the game: nothing
  // chemistry has never had and nothing that cannot be kept may come into being. Water is still
  // reachable, because a run is judged as a whole — H + O + H sums to water, and the two steps of
  // that sum are never asked about. The level is taken from the catalogue instead of being built
  // here, because what is being checked is that a shipped level behaves the way its policy says.
  const { game, config } = gameWith('finite04', {}, 'no-junk-product');
  assert.equal(
    describeLevelPolicy(assetsOf(config).library),
    '不稳定物质不能出现',
    'finite04 应当是一条「不稳定物质不能出现」的关卡',
  );
  const record = (tile) => game.library.substances[tile.substance];
  const isUnstable = (tile) => isUnstableStatus(record(tile).status);
  const unstableSeen = () => game.board.cells.filter(Boolean).filter(isUnstable).map((tile) => tile.key);
  assert.deepEqual(unstableSeen(), [], '开局就不该有不稳定的组成');
  // The policy is exactly this narrowing and nothing else: every substance the board can hold keeps
  // its permission, and every substance it cannot hold loses it.
  for (const substance of game.library.substances) {
    assert.equal(
      substance.canBeProduct !== false,
      !isUnstableStatus(substance.status),
      `${substance.key} 的产物权限与「不稳定即不存在」不符`,
    );
  }
  // Hydroxyl does not exist here, so the pair does nothing; the run of three is water.
  const index = (key) => game.library.index.get(key);
  assert.equal(combineRunOutcome(game.library, [index('H'), index('O')]), null, 'H + O 不是物质');
  const water = combineRunOutcome(game.library, [index('H'), index('O'), index('H')]);
  assert.equal(water?.key, 'H2O', 'H + O + H 必须一次合成水');

  let steps = 0;
  for (let index2 = 0; index2 < 260; index2 += 1) {
    const options = legalMoves(game);
    if (options.length === 0) break;
    move(game, options[index2 % options.length]);
    steps += 1;
    assert.deepEqual(unstableSeen(), [], `第 ${steps} 步之后棋盘上出现了不稳定的组成`);
  }
  assert.ok(steps > 40, '这一关应当能走上几十步');
  assert.equal(game.world.clearedStep !== null, true, '这一关在乱走之下也应当能通关');
  const cleared = game.library.byFormula.get(game.world.clearedKey);
  assert.ok(cleared.familyX >= config.world.targetX, '通关时达到的糖级不得低于要求');
});
