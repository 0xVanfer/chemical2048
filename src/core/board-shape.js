/**
 * Board geometry.
 *
 * The board is always four by four rows and columns. It used to be a configuration dimension, which
 * meant a wider board was a legal choice; the countdown changed that. A tile whose steps run out now
 * disappears instead of ending the round, so the board rarely fills up even at four by four, and a
 * larger grid only spreads the same round over more empty cells without adding a decision. Leaving
 * the size configurable also meant every measurement, every screenshot and every preset had to be
 * read twice to know which board it was about.
 *
 * The shape therefore lives here as one constant that the engine, the header, the menu and the
 * configuration summary all read, so "the board" has a single answer everywhere. Anything that needs
 * a number of cells asks this module instead of multiplying two configured values.
 */

/** Row count of every board. */
export const BOARD_ROWS = 4;

/** Column count of every board. */
export const BOARD_COLS = 4;

/** Total number of cells of the board. */
export const BOARD_CELLS = BOARD_ROWS * BOARD_COLS;

/**
 * Read the shape of the board.
 *
 * @returns {{ rows: number, cols: number }} Row and column counts.
 */
export function boardSize() {
  return { rows: BOARD_ROWS, cols: BOARD_COLS };
}

/**
 * Render the shape of the board for the interface and the configuration summary.
 *
 * @returns {string} Text such as "4×4".
 */
export function boardSizeText() {
  return `${BOARD_ROWS}×${BOARD_COLS}`;
}
