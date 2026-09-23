/**
 * Automatic player of the level laboratory.
 *
 * The laboratory judges a level by playing it, so the player has to be good enough that its result
 * says something about the level rather than about the player. It is a one ply search over the four
 * sliding directions: every legal direction is applied to a snapshot of the round, the resulting
 * position is scored, and the best scoring direction is kept. Nothing is looked up from the
 * configuration, and nothing about the future is known — the same information a person has while
 * playing, one move at a time.
 *
 * Every direction is previewed from the same snapshot, so all four candidates face the same draw and
 * the comparison is between positions rather than between pieces of luck. The preview is rolled back
 * through the engine's own snapshot and restore, which is the path undo uses, so a preview can never
 * leave the round in a state a player could not have reached.
 *
 * The score of a position is where the judgement lives, and it is written in the terms the level is
 * played in:
 *
 * - how deep the deepest sugar on the board is, which is literal progress;
 * - how many atoms sit in sugar at all, because two members of the ladder add up at any depth;
 * - how many atoms sit in stable tiles, which is material that can still be used;
 * - the slack of the level, that is atoms still available beyond what the target costs, which is
 *   exactly the number the countdown is spending: waste is a subtraction from it;
 * - the depth of the deepest sugar and how tightly the board is packed, which is how a round survives
 *   to the end;
 * - a penalty for atoms sitting in tiles the world has no structure for, since those are leaving.
 *
 * The weights are the result of calibrating the player against the three levels that already exist,
 * so that it clears the easy one comfortably, clears the medium one, and finds the hard one hard.
 */

import { boardSize } from '../../src/core/board-shape.js';
import { targetAtoms } from '../../src/core/config/levels.js';
import { listTiles, occupiedCount } from '../../src/game/board.js';
import { createGame, legalMoves, move, restoreState, snapshotState } from '../../src/game/engine.js';
import { statusTicks } from '../../src/core/status.js';

/** Directions in the order the player tries them, which is also its tie break. */
export const DIRECTIONS = Object.freeze(['left', 'up', 'right', 'down']);

/**
 * Weights of the position score.
 *
 * `progress` and `carry` pull the round towards the goal, `material` and `slack` protect what is left
 * of the supply, `junk` prices the atoms that are about to be lost with a tile, `ballast` prices the
 * atoms that can no longer be used at all, `crowding` is how a board runs out of room, and `corner`
 * keeps the biggest tile where it is easiest to grow.
 */
export const DEFAULT_WEIGHTS = Object.freeze({
  progress: 80,
  carry: 90,
  material: 4,
  slack: 30,
  corner: 4,
  junk: 8,
  ballast: 40,
  junkCredit: 1,
  crowding: 6,
  dead: 400,
});

/**
 * Largest number of steps a round may take before the laboratory gives up on it.
 *
 * A round spends one step per atom it places, and a level needs 4x atoms in one tile, so the ceiling
 * is written as a multiple of that cost: six times the cost plus a fixed allowance, which leaves room
 * for the combinations on top of the placements. A level whose goal needs more steps than this is not
 * a hard level but an endless one, and the laboratory reports the round as capped rather than as
 * lost.
 *
 * @param {number} targetX Sugar depth of the level.
 * @returns {number} Step ceiling.
 */
export function stepLimit(targetX) {
  return 6 * targetAtoms(targetX) + 60;
}

/**
 * Score a position.
 *
 * Every atom on the board is worth something, and what it is worth is the chance that it still ends
 * up inside the sugar. That chance follows the tile it sits in:
 *
 * - a sugar tile is the goal itself, and counts towards progress and towards the atoms assembled;
 * - a reactive tile can still be folded into something else, so it counts as material;
 * - a reactive tile of a composition without a real structure is on its way out unless it is folded
 *   before its steps run out, so how much of it counts as still available follows its countdown: the
 *   share of its life that is left, plus a flat credit that says how often such a tile does get
 *   folded in time;
 * - a tile that cannot react counts for nothing. An unstable one will leave and take its atoms with
 *   it; a stable one never leaves at all, which is worse for the board, because it holds one of the
 *   sixteen cells for the rest of the round. Keeping those two apart is what stops the player from
 *   filling the board with molecules it can never use again.
 *
 * The slack — the atoms still worth something, minus what the sugar costs — is the measure of how
 * much of the level is left, and the only term that decides whether a position is still winnable.
 *
 * @param {object} game Game state.
 * @param {object} weights Score weights.
 * @returns {number} Score, higher being better.
 */
export function evaluatePosition(game, weights = DEFAULT_WEIGHTS) {
  const need = targetAtoms(game.world.targetX);
  const { rows, cols } = boardSize();
  let familyMax = 0;
  let familyAtoms = 0;
  let reactiveAtoms = 0;
  let reactiveJunkAtoms = 0;
  let reactiveJunkValue = 0;
  let junkRisk = 0;
  let ballastAtoms = 0;
  let biggestRow = -1;
  let biggestCol = -1;

  for (const { tile, row, col } of listTiles(game.board)) {
    const reacts = game.library.substances[tile.substance]?.canReact !== false;
    if (tile.familyX > 0) {
      familyAtoms += tile.atoms;
      if (tile.familyX > familyMax) {
        familyMax = tile.familyX;
        biggestRow = row;
        biggestCol = col;
      }
    } else if (reacts) {
      reactiveAtoms += tile.atoms;
    } else {
      ballastAtoms += tile.atoms;
    }
    if (tile.ticksLeft === null) continue;
    const span = Math.max(1, statusTicks(tile.status));
    const life = Math.max(0, tile.ticksLeft) / span;
    if (reacts) {
      reactiveJunkAtoms += tile.atoms;
      reactiveJunkValue += tile.atoms * (weights.junkCredit + (1 - weights.junkCredit) * life);
      junkRisk += tile.atoms * (1 - life);
    } else {
      ballastAtoms += tile.atoms * life;
    }
  }

  const stockLeft = game.world.stock.reduce((sum, amount) => sum + amount, 0);
  const occupied = occupiedCount(game.board);
  const corner = biggestRow < 0
    ? 0
    : ((biggestRow === 0 || biggestRow === rows - 1) && (biggestCol === 0 || biggestCol === cols - 1) ? 1 : 0);
  const available = stockLeft + familyAtoms + reactiveAtoms + reactiveJunkValue;
  const slack = available - need;

  let score = 0;
  score += weights.progress * Math.min(familyMax / game.world.targetX, 1);
  score += weights.carry * Math.min(familyAtoms / need, 1.5);
  score += weights.material * Math.min((reactiveAtoms + reactiveJunkAtoms) / need, 1.5);
  score += weights.slack * Math.max(-1, Math.min(slack / need, 1.5));
  score += weights.corner * corner;
  // A composition without a real structure that is close to running out is worth a nudge: folding it
  // into something is what saves its atoms, and it is the only tile on the board that has to be dealt
  // with now rather than later.
  score -= weights.junk * (junkRisk / need);
  score -= weights.ballast * (ballastAtoms / need);
  score -= weights.crowding * (occupied / (rows * cols));
  // The position cannot reach the goal any more: the atoms that can still be combined are fewer than
  // the sugar costs, whatever the player does next.
  if (slack < 0) score -= weights.dead;
  return score;
}

/**
 * Check whether a round can still be won.
 *
 * The only thing that makes a finite round unwinnable is the supply: the target costs a fixed number
 * of atoms, and neither the stock nor the board ever gains one. A round whose atoms, wherever they
 * are, no longer cover that cost is over, and the laboratory stops it instead of playing it out.
 *
 * @param {object} game Game state.
 * @returns {boolean} True when the goal is out of reach.
 */
export function hopeless(game) {
  if (game.world.clearedStep !== null) return false;
  const need = targetAtoms(game.world.targetX);
  const stockLeft = game.world.stock.reduce((sum, amount) => sum + amount, 0);
  let onBoard = 0;
  for (const { tile } of listTiles(game.board)) onBoard += tile.atoms;
  return stockLeft + onBoard < need;
}

/**
 * Choose the direction to play.
 *
 * Each candidate is previewed with the generation switched off, so what is compared is the position
 * the slide leaves behind and not the piece of luck that follows it. Comparing the four candidates
 * with their spawns would mean the player knows which atom is coming before it chooses, which is a
 * knowledge no person has; switching the timing to `manual` for the length of the preview is enough,
 * because a move only generates a substance when the configuration asks for it.
 *
 * @param {object} game Game state.
 * @param {string[]} directions Legal directions.
 * @param {object} weights Score weights.
 * @returns {string} Chosen direction.
 */
function chooseDirection(game, directions, weights) {
  const snapshot = snapshotState(game);
  const timing = game.config.spawn?.timing ?? 'afterMove';
  game.config.spawn.timing = 'manual';
  let best = directions[0];
  let bestScore = -Infinity;
  for (const direction of directions) {
    restoreState(game, snapshot);
    game.config.spawn.timing = 'manual';
    const result = move(game, direction);
    if (!result.moved) continue;
    const score = evaluatePosition(game, weights);
    if (score > bestScore) {
      bestScore = score;
      best = direction;
    }
  }
  restoreState(game, snapshot);
  game.config.spawn.timing = timing;
  return best;
}

/**
 * Play one round of a configuration, from the opening board to a result.
 *
 * @param {object} input Round input.
 * @param {object} input.config Configuration object.
 * @param {number|string} [input.seed] Seed of the round.
 * @param {object} [input.weights] Score weights.
 * @param {boolean} [input.trace] Collect a step by step trace of the round.
 * @returns {{
 *   seed: number|string, outcome: string, steps: number, cleared: boolean, clearedKey: string,
 *   targetX: number, wasteAtoms: number, wasteRatio: number, stockLeft: number, boardAtoms: number,
 *   maxFamilyX: number, distinctProduced: number, trace: object[]
 * }} Round record.
 */
export function playRound(input) {
  const weights = input.weights ?? DEFAULT_WEIGHTS;
  const game = createGame({ config: input.config, seed: input.seed ?? 'lab' });
  const limit = stepLimit(game.world.targetX);
  const trace = [];
  let outcome = 'cap';

  for (;;) {
    if (game.world.clearedStep !== null) {
      outcome = 'cleared';
      break;
    }
    if (hopeless(game)) {
      outcome = 'dry';
      break;
    }
    if (game.step >= limit) {
      outcome = 'cap';
      break;
    }
    const directions = legalMoves(game);
    if (directions.length === 0) {
      outcome = 'stuck';
      break;
    }
    const direction = chooseDirection(game, directions, weights);
    const result = move(game, direction);
    if (!result.moved) {
      outcome = 'stuck';
      break;
    }
    if (input.trace) {
      trace.push({
        step: game.step,
        direction,
        merges: result.merges.map((merge) => `${merge.keys.join('+')}=>${merge.product}`),
        board: describeBoard(game),
      });
    }
  }

  const need = targetAtoms(game.world.targetX);
  const total = game.world.stock.reduce((sum, amount) => sum + amount, 0)
    + game.world.placed.reduce((sum, amount) => sum + amount, 0);
  const wasteAtoms = game.world.wasted.reduce((sum, amount) => sum + amount, 0);
  let boardAtoms = 0;
  let maxFamilyX = 0;
  for (const { tile } of listTiles(game.board)) {
    boardAtoms += tile.atoms;
    maxFamilyX = Math.max(maxFamilyX, tile.familyX);
  }

  return {
    seed: input.seed ?? 'lab',
    outcome,
    steps: game.step,
    cleared: outcome === 'cleared',
    clearedKey: game.world.clearedKey,
    targetX: game.world.targetX,
    needAtoms: need,
    totalAtoms: total,
    wasteAtoms,
    wasteRatio: total > 0 ? wasteAtoms / total : 0,
    stockLeft: game.world.stock.reduce((sum, amount) => sum + amount, 0),
    boardAtoms,
    maxFamilyX,
    maxProduct: game.stats.maxProduct,
    distinctProduced: game.stats.distinctProduced,
    stepsPerAtom: need > 0 ? game.step / need : 0,
    trace,
  };
}

/**
 * Render the board as text, one line per row.
 *
 * @param {object} game Game state.
 * @returns {string} Board text, empty cells written as a dot.
 */
export function describeBoard(game) {
  const lines = [];
  for (let row = 0; row < game.rows; row += 1) {
    const cells = [];
    for (let col = 0; col < game.cols; col += 1) {
      const tile = game.board.cells[row * game.cols + col];
      if (!tile) {
        cells.push('·');
        continue;
      }
      cells.push(tile.ticksLeft === null ? tile.key : `${tile.key}/${tile.ticksLeft}`);
    }
    lines.push(cells.join(' '));
  }
  return lines.join(' | ');
}
