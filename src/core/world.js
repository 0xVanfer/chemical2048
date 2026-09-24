/**
 * The world a round is played in.
 *
 * An endless world hands out atoms for as long as the round is played, which is what the game has
 * always been: the board can always be refilled, so a round has no end and no economy. A finite
 * world starts from a fixed stock instead, and that turns the same mechanics into a budget problem.
 * The stock is the whole supply: every tile that appears takes its atoms out of it, and every tile
 * that disappears takes its atoms with it, because an unstable substance that ran out of steps did
 * not turn back into raw material. Atoms spent and atoms wasted can never come back, so the round
 * is a question of not letting them leave the board before they are part of the target.
 *
 * The three books are kept as atom counts in element order, the same shape the rest of the code
 * uses for compositions, and they satisfy one invariant from the first move to the last:
 *
 *   placed - wasted == atoms on the board
 *
 * which is what makes "how much of the supply is still on the board" a computable question rather
 * than a guess. Merging conserves atoms, so it never appears in the books.
 */

import { addCounts, formatFormula, totalAtoms } from './formula.js?v=82bd000a2c';

/** World modes, matching the table the configuration hash stores. */
export const WORLD_MODES = Object.freeze({
  ENDLESS: 'endless',
  FINITE: 'finite',
});

/**
 * Create the world of a round from its configuration.
 *
 * A finite world needs a stock and a target; an endless world has neither, so both are left empty
 * and every question about them answers "no limit".
 *
 * @param {object} config Configuration object.
 * @param {string[]} elements Active element set.
 * @returns {object} World state.
 */
export function createWorld(config, elements) {
  const settings = config.world ?? {};
  const mode = settings.mode === WORLD_MODES.FINITE ? WORLD_MODES.FINITE : WORLD_MODES.ENDLESS;
  const zero = () => new Array(elements.length).fill(0);
  const stock = zero();
  if (mode === WORLD_MODES.FINITE) {
    elements.forEach((symbol, position) => {
      const amount = Number(settings.stocks?.[symbol]);
      stock[position] = Number.isFinite(amount) ? Math.max(0, Math.trunc(amount)) : 0;
    });
  }
  // The target is a minimum depth rather than an exact composition: a sugar deeper than the one the
  // level asks for is harder to build, so it clears the level as well.
  const targetX = mode === WORLD_MODES.FINITE
    ? Math.max(1, Math.trunc(Number(settings.targetX) || 1))
    : 0;
  return {
    mode,
    elements: [...elements],
    stock,
    placed: zero(),
    wasted: zero(),
    targetX,
    targetKey: targetX > 0 ? familyFormula(elements, targetX) : '',
    clearedStep: null,
    clearedKey: '',
  };
}

/**
 * Build the formula of a target ladder member.
 *
 * @param {string[]} elements Active element set.
 * @param {number} depth Family depth, 1 for the first member.
 * @returns {string} Element count notation, for example "C6H12O6".
 */
export function familyFormula(elements, depth) {
  const counts = new Array(elements.length).fill(0);
  elements.forEach((symbol, position) => {
    const perDepth = symbol === 'H' ? 2 : 1;
    if (symbol === 'C' || symbol === 'H' || symbol === 'O') counts[position] = perDepth * depth;
  });
  return formatFormula(counts, elements);
}

/**
 * Check whether a world is finite.
 *
 * @param {object} world World state.
 * @returns {boolean} True when the supply is limited.
 */
export function isFiniteWorld(world) {
  return world?.mode === WORLD_MODES.FINITE;
}

/**
 * Check whether the stock still holds a composition.
 *
 * @param {object} world World state.
 * @param {number[]} counts Atom counts in element order.
 * @returns {boolean} True when every element is available in the wanted amount.
 */
export function canAfford(world, counts) {
  if (!isFiniteWorld(world)) return true;
  return world.stock.every((amount, position) => amount >= (counts[position] ?? 0));
}

/**
 * Take a composition out of the stock.
 *
 * @param {object} world World state.
 * @param {number[]} counts Atom counts in element order.
 * @returns {boolean} True when the composition was available and has been taken.
 */
export function takeFromStock(world, counts) {
  if (!isFiniteWorld(world)) return true;
  if (!canAfford(world, counts)) return false;
  for (let position = 0; position < world.stock.length; position += 1) {
    world.stock[position] -= counts[position] ?? 0;
  }
  world.placed = addCounts(world.placed, counts);
  return true;
}

/**
 * Record the atoms that disappeared with a tile.
 *
 * @param {object} world World state.
 * @param {number[]} counts Atom counts of the tile that left the board.
 * @returns {void}
 */
export function recordWaste(world, counts) {
  if (!isFiniteWorld(world)) return;
  world.wasted = addCounts(world.wasted, counts);
}

/**
 * Note that the target depth has been reached.
 *
 * @param {object} world World state.
 * @param {number} step Step the substance appeared on.
 * @param {string} [key] Element count notation of the substance that cleared the level.
 * @returns {boolean} True when this is the first time the target depth was reached in this round.
 */
export function markTargetProduced(world, step, key = '') {
  if (!isFiniteWorld(world) || world.clearedStep !== null) return false;
  world.clearedStep = step;
  world.clearedKey = key || world.targetKey;
  return true;
}

/**
 * Describe the supply of a finite world for the interface.
 *
 * @param {object} world World state.
 * @returns {{ stock: number[], placed: number[], wasted: number[], remaining: number,
 *   target: string, cleared: boolean, clearedKey: string }} Supply report.
 */
export function describeWorld(world) {
  return {
    stock: [...world.stock],
    placed: [...world.placed],
    wasted: [...world.wasted],
    remaining: totalAtoms(world.stock),
    target: world.targetKey,
    cleared: world.clearedStep !== null,
    clearedKey: world.clearedKey,
  };
}
