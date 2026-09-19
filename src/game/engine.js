/**
 * Game engine.
 *
 * One move is a fixed sequence of phases, and the configuration decides most of it:
 *
 * 1. sliding and reactions: every line is packed towards the sliding edge and reactions are
 *    resolved, producing the new board;
 * 2. a move that changes nothing is rejected and no step is consumed;
 * 3. the step counter advances, then the countdown of every unstable tile that already
 *    existed before this step decreases by the configured amount, while tiles born during
 *    the current step stay immune when the configuration asks for it;
 * 4. a tile whose countdown reached zero is handled according to the configured action,
 *    which is defeat by default, removal or freezing;
 * 5. a new substance is generated according to the configured timing;
 * 6. victory and defeat conditions are evaluated together and the one with the lowest rank
 *    decides the outcome, so the order stays explicit and configurable.
 *
 * Victory carries an implicit rank of 1: a tile whose countdown expired still loses, and a
 * completed target still beats a full board.
 */

import { analyzeConfiguration } from '../core/analysis.js';
import { buildAssets } from '../core/config/assets.js';
import { LOSE_CONDITIONS } from '../core/config/options.js';
import { selectRule } from '../core/reactions.js';
import { Rng, rngFromState, rngState } from '../core/rng.js';
import { STATUS, isConditionalStatus, statusTicks } from '../core/status.js';
import { createSpawner } from './bag.js';
import {
  boardToText,
  createBoard,
  emptyCells,
  getCell,
  isFull,
  lineCoords,
  listTiles,
  occupiedCount,
  setCell,
} from './board.js';
import { annotateLine, compact, resolveLine, stripAnnotation } from './merge.js';

/** Rank of the victory condition, see the module comment. */
const WIN_RANK = 1;

/** Board ratio below which the board counts as sparse for conditional spawn rules. */
const SPARSE_RATIO = 0.5;

/**
 * Create a new game.
 *
 * @param {object} input Game input.
 * @param {object} input.config Configuration object.
 * @param {object} [input.assets] Assets from buildAssets, assembled when omitted.
 * @param {number|string} [input.seed] Seed for the deterministic generator.
 * @returns {object} Game state.
 */
export function createGame(input) {
  const config = input.config;
  const assets = input.assets ?? buildAssets(config);
  const seed = input.seed ?? 'chemical-2048';
  const rows = config.board?.rows ?? 4;
  const cols = config.board?.cols ?? 4;
  const rng = new Rng(seed);
  const spawner = createSpawner({ config, library: assets.library, rng });

  const game = {
    config,
    elements: assets.elements,
    library: assets.library,
    table: assets.table,
    pool: spawner.pool,
    spawner,
    seed,
    rng,
    rows,
    cols,
    board: createBoard(rows, cols),
    step: 0,
    status: 'playing',
    reason: '',
    events: [],
    expired: [],
    history: [],
    nextTileId: 1,
    stats: {
      moves: 0,
      reactions: 0,
      spawns: 0,
      maxX: 0,
      maxAtoms: 0,
      maxProduct: '',
      distinctProduced: 0,
    },
    produced: new Set(),
    analysis: null,
  };

  game.analysis = analyzeConfiguration(config, game.library, game.table);
  placeInitialTiles(game);
  // A configuration can start with a board that already has no legal move, for example a fully
  // occupied board with the reaction table switched off, so the outcome is evaluated once here.
  evaluateEnd(game);

  // The unreachable target condition fires immediately, before the first move.
  if (config.lose?.targetUnreachable?.enabled && !game.analysis.goal.reachable) {
    game.expired = [];
    endGame(game, 'lost', 'targetUnreachable', '胜利目标在配置上不可达，失败条件已开启');
  }

  return game;
}

/**
 * Create one tile.
 *
 * @param {object} game Game state.
 * @param {number} substanceIndex Index of the substance in the library.
 * @param {object} [extras] Tile extras.
 * @param {boolean} [extras.markInherited] True when a reactant was actively unstable.
 * @param {number[]} [extras.reactants] Ids of the tiles this one was built from.
 * @returns {object} Tile.
 */
export function makeTile(game, substanceIndex, extras = {}) {
  const substance = game.library.substances[substanceIndex];
  const ticks = statusTicks(substance.status);
  const marking = game.config.countdown?.marking ?? 'inherit';
  let ticksLeft = null;

  if (game.config.countdown?.enabled !== false && ticks > 0) {
    if (!isConditionalStatus(substance.status)) {
      ticksLeft = ticks;
    } else if (marking === 'always' || (marking === 'inherit' && extras.markInherited)) {
      ticksLeft = ticks;
    }
  }

  return {
    id: game.nextTileId++,
    substance: substanceIndex,
    key: substance.key,
    status: substance.status,
    familyX: substance.familyX,
    atoms: substance.atoms,
    color: substance.color,
    ticksLeft,
    marked: ticksLeft !== null,
    bornStep: game.step,
    reactants: extras.reactants ?? [],
  };
}

/**
 * Place the initial tiles of a new game.
 *
 * @param {object} game Game state.
 * @returns {void}
 */
function placeInitialTiles(game) {
  const count = Math.min(
    Math.max(game.config.initial?.tileCount ?? 2, 1),
    game.rows * game.cols,
  );
  for (let index = 0; index < count; index += 1) {
    spawnTile(game, { silent: true });
  }
}

/**
 * Place one generated tile on a random free cell.
 *
 * @param {object} game Game state.
 * @param {object} [options] Spawn options.
 * @param {string} [options.formula] Force a formula instead of drawing from the pool.
 * @param {boolean} [options.silent] Skip statistics and events.
 * @returns {object|null} The placed tile, or null when the board is full.
 */
export function spawnTile(game, options = {}) {
  const free = emptyCells(game.board);
  if (free.length === 0) return null;
  const formula = options.formula ?? game.spawner.next(conditionalSpawnFlags(game));
  if (!formula) return null;
  const substanceIndex = game.library.index.get(formula);
  if (substanceIndex === undefined) return null;
  const cell = free[game.rng.nextInt(0, free.length - 1)];
  const tile = makeTile(game, substanceIndex);
  setCell(game.board, cell.row, cell.col, tile);
  game.produced.add(formula);
  if (!options.silent) {
    game.stats.spawns += 1;
    game.events.push({ type: 'spawn', formula, row: cell.row, col: cell.col, tileId: tile.id });
  }
  return tile;
}

/**
 * Compute the flags used by conditional spawn rules.
 *
 * @param {object} game Game state.
 * @returns {{ sparse: boolean, stalled: boolean }} Flags.
 */
function conditionalSpawnFlags(game) {
  const capacity = game.rows * game.cols;
  const occupied = occupiedCount(game.board);
  return {
    sparse: occupied / capacity < SPARSE_RATIO,
    stalled: !hasReactionPair(game),
  };
}

/**
 * Apply a move in one of the four directions.
 *
 * @param {object} game Game state.
 * @param {'left'|'right'|'up'|'down'} direction Slide direction.
 * @returns {{ moved: boolean, reason: string, merges: object[], events: object[], status: string }} Result.
 */
export function move(game, direction) {
  if (game.status !== 'playing') {
    return { moved: false, reason: '游戏已经结束', merges: [], events: [], status: game.status };
  }
  if (!['left', 'right', 'up', 'down'].includes(direction)) {
    throw new Error(`未知的滑动方向：${direction}`);
  }

  const before = snapshotState(game);
  const beforeSignature = boardSignature(game.board);
  const merges = [];
  const reactionsEnabled = game.config.reaction?.tableEnabled !== false;
  const context = {
    config: game.config,
    library: game.library,
    table: game.table,
    reactionsEnabled,
    makeTile: (substanceIndex, extras) => makeTile(game, substanceIndex, extras),
  };

  for (const line of lineCoords(game.board, direction)) {
    const tiles = line.map(({ row, col }) => getCell(game.board, row, col));
    annotateLine(tiles);
    const result = resolveLine(compact(tiles), context);
    line.forEach(({ row, col }, position) => {
      setCell(game.board, row, col, stripAnnotation(result.tiles[position] ?? null));
    });
    merges.push(...result.merges);
  }

  const afterSignature = boardSignature(game.board);
  if (beforeSignature === afterSignature) {
    recordReactionStats(game, merges);
    return { moved: false, reason: '该方向没有发生位移或反应', merges, events: [], status: game.status };
  }

  pushHistory(game, before);
  game.step += 1;
  recordReactionStats(game, merges);

  const events = [];
  for (const merge of merges) {
    game.events.push({ type: 'react', ...merge, step: game.step });
    events.push({ type: 'react', ...merge, step: game.step });
  }

  const timing = game.config.spawn?.timing ?? 'afterMove';
  if (timing === 'afterMove') spawnTile(game);

  tickCountdown(game, events);

  if (timing === 'afterCountdown') spawnTile(game);

  evaluateEnd(game, events);
  game.stats.moves += 1;

  return {
    moved: true,
    reason: '',
    merges,
    events,
    status: game.status,
    step: game.step,
  };
}

/**
 * Update the reaction statistics and the best product bookkeeping.
 *
 * @param {object} game Game state.
 * @param {object[]} merges Reaction log of the move.
 * @returns {void}
 */
function recordReactionStats(game, merges) {
  for (const merge of merges) {
    game.stats.reactions += 1;
    const substance = game.library.byFormula.get(merge.product);
    if (!substance) continue;
    game.produced.add(substance.key);
    if (substance.familyX > game.stats.maxX) game.stats.maxX = substance.familyX;
    if (substance.atoms > game.stats.maxAtoms) {
      game.stats.maxAtoms = substance.atoms;
      game.stats.maxProduct = substance.key;
    }
  }
  game.stats.distinctProduced = game.produced.size;
}

/**
 * Decrease the countdown of every unstable tile and apply the expired action.
 *
 * @param {object} game Game state.
 * @param {object[]} events Event accumulator.
 * @returns {void}
 */
function tickCountdown(game, events) {
  const countdown = game.config.countdown ?? {};
  game.expired = [];
  if (countdown.enabled === false) return;
  const decay = Math.max(1, countdown.decayPerStep ?? 1);
  const immune = countdown.newTileImmune !== false;
  const action = countdown.expiredAction ?? 'lose';

  for (const { tile, row, col } of listTiles(game.board)) {
    if (tile.ticksLeft === null) continue;
    if (immune && tile.bornStep >= game.step) continue;
    tile.ticksLeft -= decay;
    if (tile.ticksLeft > 0) continue;
    tile.ticksLeft = Math.max(tile.ticksLeft, 0);
    if (action === 'remove') {
      setCell(game.board, row, col, null);
      events.push({ type: 'expired', formula: tile.key, row, col, action: 'remove' });
      continue;
    }
    if (action === 'freeze') {
      tile.ticksLeft = null;
      tile.marked = false;
      events.push({ type: 'expired', formula: tile.key, row, col, action: 'freeze' });
      continue;
    }
    game.expired.push({ formula: tile.key, row, col, tileId: tile.id });
    events.push({ type: 'expired', formula: tile.key, row, col, action: 'lose' });
  }
}

/**
 * Evaluate every end condition and let the lowest rank decide.
 *
 * @param {object} game Game state.
 * @param {object[]} events Event accumulator.
 * @returns {void}
 */
export function evaluateEnd(game, events = []) {
  if (game.status !== 'playing') return;
  const triggered = [];

  const win = checkWin(game);
  if (win.triggered) triggered.push({ kind: 'win', key: 'win', rank: WIN_RANK, detail: win.detail });

  for (const condition of LOSE_CONDITIONS) {
    const stored = game.config.lose?.[condition.key];
    if (!stored || stored.enabled === false) continue;
    const fired = checkLoseCondition(game, condition.key);
    if (fired) {
      triggered.push({
        kind: 'lose',
        key: condition.key,
        rank: Number.isInteger(stored.rank) ? stored.rank : LOSE_CONDITIONS.indexOf(condition),
        detail: condition.label,
      });
    }
  }

  if (triggered.length === 0) return;
  triggered.sort((left, right) => left.rank - right.rank);
  const winner = triggered[0];
  if (winner.kind === 'win') {
    endGame(game, 'won', winner.key, `达成目标：${win.detail}`);
  } else {
    endGame(game, 'lost', winner.key, winner.detail);
  }
  events.push({ type: 'end', status: game.status, reason: game.reason, key: winner.key });
}

/**
 * Check one defeat condition.
 *
 * @param {object} game Game state.
 * @param {string} key Condition key from LOSE_CONDITIONS.
 * @returns {boolean} True when the condition fires.
 */
function checkLoseCondition(game, key) {
  switch (key) {
    case 'countdownExpired':
      return game.expired.length > 0;
    case 'boardFull':
      return isFull(game.board) && !hasReactionPair(game);
    case 'noLegalMove':
      return occupiedCount(game.board) >= game.rows * game.cols && !hasReactionPair(game);
    case 'forfeit':
      return game.forfeitRequested === true;
    case 'targetUnreachable':
      return !game.analysis?.goal?.reachable;
    default:
      return false;
  }
}

/**
 * Check the victory target.
 *
 * @param {object} game Game state.
 * @returns {{ triggered: boolean, detail: string }} Result.
 */
export function checkWin(game) {
  const goal = game.config.goal ?? {};
  if (goal.winEnabled === false) return { triggered: false, detail: '' };
  const requireOnBoard = goal.requireOnBoard !== false;
  const mode = goal.familyMode ?? 'familyX';
  let base = { triggered: false, detail: '' };

  if (mode === 'specific') {
    const target = goal.specificSubstance ?? '';
    if (!target) return { triggered: false, detail: '' };
    const onBoard = listTiles(game.board).some(({ tile }) => tile.key === target);
    const produced = game.produced.has(target);
    base = {
      triggered: requireOnBoard ? onBoard : produced || onBoard,
      detail: `合成 ${target}`,
    };
  } else if (mode === 'count') {
    const required = Math.max(1, goal.requiredCount ?? 1);
    const count = listTiles(game.board).filter(({ tile }) => tile.familyX > 0).length;
    base = {
      triggered: count >= required,
      detail: `棋盘上同时存在 ${count} 个目标态（需要 ${required} 个）`,
    };
  } else {
    const targetX = goal.targetX ?? 1;
    const onBoardMax = listTiles(game.board).reduce((best, { tile }) => Math.max(best, tile.familyX ?? 0), 0);
    const reached = requireOnBoard ? onBoardMax : Math.max(onBoardMax, game.stats.maxX);
    base = {
      triggered: reached >= targetX,
      detail: `达到 (CH2O)x 的 x=${reached}（目标 x=${targetX}）`,
    };
  }

  const ugcGoals = (game.config.ugc?.goals ?? []).filter((entry) => entry.enabled !== false);
  if (ugcGoals.length === 0) return base;
  const ugcResults = ugcGoals.map((entry) => checkUgcGoal(game, entry));
  const allUgc = ugcResults.every((entry) => entry.triggered);
  return {
    triggered: base.triggered && allUgc,
    detail: allUgc ? `${base.detail}；UGC 目标：${ugcResults.map((entry) => entry.detail).join('，')}` : base.detail,
  };
}

/**
 * Check one user generated goal.
 *
 * @param {object} game Game state.
 * @param {object} goal UGC goal entry.
 * @returns {{ triggered: boolean, detail: string }} Result.
 */
function checkUgcGoal(game, goal) {
  if (goal.kind === 'produceSubstance') {
    const target = goal.formula ?? '';
    return {
      triggered: Boolean(target) && game.produced.has(target),
      detail: `合成 ${target || '未指定'}`,
    };
  }
  if (goal.kind === 'holdCount') {
    const required = Math.max(1, goal.requiredCount ?? 1);
    const count = listTiles(game.board).filter(({ tile }) => tile.familyX >= Math.max(1, goal.targetX ?? 1)).length;
    return { triggered: count >= required, detail: `同时保持 ${required} 个 x≥${goal.targetX} 的物质` };
  }
  return {
    triggered: game.stats.maxX >= Math.max(1, goal.targetX ?? 1),
    detail: `达到 x≥${goal.targetX ?? 1}`,
  };
}

/**
 * Check whether the board contains any adjacent pair that can react.
 *
 * @param {object} game Game state.
 * @returns {boolean} True when at least one adjacent pair can react.
 */
export function hasReactionPair(game) {
  if (game.config.reaction?.tableEnabled === false) return false;
  for (let row = 0; row < game.rows; row += 1) {
    for (let col = 0; col < game.cols; col += 1) {
      const tile = getCell(game.board, row, col);
      if (!tile) continue;
      const neighbours = [];
      if (col + 1 < game.cols) {
        const right = getCell(game.board, row, col + 1);
        if (right) neighbours.push(right);
      }
      if (row + 1 < game.rows) {
        const down = getCell(game.board, row + 1, col);
        if (down) neighbours.push(down);
      }
      for (const other of neighbours) {
        const rule = selectRule(game.table, tile.substance, other.substance);
        if (!rule) continue;
        const product = game.library.substances[rule.product];
        if (product && product.status !== STATUS.DISABLED && product.canBeProduct !== false) return true;
      }
    }
  }
  return false;
}

/**
 * List the directions that would change the board.
 *
 * @param {object} game Game state.
 * @returns {string[]} Legal directions.
 */
export function legalMoves(game) {
  const directions = ['left', 'right', 'up', 'down'];
  return directions.filter((direction) => wouldMove(game, direction));
}

/**
 * Check whether a direction changes the board, without mutating the game.
 *
 * @param {object} game Game state.
 * @param {string} direction Slide direction.
 * @returns {boolean} True when the direction is legal.
 */
export function wouldMove(game, direction) {
  if (game.status !== 'playing') return false;
  const reactionsEnabled = game.config.reaction?.tableEnabled !== false;
  const context = {
    config: game.config,
    library: game.library,
    table: game.table,
    reactionsEnabled,
    makeTile: () => ({ id: -1, substance: 0, key: '', ticksLeft: null }),
  };
  for (const line of lineCoords(game.board, direction)) {
    const tiles = line.map(({ row, col }) => getCell(game.board, row, col));
    let sawEmpty = false;
    for (const tile of tiles) {
      if (!tile) {
        sawEmpty = true;
        continue;
      }
      if (sawEmpty) return true;
    }
    annotateLine(tiles);
    const result = resolveLine(compact(tiles.slice()), context);
    stripResult(result);
    if (result.merges.length > 0) return true;
  }
  return false;
}

/**
 * Remove animation metadata from a preview result.
 *
 * @param {object} result Result of resolveLine.
 * @returns {void}
 */
function stripResult(result) {
  for (const tile of result.tiles) stripAnnotation(tile);
}

/**
 * End the game with an outcome.
 *
 * @param {object} game Game state.
 * @param {'won'|'lost'} status Outcome.
 * @param {string} key Condition key.
 * @param {string} reason Human readable reason.
 * @returns {void}
 */
export function endGame(game, status, key, reason) {
  game.status = status;
  game.reason = reason;
  game.endKey = key;
}

/**
 * Record the forfeit request and let the defeat evaluation handle it.
 *
 * @param {object} game Game state.
 * @returns {void}
 */
export function forfeit(game) {
  const stored = game.config.lose?.forfeit;
  game.forfeitRequested = true;
  if (!stored || stored.enabled === false) {
    endGame(game, 'lost', 'forfeit', '玩家认输（该失败条件未启用，仍然结束游戏）');
    return;
  }
  evaluateEnd(game);
}

/**
 * Undo the last move when history is available.
 *
 * @param {object} game Game state.
 * @returns {boolean} True when a state was restored.
 */
export function undo(game) {
  const snapshot = game.history.pop();
  if (!snapshot) return false;
  restoreState(game, snapshot);
  return true;
}

/**
 * Restart the game, keeping the configuration.
 *
 * @param {object} game Game state.
 * @param {number|string} [seed] New seed, the previous seed when omitted.
 * @returns {object} The same game object, reset.
 */
export function restart(game, seed = game.seed) {
  const fresh = createGame({ config: game.config, assets: { elements: game.elements, library: game.library, table: game.table }, seed });
  Object.assign(game, fresh);
  return game;
}

/**
 * Place a specific substance on a random free cell, used by the debug panel.
 *
 * @param {object} game Game state.
 * @param {string} formula Substance formula.
 * @returns {object|null} The placed tile, or null when the substance or the space is missing.
 */
export function debugSpawn(game, formula) {
  if (!game.library.index.has(formula)) return null;
  return spawnTile(game, { formula });
}

/**
 * Capture the complete mutable state of a game.
 *
 * @param {object} game Game state.
 * @returns {object} Snapshot.
 */
export function snapshotState(game) {
  return {
    cells: game.board.cells.map((tile) => (tile ? { ...tile } : null)),
    step: game.step,
    status: game.status,
    reason: game.reason,
    endKey: game.endKey,
    stats: { ...game.stats },
    nextTileId: game.nextTileId,
    rngState: rngState(game.rng),
    spawnerState: game.spawner.snapshotState(),
    expired: game.expired.map((entry) => ({ ...entry })),
    produced: [...game.produced],
    forfeitRequested: game.forfeitRequested === true,
  };
}

/**
 * Restore a snapshot in place.
 *
 * @param {object} game Game state.
 * @param {object} snapshot Snapshot from snapshotState.
 * @returns {void}
 */
export function restoreState(game, snapshot) {
  game.board.cells = snapshot.cells.map((tile) => (tile ? { ...tile } : null));
  game.step = snapshot.step;
  game.status = snapshot.status;
  game.reason = snapshot.reason;
  game.endKey = snapshot.endKey;
  game.stats = { ...snapshot.stats };
  game.nextTileId = snapshot.nextTileId;
  game.rng = rngFromState(snapshot.rngState);
  game.spawner.restoreState(snapshot.spawnerState);
  game.expired = snapshot.expired.map((entry) => ({ ...entry }));
  game.produced = new Set(snapshot.produced ?? []);
  game.forfeitRequested = snapshot.forfeitRequested === true;
  game.events = [];
}

/**
 * Store a snapshot in the undo history, honouring the configured limit.
 *
 * @param {object} game Game state.
 * @param {object} snapshot Snapshot to store.
 * @returns {void}
 */
function pushHistory(game, snapshot) {
  const limit = Math.max(0, game.config.system?.undoLimit ?? 0);
  if (limit === 0) return;
  game.history.push(snapshot);
  while (game.history.length > limit) game.history.shift();
}

/**
 * Build a signature of the board layout used to detect whether a direction changed anything.
 *
 * @param {object} board Board.
 * @returns {string} Signature text.
 */
export function boardSignature(board) {
  const parts = [];
  for (let row = 0; row < board.rows; row += 1) {
    const cells = [];
    for (let col = 0; col < board.cols; col += 1) {
      const tile = getCell(board, row, col);
      cells.push(tile ? `${tile.id}:${tile.key}` : '-');
    }
    parts.push(cells.join(','));
  }
  return parts.join('|');
}

/**
 * Render the board as text.
 *
 * @param {object} game Game state.
 * @returns {string} Multi line text.
 */
export function boardText(game) {
  return boardToText(game.board, (tile) => (tile.marked ? `${tile.key}(${tile.ticksLeft})` : tile.key));
}

/**
 * Summarise the game state for the interface and the tests.
 *
 * @param {object} game Game state.
 * @returns {object} Summary fields.
 */
export function gameSummary(game) {
  const goal = game.config.goal ?? {};
  return {
    step: game.step,
    status: game.status,
    reason: game.reason,
    occupied: occupiedCount(game.board),
    capacity: game.rows * game.cols,
    maxX: game.stats.maxX,
    maxProduct: game.stats.maxProduct,
    target: goal.familyMode === 'specific' ? goal.specificSubstance : `x≥${goal.targetX ?? 1}`,
    undoAvailable: game.history.length,
    expired: game.expired.map((entry) => entry.formula),
  };
}
