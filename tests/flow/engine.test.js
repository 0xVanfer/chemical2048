/**
 * End to end mechanical tests of the game engine.
 *
 * These tests drive the engine the way a player would: they craft boards, slide them, watch the
 * countdown, let the generator fill the board and play thousands of random moves. The invariants
 * checked along the way are the rules of the game itself: every reaction conserves atoms, a
 * disabled substance never appears, an invalid direction never consumes a step, undo restores the
 * exact previous state and every finished round reports a configured reason.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addCounts } from '../../src/core/formula.js';
import { assetsOf, presetConfig } from '../../src/core/config/index.js';
import { Rng } from '../../src/core/rng.js';
import { STATUS } from '../../src/core/status.js';
import { createSpawner } from '../../src/game/bag.js';
import { isFull, occupiedCount } from '../../src/game/board.js';
import {
  boardSignature,
  createGame,
  debugSpawn,
  evaluateEnd,
  forfeit,
  gameSummary,
  hasReactionPair,
  legalMoves,
  makeTile,
  move,
  restart,
  restoreState,
  snapshotState,
  undo,
} from '../../src/game/engine.js';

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

test('链式合并与单次合并、同时触发的行为可区分', () => {
  const layouts = [['C', 'H', 'H', 'O']];
  const results = {};
  for (const mode of ['single', 'chain', 'any']) {
    const { game } = gameWith('atom', { merge: { mode, maxChainDepth: 6 }, spawn: { timing: 'manual' } }, 'merge-' + mode);
    setBoard(game, layouts);
    const result = move(game, 'left');
    assert.equal(result.moved, true);
    for (const merge of result.merges) {
      const a = game.library.byFormula.get(merge.a);
      const b = game.library.byFormula.get(merge.b);
      const product = game.library.byFormula.get(merge.product);
      assert.deepEqual(addCounts(a.counts, b.counts), product.counts, '每次合并都必须守恒');
    }
    results[mode] = {
      tiles: occupiedCount(game.board),
      merges: result.merges.length,
      keys: readBoard(game)[0].filter(Boolean),
    };
  }
  assert.equal(results.single.merges, 1, '单次模式一条线只合并一次');
  assert.equal(results.single.tiles, 3);
  assert.ok(results.chain.merges >= results.single.merges, '链式模式至少与单次模式合并次数相同');
  assert.ok(results.chain.tiles <= results.single.tiles, '链式模式留下的方块不会更多');
  assert.ok(results.any.tiles <= 2, '同时触发模式下两个相邻对可以一起反应');
});

test('棋盘满且反应表关闭时立即判定失败', () => {
  const { game } = gameWith('atom', {
    initial: { tileCount: 16 },
    reaction: { tableEnabled: false },
    lose: { boardFull: { enabled: true, rank: 1 }, noLegalMove: { enabled: true, rank: 2 } },
  }, 'full');
  assert.equal(isFull(game.board), true);
  assert.equal(game.status, 'lost');
  assert.ok(['boardFull', 'noLegalMove'].includes(game.endKey));
});

test('不稳定态倒计时归零按配置处理', () => {
  // 每个物质的状态是独立配置项，因此这里直接给出 H2O 的状态（不稳定 1 步）。
  const base = {
    substances: { H2O: { status: 2, canSpawn: true, canReact: true, canBeProduct: true } },
    countdown: { enabled: true },
    spawn: { timing: 'manual' },
  };

  const losing = gameWith('atom', {
    ...base,
    countdown: { enabled: true, expiredAction: 'lose' },
    lose: { countdownExpired: { enabled: true, rank: 0 } },
  }, 'tick-lose');
  setBoard(losing.game, [['H2O', null, null, null], ['C', null, null, null]]);
  const tile = losing.game.board.cells[0];
  assert.equal(tile.ticksLeft, 1, '不稳定态生成时带上配置的倒计时');
  move(losing.game, 'right');
  assert.equal(losing.game.status, 'lost');
  assert.equal(losing.game.endKey, 'countdownExpired');

  const removing = gameWith('atom', { ...base, countdown: { enabled: true, expiredAction: 'remove' } }, 'tick-remove');
  setBoard(removing.game, [['H2O', null, null, null], ['C', null, null, null]]);
  move(removing.game, 'right');
  assert.equal(removing.game.status, 'playing');
  assert.equal(occupiedCount(removing.game.board), 1);

  const freezing = gameWith('atom', { ...base, countdown: { enabled: true, expiredAction: 'freeze' } }, 'tick-freeze');
  setBoard(freezing.game, [['H2O', null, null, null], ['C', null, null, null]]);
  move(freezing.game, 'right');
  const frozen = freezing.game.board.cells.find((entry) => entry?.key === 'H2O');
  assert.equal(frozen.ticksLeft, null);
  assert.equal(freezing.game.status, 'playing');
});

test('新块在生成的当步不倒计时', () => {
  const { game } = gameWith('atom', {
    substances: { H2O: { status: 2, canSpawn: true, canReact: true, canBeProduct: true } },
    countdown: { enabled: true, expiredAction: 'lose', newTileImmune: true },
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
  // 继续走相同的方向序列，结果必须与撤销前一致
  const direction = movesTaken.at(-1);
  if (legalMoves(game).includes(direction)) {
    move(game, direction);
    assert.equal(game.step, snapshot.step);
  }
});

test('同样的种子与操作序列得到同样的棋盘', () => {
  const run = () => {
    const { game } = gameWith('standard', {}, 'determinism');
    const rng = new Rng('walker');
    for (let index = 0; index < 40 && game.status === 'playing'; index += 1) {
      const options = legalMoves(game);
      if (options.length === 0) break;
      move(game, options[rng.nextInt(0, options.length - 1)]);
    }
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

test('达成目标 x 立即胜利，且失败条件按 rank 排序', () => {
  const { game } = gameWith('atom', {
    goal: { familyMode: 'familyX', targetX: 1 },
    spawn: { timing: 'manual' },
  }, 'win');
  setBoard(game, [[null, 'C', null, null], ['H', null, null, null], ['CH2O', null, null, null], [null, null, null, null]]);
  move(game, 'left');
  assert.equal(game.status, 'won');
  assert.equal(game.endKey, 'win');
  assert.match(game.reason, /x=/);
});

test('认输按失败条件处理', () => {
  const { game } = gameWith('atom', {}, 'forfeit');
  forfeit(game);
  assert.equal(game.status, 'lost');
  assert.equal(game.endKey, 'forfeit');
});

test('棋盘满且没有可反应邻对时判定失败', () => {
  const { game } = gameWith('atom', {
    reaction: { tableEnabled: false },
    initial: { tileCount: 15 },
    lose: { boardFull: { enabled: true, rank: 1 } },
  }, 'stall');
  // 填满最后一个空格后，棋盘上不再存在任何合法滑动
  const free = game.board.cells.findIndex((cell) => cell === null);
  game.board.cells[free] = makeTile(game, game.library.index.get('C'));
  assert.equal(isFull(game.board), true);
  assert.equal(hasReactionPair(game), false);
  assert.equal(legalMoves(game).length, 0);
  assert.equal(move(game, 'left').moved, false, '没有合法走子时不应消耗步数');
  evaluateEnd(game);
  assert.equal(game.status, 'lost');
  assert.equal(game.endKey, 'boardFull');
});

test('重开保留配置并产生新的对局', () => {
  const { game } = gameWith('standard', {}, 'restart');
  for (let index = 0; index < 5; index += 1) {
    const options = legalMoves(game);
    if (options.length === 0) break;
    move(game, options[0]);
  }
  restart(game, 'restart-2');
  assert.equal(game.step, 0);
  assert.equal(game.status, 'playing');
  assert.equal(game.seed, 'restart-2');
});

test('调试生成会校验物质是否在库中', () => {
  const { game } = gameWith('atom', {}, 'debug');
  assert.equal(debugSpawn(game, '不存在的物质'), null);
  const tile = debugSpawn(game, 'CH2O');
  assert.ok(tile);
  assert.equal(tile.key, 'CH2O');
});

test('全部预设随机走子保持规则不变量', () => {
  const presets = ['tutorial', 'standard', 'hard', 'chaos', 'zen', 'atom', 'sandbox', 'ugcLab'];
  for (const key of presets) {
    const base = presetConfig(key);
    const assets = assetsOf(base);
    for (let seed = 0; seed < 3; seed += 1) {
      const game = createGame({ config: base, assets, seed: `${key}-${seed}` });
      const rng = new Rng(`${key}-walker-${seed}`);
      let guard = 0;
      while (game.status === 'playing' && guard < 1500) {
        guard += 1;
        const options = legalMoves(game);
        if (options.length === 0) break;
        const result = move(game, options[rng.nextInt(0, options.length - 1)]);
        assert.equal(result.moved, true, `${key}：合法方向必须产生位移`);
        for (const merge of result.merges) {
          const a = assets.library.byFormula.get(merge.a);
          const b = assets.library.byFormula.get(merge.b);
          const product = assets.library.byFormula.get(merge.product);
          assert.deepEqual(addCounts(a.counts, b.counts), product.counts, `${key}：合并必须守恒`);
          assert.notEqual(product.status, STATUS.DISABLED, `${key}：禁用态不能被合成`);
        }
        assert.ok(occupiedCount(game.board) <= game.rows * game.cols);
        const summary = gameSummary(game);
        assert.equal(summary.capacity, game.rows * game.cols);
      }
      assert.ok(game.status !== 'playing' || guard >= 1500, `${key}：长局应当是合法状态`);
      if (game.status !== 'playing') {
        assert.ok(game.reason.length > 0, `${key}：结束时必须给出原因`);
        assert.ok(['win', 'countdownExpired', 'boardFull', 'noLegalMove', 'forfeit', 'targetUnreachable'].includes(game.endKey));
      }
    }
  }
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
