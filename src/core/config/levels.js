/**
 * Finite level construction.
 *
 * A finite level is a supply spent against a goal, and everything that makes one level different
 * from another is a parameter of the same configuration the rest of the game plays on. Four
 * parameters decide a level, and nothing else:
 *
 * - the sugar depth the level asks for (`targetX`), which sets how many atoms have to end up inside
 *   one tile;
 * - the supply, written as a multiple of what that sugar costs (`supplyScale`). A sugar of depth x
 *   is CxH2xOx, so 4x atoms have to be assembled into a single tile, and a multiple of three hands
 *   the player three times that many atoms, which is to say two thirds of the supply may be wasted.
 *   Writing the supply as a multiple instead of three hand written stocks is what makes levels
 *   comparable: 24/48/24 and 96/192/96 are the same parameter at 4 and 8, and a level that asks for
 *   depth 18 with 96/192/96 is the same parameter at 5 and a third. The stocks keep the 1:2:1 ratio
 *   the sugar itself is made of, because that is the only ratio that makes the multiple mean what it
 *   says;
 * - how long a composition without a real structure survives (`otherStatus`), which is the countdown
 *   tier and therefore what the level is actually played against;
 * - what the level can and cannot make (`policy`), applied as per substance permissions.
 *
 * Two further parameters exist for the levels that need them: how many tiles the board opens with
 * (`tileCount`, paid for out of the supply like any other tile) and whether a tile born in a step
 * skips its own countdown (`newTileImmune`).
 *
 * A level is therefore cheap to add and cheap to compare: two levels that differ in one number are
 * one parameter apart, and both are described by the vocabulary the game already plays with. The
 * definition is validated here rather than at play time, because a value the hash cannot hold would
 * otherwise be silently truncated and the level would not be the level it says it is.
 */

import { UNSTABLE_STATUS_POLICIES } from '../status-policy.js?v=8b83b16e8a';
import { LEVEL_POLICY_KEYS } from '../reaction-policy.js?v=78377becc8';
import { MAX_STOCK } from './registry/groups/world.js?v=be3d76a922';

/**
 * Library parameters shared by every finite level.
 *
 * The element limits only bound the spill-over: they decide which real molecules can exist in this
 * world, and the sugar ladder is exempt from them by design. The ladder is enumerated to x=6, which
 * is what the configuration stores; a deeper goal is built at play time, because the ladder has no
 * depth limit.
 */
export const FINITE_LIBRARY = Object.freeze({ limits: { C: 3, H: 6, O: 3 }, maxAtoms: 12, familyMaxX: 6 });

/** Parameters a finite level is built from, used to reject unknown ones. */
const LEVEL_INPUT_KEYS = Object.freeze([
  'targetX',
  'supplyScale',
  'stocks',
  'otherStatus',
  'policy',
  'newTileImmune',
  'tileCount',
]);

/** Deepest sugar a level may ask for, matching the range the world section of the hash stores. */
export const MAX_TARGET_X = 26;

/**
 * Atoms one tile of a sugar demands.
 *
 * CxH2xOx holds four atoms per unit of x, so a level asking for depth x needs 4x atoms in a single
 * tile. That is the entire cost of the goal, and therefore the number the supply is a multiple of.
 *
 * @param {number} targetX Sugar depth.
 * @returns {number} Atoms of the target sugar.
 */
export function targetAtoms(targetX) {
  return 4 * targetX;
}

/**
 * Build the element stocks of a level from its supply multiple.
 *
 * Carbon is the unit the multiple is measured in, and the other two elements follow it exactly, so
 * the three stocks always keep the 1:2:1 ratio the sugar itself is made of. A multiple that does not
 * land on a whole atom of carbon is rounded, which is why a level is described by the ratio it ended
 * up with rather than by the number it asked for.
 *
 * @param {number} targetX Sugar depth.
 * @param {number} supplyScale Multiple of the atoms the sugar costs.
 * @returns {{C: number, H: number, O: number}} Atoms handed out of each element.
 */
export function stocksForScale(targetX, supplyScale) {
  const carbon = Math.max(1, Math.round(targetX * supplyScale));
  return { C: carbon, H: carbon * 2, O: carbon };
}

/**
 * Read the supply multiple back out of a level's stocks.
 *
 * Used by the catalogue, which describes levels from the configurations themselves and therefore has
 * to recover the parameter the level was built from.
 *
 * @param {object} stocks Element stocks of a finite level.
 * @param {number} targetX Sugar depth of the same level.
 * @returns {number|null} Multiple of the sugar's cost, or null when the stocks do not describe one.
 */
export function scaleOfStocks(stocks, targetX) {
  const carbon = Number(stocks?.C);
  if (!Number.isFinite(carbon) || targetX <= 0) return null;
  const scale = carbon / targetX;
  if (!Number.isFinite(scale) || scale <= 0) return null;
  return Math.round(scale * 100) / 100;
}

/**
 * Describe the parameters of a finite level.
 *
 * @param {object} input Level parameters.
 * @param {number} input.targetX Sugar depth the level asks for.
 * @param {number} [input.supplyScale] Multiple of the atoms that sugar costs, 1 when omitted.
 * @param {Record<string, number>} [input.stocks] Explicit element stocks, instead of a multiple.
 * @param {string} [input.otherStatus] Status of a composition without a real structure.
 * @param {string} [input.policy] Level policy applied to the assembled library.
 * @param {boolean} [input.newTileImmune] Whether a tile born this step skips its own countdown.
 * @param {number} [input.tileCount] Tiles the board opens with.
 * @returns {{ patch: object, policy: string }} Level definition: the configuration patch and the
 *   policy the patch is played with.
 */
export function finiteLevel(input) {
  const unknown = Object.keys(input).filter((key) => !LEVEL_INPUT_KEYS.includes(key));
  if (unknown.length > 0) {
    throw new Error(`有限关卡不认识这些参数：${unknown.join('、')}`);
  }
  const targetX = Math.trunc(Number(input.targetX));
  if (!Number.isInteger(targetX) || targetX < 1 || targetX > MAX_TARGET_X) {
    throw new Error(`有限关卡的目标深度必须在 1 至 ${MAX_TARGET_X} 之间，实际 ${input.targetX}`);
  }

  let stocks;
  if (input.stocks && input.supplyScale !== undefined) {
    throw new Error('有限关卡只能给出原料倍数或原料清单之中的一种');
  } else if (input.stocks) {
    stocks = {};
    for (const [symbol, amount] of Object.entries(input.stocks)) stocks[symbol] = Math.trunc(Number(amount));
  } else {
    const supplyScale = Number(input.supplyScale ?? 1);
    if (!Number.isFinite(supplyScale) || supplyScale < 1) {
      throw new Error(`有限关卡的原料倍数必须是不小于 1 的数，实际 ${input.supplyScale}`);
    }
    stocks = stocksForScale(targetX, supplyScale);
  }

  // The hash stores six ternary digits per element, so a supply the layout cannot hold would be
  // truncated while the level still claims it. Rejecting it here keeps a level and its hash equal.
  for (const [symbol, amount] of Object.entries(stocks)) {
    if (!Number.isInteger(amount) || amount < 0 || amount > MAX_STOCK) {
      throw new Error(`元素 ${symbol} 的原料必须在 0 至 ${MAX_STOCK} 之间，实际 ${amount}`);
    }
  }

  const otherStatus = input.otherStatus ?? 'unstable3';
  if (!UNSTABLE_STATUS_POLICIES.some((entry) => entry.key === otherStatus)) {
    throw new Error(`有限关卡的无结构物质状态必须是不稳定档位，实际 ${otherStatus}`);
  }

  const policy = input.policy ?? 'all';
  if (!LEVEL_POLICY_KEYS.includes(policy)) {
    throw new Error(`有限关卡的合成策略未知：${policy}`);
  }

  return {
    patch: {
      initial: { tileCount: input.tileCount ?? 2 },
      library: { limits: { ...FINITE_LIBRARY.limits }, maxAtoms: FINITE_LIBRARY.maxAtoms, familyMaxX: FINITE_LIBRARY.familyMaxX },
      statusPolicy: { otherStatus },
      countdown: {
        decayPerStep: 1,
        newTileImmune: input.newTileImmune !== false,
        marking: 'inherit',
      },
      world: { mode: 'finite', stocks: { ...stocks }, targetX },
      system: { undoLimit: 0, saveMode: 'local' },
      display: { animationSpeed: 'normal' },
    },
    policy,
  };
}
