/**
 * Game engine.
 *
 * One move is a fixed sequence of phases, and the configuration decides most of it:
 *
 * 1. sliding and combining: every line is packed towards the sliding edge and combinations are
 *    resolved, producing the new board;
 * 2. a move that changes nothing is rejected and no step is consumed;
 * 3. the step counter advances, then the countdown of every unstable tile that already
 *    existed before this step decreases by the configured amount, while tiles born during
 *    the current step stay immune when the configuration asks for it;
 * 4. a tile whose countdown reached zero disappears from the board;
 * 5. a new substance is generated according to the configured timing.
 *
 * An endless round has no end: there is no victory target to reach and no defeat to suffer. A board that
 * cannot move, a full board and a countdown running out all leave the round running, so the engine
 * never stores an outcome and never refuses a move. A countdown that reaches zero means one tile
 * disappears and nothing else.
 */

import { analyzeConfiguration } from '../core/analysis.js?v=a1a1395c09';
import { boardSize } from '../core/board-shape.js?v=63414b111e';
import { buildAssets } from '../core/config/assets.js?v=dee1306e61';
import { combineRunOutcome, MAX_FOLD_CELLS } from '../core/combining.js?v=3ff48ee7bf';
import { isTargetFamily, tryParseFormula } from '../core/formula.js?v=82bd000a2c';
import { canAfford, createWorld, isFiniteWorld, markTargetProduced, recordWaste, takeFromStock } from '../core/world.js?v=ebc0ea5e62';
import { Rng, rngFromState, rngState } from '../core/rng.js?v=cfd77e94f8';
import { isConditionalStatus, statusTicks } from '../core/status.js?v=2c87e4a3bc';
import { createSpawner } from './bag.js?v=3aca0b56c0';
import {
  boardToText,
  createBoard,
  emptyCells,
  getCell,
  lineCoords,
  listTiles,
  occupiedCount,
  setCell,
} from './board.js?v=a104629db9';
import { resolveLine } from './merge.js?v=a4ab63f4b1';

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
  const { rows, cols } = boardSize();
  const rng = new Rng(seed);
  const spawner = createSpawner({ config, library: assets.library, rng });
  const world = createWorld(config, assets.elements);

  const game = {
    config,
    elements: assets.elements,
    library: assets.library,
    pool: spawner.pool,
    spawner,
    seed,
    rng,
    world,
    rows,
    cols,
    board: createBoard(rows, cols),
    step: 0,
    events: [],
    history: [],
    nextTileId: 1,
    stats: {
      moves: 0,
      combinations: 0,
      spawns: 0,
      maxAtoms: 0,
      maxProduct: '',
      distinctProduced: 0,
    },
    produced: new Set(),
    analysis: null,
  };

  game.analysis = analyzeConfiguration(config, game.library);
  placeInitialTiles(game);

  return game;
}

/**
 * Decide how many steps a tile has left when it takes on a substance.
 *
 * A status that carries a countdown always starts one, because stability is a property of the
 * substance and not a switch: a tile of a substance with no real structure has to show the steps it
 * has left and has to leave the board when they run out. Only the conditional statuses ("stable
 * until marked unstable") wait for a marking rule, which is what distinguishes them — and which is
 * why a tile that is merely being repointed at such a substance does not receive a countdown either:
 * a configuration edit is not a marking event.
 *
 * @param {object} game Game state.
 * @param {object} substance Substance the tile is to hold.
 * @param {boolean} markInherited True when a reactant was actively unstable.
 * @returns {number|null} Steps to start from, or null for no countdown.
 */
function initialTicks(game, substance, markInherited) {
  const ticks = statusTicks(substance.status);
  if (ticks === 0) return null;
  if (!isConditionalStatus(substance.status)) return ticks;
  const marking = game.config.countdown?.marking ?? 'inherit';
  if (marking === 'always') return ticks;
  return marking === 'inherit' && markInherited ? ticks : null;
}

/**
 * Create one tile.
 *
 * The birth step decides whether the tile counts down in the step it appears in, so a caller that
 * creates a tile before the step counter advances has to say which step the tile belongs to.
 * Otherwise a product built by a move would be older than the step that produced it and would lose one
 * of its steps the moment it appeared.
 *
 * @param {object} game Game state.
 * @param {number} substanceIndex Index of the substance in the library.
 * @param {object} [extras] Tile extras.
 * @param {boolean} [extras.markInherited] True when a reactant was actively unstable.
 * @param {number[]} [extras.reactants] Ids of the tiles this one was built from.
 * @param {number} [extras.bornStep] Step the tile belongs to, the current step by default.
 * @returns {object} Tile.
 */
export function makeTile(game, substanceIndex, extras = {}) {
  const substance = game.library.substances[substanceIndex];
  const ticksLeft = initialTicks(game, substance, Boolean(extras.markInherited));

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
    bornStep: extras.bornStep ?? game.step,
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
  const formula = options.formula ?? drawFormula(game);
  if (!formula) return null;
  const substanceIndex = game.library.index.get(formula);
  if (substanceIndex === undefined) return null;
  // A finite world can only place what its stock still holds, and the atoms leave the stock here.
  if (!takeFromStock(game.world, game.library.substances[substanceIndex].counts)) return null;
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
 * Draw the next substance to place.
 *
 * An endless world takes the next draw from the generation pool, which keeps the configured ratio in
 * charge. A finite world hands the remaining supply to the spawner instead, so the draw follows the
 * atoms that are actually left: every substance is as likely as the number of copies the stock can
 * still pay for, which for the single atoms is exactly their remaining counts.
 *
 * Nothing is retried here. The supply aware draw never returns something the stock cannot pay for, so
 * a round that has run out simply places nothing, which is how a finite round runs out rather than
 * ending.
 *
 * @param {object} game Game state.
 * @returns {string|null} Formula to place, or null when nothing can be placed.
 */
function drawFormula(game) {
  const flags = conditionalSpawnFlags(game);
  if (!isFiniteWorld(game.world)) return game.spawner.next(flags) || null;
  return game.spawner.next(flags, { elements: game.elements, stock: game.world.stock }) || null;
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
    stalled: !hasCombinableRun(game),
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
  const context = {
    library: game.library,
    // The lines are resolved before the step counter advances, because a move that changes nothing must
    // not consume a step. A product therefore has to be told which step it was born in: it belongs to the
    // step this move produces, and that is what keeps it from being counted down in it.
    makeTile: (substanceIndex, extras) => makeTile(game, substanceIndex, {
      ...extras,
      bornStep: extras?.bornStep ?? game.step + 1,
    }),
  };

  for (const line of lineCoords(game.board, direction)) {
    const tiles = line.map(({ row, col }) => getCell(game.board, row, col)).filter(Boolean);
    const result = resolveLine(tiles, context);
    line.forEach(({ row, col }, position) => {
      setCell(game.board, row, col, result.tiles[position] ?? null);
    });
    merges.push(...result.merges);
  }

  const afterSignature = boardSignature(game.board);
  if (beforeSignature === afterSignature) {
    recordCombinationStats(game, merges);
    return { moved: false, reason: '该方向没有发生位移或合成', merges, events: [], step: game.step };
  }

  pushHistory(game, before);
  game.step += 1;
  recordCombinationStats(game, merges);

  const events = [];
  for (const merge of merges) {
    game.events.push({ type: 'combine', ...merge, step: game.step });
    events.push({ type: 'combine', ...merge, step: game.step });
    // Reaching the target depth is what a finite round is about, and any member at least as deep
    // counts: the ladder only grows upwards, so building past the requirement is strictly more work
    // than meeting it. The composition that actually cleared the level is recorded, which is why the
    // summary can name what was built instead of what was asked for. It is recorded once per round.
    const produced = game.library.substances[merge.productIndex];
    if (game.world?.targetX > 0 && produced && produced.familyX >= game.world.targetX) {
      markTargetProduced(game.world, game.step, produced.key);
    }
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
 * Update the combination statistics and the best product bookkeeping.
 *
 * A combination is one fold, whatever its length: a run of four cells that becomes one molecule is
 * one reaction, because that is how the move judged it.
 *
 * @param {object} game Game state.
 * @param {object[]} merges Combination log of the move.
 * @returns {void}
 */
function recordCombinationStats(game, merges) {
  for (const merge of merges) {
    game.stats.combinations += 1;
    const substance = game.library.byFormula.get(merge.product);
    if (!substance) continue;
    game.produced.add(substance.key);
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
 * A tile only carries a countdown when its substance has no real structure, so the countdown
 * running out means the tile was never able to stay on the board: it disappears, and the move
 * that triggered it counts like any other move. The round itself never ends, and the tile is
 * never kept around in a stable form, which is what keeps a composition chemistry does not have
 * from living on the board.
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
    // The atoms leave with the tile: a substance that ran out of steps did not turn back into raw
    // material, which is the whole cost of a finite round.
    const substance = game.library.substances[tile.substance];
    if (substance) recordWaste(game.world, substance.counts);
    events.push({ type: 'expired', formula: tile.key, row, col, action: 'disappear' });
  }
}

/**
 * Check whether one packed line contains a run that can combine.
 *
 * The line is given in the order its tiles travel in, so the runs a move would try are the runs
 * starting at each of its cells: a cell with the next one, with the next two, with the next three.
 * Longest first, exactly as the resolver tries them.
 *
 * @param {object[]} packed Tiles of the line, packed, nearest the sliding edge first.
 * @param {object} library Library object.
 * @returns {boolean} True when some run of the line can combine.
 */
function lineHasRun(packed, library) {
  for (let start = 0; start + 1 < packed.length; start += 1) {
    const longest = Math.min(MAX_FOLD_CELLS, packed.length - start);
    for (let length = longest; length >= 2; length -= 1) {
      const indexes = packed.slice(start, start + length).map((tile) => tile.substance);
      if (combineRunOutcome(library, indexes)) return true;
    }
  }
  return false;
}

/**
 * Check whether the board contains any run of cells that can combine.
 *
 * The question is asked without performing the combination, so a run that would bring a deeper
 * ladder member into being counts as a run that can combine. A run is what a move folds, so the
 * answer is about every direction: three tiles in a row can be one molecule even when no two of
 * them add up to anything.
 *
 * @param {object} game Game state.
 * @returns {boolean} True when at least one run can combine.
 */
export function hasCombinableRun(game) {
  const directions = ['left', 'right', 'up', 'down'];
  return directions.some((direction) => lineCoords(game.board, direction).some((line) => {
    const packed = line.map(({ row, col }) => getCell(game.board, row, col)).filter(Boolean);
    return lineHasRun(packed, game.library);
  }));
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
 * Two things can change a board: cells move because a gap sits closer to the sliding edge, or
 * adjacent cells of a line combine. The second question goes through `combineRunOutcome`, which
 * reports a combination without performing it, so asking about a direction never brings a deeper
 * ladder member into being. Running the real resolver here instead used to add substances to the
 * library as a side effect of a legality check, which made a dry run change the round it was asked
 * about.
 *
 * A merge happens exactly when some run of the packed line combines, and a run is longer than a
 * pair: two tiles that add up to nothing may still be part of three that add up to a molecule.
 *
 * @param {object} game Game state.
 * @param {string} direction Slide direction.
 * @returns {boolean} True when the direction is legal.
 */
export function wouldMove(game, direction) {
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
    if (lineHasRun(tiles.filter(Boolean), game.library)) return true;
  }
  return false;
}

/**
 * Point an existing tile at another substance and bring its countdown in line.
 *
 * Configuration edits remap the board instead of restarting the round, so a tile can end up on a
 * substance whose stability changed. A tile that became unstable receives the full countdown of
 * its new status instead of keeping the absent one, which is what keeps every unstable tile on the
 * board showing the steps it has left. A tile that was already counting down only ever loses steps
 * from the change, never gains them, and a conditional status starts one here only when the marking
 * rule says every tile of it does: a remap is not a marking event.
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
    tile.ticksLeft = initialTicks(game, substance, false);
  } else {
    tile.ticksLeft = Math.min(tile.ticksLeft, ticks);
  }
  tile.marked = tile.ticksLeft !== null;
}

/**
 * Point every tile at the substance record that carries its composition.
 *
 * A tile stores the index of its substance, and an index only means something inside the exact
 * library it was created in. Two moments produce a library that does not match the board: a
 * configuration edit reassembles the library, and a reload rebuilds it from the stored
 * configuration. A ladder member deeper than the enumerated range is in neither, so its tile would
 * point at nothing.
 *
 * Every tile is re-pointed, including the ones whose composition does not address a different
 * substance: a tile carries its own copy of the status, the colour and the countdown, and an edit of
 * the substance library changes those without changing which substance the tile holds. Skipping a
 * tile because its index still answers with its own formula is how a status change used to be
 * invisible on the board.
 *
 * A composition the new library does not define is looked up by its element-count formula instead,
 * and a composition that is a ladder member is brought back into being first, through the caller's
 * `ensure`. Anything else really is gone and its tile is removed.
 *
 * The undo history is re-pointed in the same pass, because a stored step holds tiles by the same
 * indexes: without it, undoing a move that was made before an edit would hand the board a tile that
 * addresses whatever substance happens to sit at that index now.
 *
 * @param {object} game Game state.
 * @param {(counts: number[]) => number} ensure Brings a ladder member into being, returning its index.
 * @returns {number} Number of tiles that were removed from the board.
 */
export function relinkTiles(game, ensure) {
  let dropped = 0;
  for (const snapshot of game.history) {
    for (let position = 0; position < snapshot.cells.length; position += 1) {
      const tile = snapshot.cells[position];
      if (!tile) continue;
      const next = resolveSubstanceIndex(game.library, tile.key, ensure);
      if (next === undefined) {
        snapshot.cells[position] = null;
        continue;
      }
      retargetTile(game, tile, next);
    }
  }

  for (let position = 0; position < game.board.cells.length; position += 1) {
    const tile = game.board.cells[position];
    if (!tile) continue;
    const next = resolveSubstanceIndex(game.library, tile.key, ensure);
    if (next === undefined) {
      game.board.cells[position] = null;
      dropped += 1;
      continue;
    }
    retargetTile(game, tile, next);
  }
  return dropped;
}

/**
 * Resolve the index a composition has in a library, bringing a ladder member into being if needed.
 *
 * @param {object} library Library object.
 * @param {string} key Element count notation of the composition.
 * @param {(counts: number[]) => number} ensure Brings a ladder member into being, returning its index.
 * @returns {number|undefined} Index, or undefined when the library does not define the composition.
 */
function resolveSubstanceIndex(library, key, ensure) {
  const index = library.index.get(key);
  if (index !== undefined) return index;
  const parsed = tryParseFormula(key, library.elements);
  if (!parsed.ok || !isTargetFamily(parsed.counts, library.elements)) return undefined;
  return ensure(parsed.counts);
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
 * Explain why a substance cannot be placed on the board right now.
 *
 * The reasons are separate answers because they call for different reactions: a substance this world
 * does not hold is a configuration question, a full board is a board question, and a supply that
 * cannot pay for the tile is the finite mode working as intended. A tool that answers "no" without
 * saying which of them it is leaves the person using it to guess.
 *
 * @param {object} game Game state.
 * @param {string} formula Substance formula.
 * @returns {'ok'|'unknown'|'full'|'supply'} Reason; "ok" means it can be placed.
 */
export function debugPlacementReason(game, formula) {
  const substance = game.library.byFormula.get(formula);
  if (!substance) return 'unknown';
  if (emptyCells(game.board).length === 0) return 'full';
  if (!canAfford(game.world, substance.counts)) return 'supply';
  return 'ok';
}

/**
 * Place a specific substance on a random free cell, used by the debug panel.
 *
 * @param {object} game Game state.
 * @param {string} formula Substance formula.
 * @returns {{ tile: object|null, reason: string }} The placed tile and the reason it is missing.
 */
export function debugSpawn(game, formula) {
  const reason = debugPlacementReason(game, formula);
  if (reason !== 'ok') return { tile: null, reason };
  const tile = spawnTile(game, { formula });
  return tile ? { tile, reason: 'ok' } : { tile: null, reason: 'full' };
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
    // The supply is part of the round: an undone move has to give its atoms back.
    world: structuredClone(game.world),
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
  if (snapshot.world) game.world = structuredClone(snapshot.world);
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
    maxProduct: game.stats.maxProduct,
    undoAvailable: game.history.length,
  };
}
