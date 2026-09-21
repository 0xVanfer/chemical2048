/**
 * Line combination.
 *
 * A move first packs every line towards the sliding edge, then combines what is left. The
 * resolution rule is fixed and carries no configuration, because whether two substances combine
 * is decided by the substances themselves: the product is the element wise sum, and it is allowed
 * to exist exactly when the library holds that composition or the composition is a target ladder
 * member deeper than the enumerated range. See `core/combining.js`.
 *
 * What is left to decide is the order, and that follows from the sliding direction alone:
 *
 * - the scan starts at the edge the tiles travel towards, so the cells nearest that edge are
 *   combined first and a product always lands on that side;
 * - at every position the longest run is tried first: four adjacent cells folded into one, then
 *   three, then two. A shorter run is used only when the longer one cannot be folded all the way
 *   through, which is what a world missing an intermediate composition forces.
 *
 * Folding a run combines its first two cells, then combines that product with the next cell, and
 * so on, so every step remains a two-into-one combination that conserves atoms. A product that is
 * still followed by more cells can fold again, which is a new run and gets the same four / three /
 * two treatment.
 */

import { combineForPlay, foldRun } from '../core/combining.js';

/** Longest run of adjacent cells that one fold may consume. */
export const MAX_FOLD_CELLS = 4;

/**
 * Resolve all combinations of one line.
 *
 * @param {object[]} tiles Tiles of the line, packed, ordered from the sliding edge inwards.
 * @param {object} context Resolve context.
 * @param {object} context.library Library object, extended in place by a fold that brings a deeper
 *   ladder member into being.
 * @param {(substanceIndex: number, extras: object) => object} context.makeTile Product factory.
 * @returns {{ tiles: object[], merges: object[] }} Packed result tiles and the combination log.
 */
export function resolveLine(tiles, context) {
  const working = tiles.filter(Boolean);
  const merges = [];
  let cursor = 0;

  while (cursor < working.length - 1) {
    const remaining = working.length - cursor;
    const longest = Math.min(MAX_FOLD_CELLS, remaining);
    let advanced = false;

    for (let length = longest; length >= 2; length -= 1) {
      const run = working.slice(cursor, cursor + length);
      const productIndex = foldRun(context.library, run.map((tile) => tile.substance), combineForPlay);
      if (productIndex === null) continue;

      const product = context.makeTile(productIndex, {
        markInherited: run.some((tile) => tile.ticksLeft !== null),
        reactants: run.map((tile) => tile.id),
      });
      working.splice(cursor, length, product);
      merges.push({
        position: cursor,
        cells: length,
        keys: run.map((tile) => tile.key),
        product: product.key,
        productIndex,
        productTileId: product.id,
        reactantTiles: run.map((tile) => tile.id),
      });
      cursor += 1;
      advanced = true;
      break;
    }

    if (!advanced) cursor += 1;
  }

  return { tiles: working, merges };
}

/**
 * Remove empty cells while preserving order.
 *
 * @param {object[]} tiles Tiles possibly containing nulls.
 * @returns {object[]} Packed tiles.
 */
export function compact(tiles) {
  return tiles.filter(Boolean);
}
