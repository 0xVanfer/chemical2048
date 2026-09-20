/**
 * Board sizing.
 *
 * The board is the only part of the interface that must fit exactly, so its size is derived from
 * the space the stage actually reports instead of a viewport guess: the cell size is the largest
 * integer that keeps `cols` columns inside the measured width and `rows` rows inside the measured
 * height. Deriving it from measurements (and re-deriving it on every resize) is what keeps the
 * board fully visible on a narrow phone and on a wide desktop alike.
 *
 * `computeCellSize` and `measureBox` are kept free of any DOM query beyond the element handed to
 * them so the arithmetic can be unit tested directly.
 */

/** Hard limits for one cell, in pixels. */
export const CELL_LIMITS = Object.freeze({ min: 30, max: 132 });

/** Gap between cells, in pixels. */
export const CELL_GAP = 10;

/**
 * Read a usable width and height from an element.
 *
 * `clientWidth` is the cheapest measurement but is missing in the browser free test shim, so the
 * bounding rectangle and finally the viewport are used as fallbacks.
 *
 * @param {object|null} node Element to measure.
 * @param {{ width: number, height: number }} fallback Values used when nothing can be measured.
 * @returns {{ width: number, height: number }} Measured box.
 */
export function measureBox(node, fallback) {
  const pick = (...candidates) => {
    for (const candidate of candidates) {
      if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) return candidate;
    }
    return 0;
  };
  const width = pick(node?.clientWidth, node?.getBoundingClientRect?.().width, fallback?.width);
  const height = pick(node?.clientHeight, node?.getBoundingClientRect?.().height, fallback?.height);
  return { width, height };
}

/**
 * Compute the size of one board cell.
 *
 * The largest fitting cell is `fit`; the configured zoom then decides how much of that space the
 * board actually uses. The result can therefore never overflow the measured area, whatever the
 * zoom is set to.
 *
 * @param {object} input Sizing input.
 * @param {number} input.width Available width in pixels.
 * @param {number} input.height Available height in pixels.
 * @param {number} input.cols Column count.
 * @param {number} input.rows Row count.
 * @param {number} [input.gap] Gap between cells.
 * @param {'small'|'medium'|'large'} [input.scale] Configured board zoom.
 * @returns {number} Cell size in pixels.
 */
export function computeCellSize(input) {
  const gap = Number.isFinite(input.gap) ? input.gap : CELL_GAP;
  const cols = Math.max(1, Math.floor(input.cols));
  const rows = Math.max(1, Math.floor(input.rows));
  const usableWidth = input.width - gap * (cols - 1);
  const usableHeight = input.height - gap * (rows - 1);
  if (!(usableWidth > 0) || !(usableHeight > 0)) return CELL_LIMITS.min;
  const fit = Math.min(usableWidth / cols, usableHeight / rows);
  if (!(fit > 0)) return CELL_LIMITS.min;
  const ratio = input.scale === 'large' ? 1 : input.scale === 'small' ? 0.78 : 0.92;
  const cell = Math.floor(fit * ratio);
  return Math.max(CELL_LIMITS.min, Math.min(cell, CELL_LIMITS.max));
}

/**
 * Compute the total pixel size of a board drawn with the given cell size.
 *
 * Used by the tests and by the view to reserve exactly the space the board needs.
 *
 * @param {number} cell Cell size.
 * @param {number} count Cell count along one axis.
 * @param {number} [gap] Gap between cells.
 * @returns {number} Total size in pixels.
 */
export function boardExtent(cell, count, gap = CELL_GAP) {
  return cell * count + gap * Math.max(0, count - 1);
}
