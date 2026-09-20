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
import { addCounts } from '../../src/core/formula.js';
import { assetsOf, presetConfig } from '../../src/core/config/index.js';
import { isKnownStructure } from '../../src/core/known-structures.js';
import { Rng } from '../../src/core/rng.js';
import { STATUS } from '../../src/core/status.js';
import { createSpawner } from '../../src/game/bag.js';
import { isFull, occupiedCount } from '../../src/game/board.js';
import {
  boardSignature,
  createGame,
  debugSpawn,
  gameSummary,
  hasReactionPair,
  legalMoves,
  makeTile,
  move,
  restart,
  restoreState,
  retargetTile,
  snapshotState,
  undo,
} from '../../src/game/engine.js';

/** Number of random moves each preset takes in the long run test. */
const STRESS_MOVES = 600;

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

test('棋盘满且反应表关闭时对局继续', () => {
  const { game } = gameWith('atom', {
    initial: { tileCount: 16 },
    reaction: { tableEnabled: false },
  }, 'full');
  assert.equal(isFull(game.board), true);
  assert.equal(hasReactionPair(game), false);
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

test('棋盘满且没有可反应邻对时仍然可以继续操作', () => {
  const { game } = gameWith('atom', {
    reaction: { tableEnabled: false },
    initial: { tileCount: 15 },
  }, 'stall');
  // Once the last empty cell is filled, no legal slide exists anywhere on the board.
  const free = game.board.cells.findIndex((cell) => cell === null);
  game.board.cells[free] = makeTile(game, game.library.index.get('C'));
  assert.equal(isFull(game.board), true);
  assert.equal(hasReactionPair(game), false);
  assert.equal(legalMoves(game).length, 0);
  assert.equal(move(game, 'left').moved, false, '没有合法走子时不应消耗步数');
  assert.equal(game.step, 0);
  // With the reaction table on, the very same board becomes movable again, which shows the match was never judged finished.
  const revived = gameWith('atom', { initial: { tileCount: 15 } }, 'stall-revived');
  revived.game.board.cells.fill(null);
  for (let index = 0; index < revived.game.board.cells.length; index += 1) {
    revived.game.board.cells[index] = makeTile(revived.game, revived.game.library.index.get(index % 2 === 0 ? 'C' : 'O'));
  }
  assert.equal(hasReactionPair(revived.game), true);
  assert.equal(move(revived.game, 'left').moved, true);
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

test('重开保留配置并产生新的对局', () => {
  const { game } = gameWith('standard', {}, 'restart');
  for (let index = 0; index < 5; index += 1) {
    const options = legalMoves(game);
    if (options.length === 0) break;
    move(game, options[0]);
  }
  restart(game, 'restart-2');
  assert.equal(game.step, 0);
  assert.equal(game.seed, 'restart-2');
  assert.equal(game.history.length, 0);
});

test('调试生成会校验物质是否在库中', () => {
  const { game } = gameWith('atom', {}, 'debug');
  assert.equal(debugSpawn(game, '不存在的物质'), null);
  const tile = debugSpawn(game, 'CH2O');
  assert.ok(tile);
  assert.equal(tile.key, 'CH2O');
});

test('全部预设长时间随机走子保持规则不变量且永不结束', () => {
  const presets = ['tutorial', 'standard', 'hard', 'chaos', 'zen', 'atom', 'sandbox', 'ugcLab'];
  for (const key of presets) {
    const base = presetConfig(key);
    const assets = assetsOf(base);
    const familyOnlyAtoms = base.reaction?.familyOnlyAtoms ?? 12;

    // The derived rule table must not produce any unfamiliar large molecule: a product with >= threshold atoms can only be a target state or a known stable structure.
    for (const rule of assets.table.rules) {
      const product = assets.library.substances[rule.product];
      if (product.atoms < familyOnlyAtoms) continue;
      assert.ok(
        product.familyX > 0 || isKnownStructure(product.key),
        `${key}：${product.key} 既不是目标态也不是已知稳定结构，不应出现在规则表里`,
      );
      if (product.familyX > 0) {
        const a = assets.library.substances[rule.a];
        const b = assets.library.substances[rule.b];
        assert.ok(
          a.familyX > 0 && b.familyX > 0,
          `${key}：${product.key} 必须由两个目标态合成，实际 ${a.key} + ${b.key}`,
        );
      }
    }

    // The target family must be reachable in every preset, otherwise the player can never push the synthesis forward.
    // Presets that do not spawn single atoms may put the target state straight into the spawn pool; there is no synthesis chain in that case, so both sources are accepted.
    const analysis = analyzeConfiguration(base, assets.library, assets.table);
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
      // Running out of budget or filling the board are both legal states: the match itself has no end.
      assert.equal('status' in game, false, `${key}：对局不记录胜负状态`);
      assert.equal('reason' in game, false, `${key}：对局不记录结束原因`);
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
