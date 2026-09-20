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
 * 4. a tile whose countdown reached zero is removed: a substance with no real structure cannot
 *    stay on the board;
 * 5. a new substance is generated according to the configured timing.
 *
 * A round has no end: there is no victory target to reach and no defeat to suffer. A board
 * that cannot move, a full board and a tile whose countdown ran out all leave the round
 * running, so the engine never stores an outcome and never refuses a move.
 */

import { analyzeConfiguration } from '../core/analysis.js';
import { buildAssets } from '../core/config/assets.js';
import { selectRule } from '../core/reactions.js';
import { Rng, rngFromState, rngState } from '../core/rng.js';
import { STATUS, isConditionalStatus, statusTicks } from '../core/status.js';
import { createSpawner } from './bag.js';
import {
  boardToText,
  createBoard,
  emptyCells,
  getCell,
  lineCoords,
  listTiles,
  occupiedCount,
  setCell,
} from './board.js';
import { annotateLine, compact, resolveLine, stripAnnotation } from './merge.js';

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
    events: [],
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

  return game;
}

/**
 * Create one tile.
 *
 * A status that carries a countdown always starts one, because stability is a property of the
 * substance and not a switch: a tile of a substance with no real structure has to show the steps
 * it has left and has to leave the board when they run out. Only the conditional statuses
 * ("stable until marked unstable") wait for a marking rule, which is what distinguishes them.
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

  if (ticks > 0) {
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
 * @returns {{ moved: boolean, reason: string, merges: object[], events: object[], step: number }} Result.
 */
export function move(game, direction) {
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
    return { moved: false, reason: '该方向没有发生位移或反应', merges, events: [], step: game.step };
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

  game.stats.moves += 1;

  return {
    moved: true,
    reason: '',
    merges,
    events,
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
 * Decrease the countdown of every unstable tile and remove the tiles that ran out.
 *
 * A tile only carries a countdown when its substance has no real structure, so expiry means the
 * tile was never able to stay on the board: it is removed and the move that triggered it counts
 * like any other move. The round itself never ends, and the tile is never kept around in a stable
 * form, which is what keeps a composition chemistry does not have from living on the board.
 *
 * @param {object} game Game state.
 * @param {object[]} events Event accumulator.
 * @returns {void}
 */
function tickCountdown(game, events) {
  const countdown = game.config.countdown ?? {};
  const decay = Math.max(1, countdown.decayPerStep ?? 1);
  const immune = countdown.newTileImmune !== false;

  for (const { tile, row, col } of listTiles(game.board)) {
    if (tile.ticksLeft === null) continue;
    if (immune && tile.bornStep >= game.step) continue;
    tile.ticksLeft -= decay;
    if (tile.ticksLeft > 0) continue;
    setCell(game.board, row, col, null);
    events.push({ type: 'expired', formula: tile.key, row, col, action: 'remove' });
  }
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
 * Point an existing tile at another substance and bring its countdown in line.
 *
 * Configuration edits remap the board instead of restarting the round, so a tile can end up on a
 * substance whose stability changed. A tile that became unstable receives the full countdown of
 * its new status instead of keeping the absent one, which is what keeps every unstable tile on the
 * board showing the steps it has left.
 *
 * @param {object} game Game state.
 * @param {object} tile Tile to update in place.
 * @param {number} substanceIndex Index of the new substance in the library.
 * @returns {void}
 */
export function retargetTile(game, tile, substanceIndex) {
  const substance = game.library.substances[substanceIndex];
  const ticks = statusTicks(substance.status);
  tile.substance = substanceIndex;
  tile.status = substance.status;
  tile.key = substance.key;
  tile.familyX = substance.familyX;
  tile.atoms = substance.atoms;
  tile.color = substance.color;
  if (ticks === 0) {
    tile.ticksLeft = null;
  } else if (tile.ticksLeft === null) {
    tile.ticksLeft = ticks;
  } else {
    tile.ticksLeft = Math.min(tile.ticksLeft, ticks);
  }
  tile.marked = tile.ticksLeft !== null;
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
    stats: { ...game.stats },
    nextTileId: game.nextTileId,
    rngState: rngState(game.rng),
    spawnerState: game.spawner.snapshotState(),
    produced: [...game.produced],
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
  game.stats = { ...snapshot.stats };
  game.nextTileId = snapshot.nextTileId;
  game.rng = rngFromState(snapshot.rngState);
  game.spawner.restoreState(snapshot.spawnerState);
  game.produced = new Set(snapshot.produced ?? []);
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
  return {
    step: game.step,
    occupied: occupiedCount(game.board),
    capacity: game.rows * game.cols,
    maxX: game.stats.maxX,
    maxProduct: game.stats.maxProduct,
    undoAvailable: game.history.length,
  };
}
