/**
 * Line merging.
 *
 * A move packs every line towards the sliding edge and then resolves reactions between
 * consecutive neighbours, exactly in the spirit of 2048 but with reactions that may combine
 * two different substances. Three modes are supported:
 *
 * - `single`: only the first matching pair of a line reacts;
 * - `chain`: after a reaction the line is packed again and re-scanned, so a product can take
 *   part in a further reaction, up to the configured chain depth;
 * - `any`: every disjoint adjacent pair of the line reacts at the same time, in one pass.
 *
 * Scanning starts at the edge the tiles travel towards, unless the configuration asks for
 * the opposite order. A rule marked as "consecutive only" is restricted to tiles that were
 * neighbours in the original line, which is what keeps a rule from firing on a pair that
 * only became adjacent after unrelated tiles disappeared. Skipping one occupied cell to find
 * a partner is allowed only when the configuration enables it.
 *
 * The product always lands on the edge side of the pair, and it inherits nothing from its
 * reactants except the optional unstable marking described in the status model.
 */

import { STATUS } from '../core/status.js';
import { selectRule } from '../core/reactions.js';

/**
 * Resolve all reactions of one line.
 *
 * @param {object[]} tiles Tiles of the line, packed, ordered from the sliding edge inwards.
 *   Every tile carries transient `lineIndex` and `runId` fields used by consecutive-only rules.
 * @param {object} context Merge context.
 * @param {object} context.library Library object.
 * @param {object} context.table Reaction table.
 * @param {object} context.config Configuration object.
 * @param {boolean} context.reactionsEnabled True when the reaction table is enabled.
 * @param {(substanceIndex: number, extras: object) => object} context.makeTile Product factory.
 * @returns {{ tiles: object[], merges: object[] }} Packed result tiles and the reaction log.
 */
export function resolveLine(tiles, context) {
  const mergeConfig = context.config.merge ?? {};
  const mode = mergeConfig.mode ?? 'chain';
  const scanOrder = mergeConfig.scanOrder ?? 'head';
  const allowSkip = Boolean(mergeConfig.allowSkip);
  const simultaneous = mode === 'any';
  const maxRounds = mode === 'chain' ? Math.max(1, mergeConfig.maxChainDepth ?? 8) : 1;

  let working = tiles.filter(Boolean);
  const merges = [];

  for (let round = 0; round < maxRounds; round += 1) {
    const matches = findMatches(working, context, { scanOrder, allowSkip, simultaneous });
    if (matches.length === 0) break;
    const applied = simultaneous ? matches : [matches[0]];
    working = compact(applyMatches(working, applied, context, merges));
  }

  return { tiles: working, merges };
}

/**
 * Find reacting pairs in a packed line.
 *
 * @param {object[]} tiles Packed tiles.
 * @param {object} context Merge context.
 * @param {object} options Search options.
 * @param {string} options.scanOrder "head" or "tail".
 * @param {boolean} options.allowSkip Allow a partner one cell further away.
 * @param {boolean} options.simultaneous Collect every disjoint pair instead of the first one.
 * @returns {Array<{i: number, j: number, rule: object, skipped: boolean}>} Matches.
 */
export function findMatches(tiles, context, options) {
  const size = tiles.length;
  const used = new Set();
  const matches = [];
  const order = [];
  if (options.scanOrder === 'tail') {
    for (let index = size - 2; index >= 0; index -= 1) order.push(index);
  } else {
    for (let index = 0; index <= size - 2; index += 1) order.push(index);
  }

  for (const index of order) {
    if (used.has(index)) continue;
    const first = tiles[index];
    if (!first) continue;
    const offsets = options.allowSkip ? [1, 2] : [1];
    for (const offset of offsets) {
      const partner = index + offset;
      if (partner >= size) continue;
      if (used.has(partner)) continue;
      const second = tiles[partner];
      if (!second) continue;
      const rule = matchRule(first, second, context, offset > 1);
      if (!rule) continue;
      matches.push({ i: index, j: partner, rule, skipped: offset > 1 });
      used.add(index);
      used.add(partner);
      if (!options.simultaneous) return matches;
      break;
    }
  }
  return matches;
}

/**
 * Pick the rule that consumes two tiles.
 *
 * @param {object} first First tile.
 * @param {object} second Second tile.
 * @param {object} context Merge context.
 * @param {boolean} skipped True when the two tiles were not direct neighbours in the line.
 * @returns {object|null} Winning rule, or null when nothing applies.
 */
export function matchRule(first, second, context, skipped) {
  if (!context.reactionsEnabled) return null;
  const respectRuns = context.config.merge?.chainOnlyRespectRuns !== false;
  const rule = selectRule(context.table, first.substance, second.substance, (candidate) => {
    if (!candidate.chainOnly) return true;
    if (!respectRuns) return true;
    if (skipped) return false;
    return first.runId === second.runId && Math.abs(first.lineIndex - second.lineIndex) === 1;
  });
  if (!rule) return null;
  const product = context.library.substances[rule.product];
  if (!product) return null;
  if (product.status === STATUS.DISABLED) return null;
  if (product.canBeProduct === false) return null;
  return rule;
}

/**
 * Apply a set of matches to a line.
 *
 * @param {object[]} tiles Packed tiles.
 * @param {Array<{i: number, j: number, rule: object, skipped: boolean}>} matches Matches to apply.
 * @param {object} context Merge context.
 * @param {object[]} log Reaction log accumulator.
 * @returns {object[]} Line with products in place and consumed tiles cleared.
 */
function applyMatches(tiles, matches, context, log) {
  const next = tiles.slice();
  for (const match of matches) {
    const first = next[match.i];
    const second = next[match.j];
    if (!first || !second) continue;
    const inherited = first.ticksLeft !== null || second.ticksLeft !== null;
    const product = context.makeTile(match.rule.product, {
      markInherited: inherited,
      reactants: [first.id, second.id],
    });
    next[match.i] = product;
    next[match.j] = null;
    log.push({
      position: match.i,
      a: first.key,
      b: second.key,
      product: product.key,
      productTileId: product.id,
      rule: match.rule.index,
      skipped: match.skipped,
      reactantTiles: [first.id, second.id],
    });
  }
  return next;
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

/**
 * Annotate tiles with their position inside one line.
 *
 * The animation and the consecutive-only rules both need to know where a tile came from
 * before the line is packed, so the original index and the original contiguous run are
 * recorded here.
 *
 * @param {object[]} tiles Tiles in line order, head first.
 * @returns {object[]} The same tiles with `lineIndex` and `runId` set.
 */
export function annotateLine(tiles) {
  let runId = 0;
  let previousOccupied = false;
  tiles.forEach((tile, index) => {
    if (!tile) {
      previousOccupied = false;
      return;
    }
    if (!previousOccupied) runId += 1;
    previousOccupied = true;
    tile.lineIndex = index;
    tile.runId = runId;
  });
  return tiles;
}

/**
 * Drop the transient annotation fields from a tile.
 *
 * @param {object} tile Tile or null.
 * @returns {object|null} The same tile without annotations.
 */
export function stripAnnotation(tile) {
  if (!tile) return null;
  delete tile.lineIndex;
  delete tile.runId;
  return tile;
}
