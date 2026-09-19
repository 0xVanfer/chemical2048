/**
 * Board geometry.
 *
 * The board is a flat array of cells addressed by row and column. Line helpers return the
 * cells of one row or column in the order a slide traverses them: index zero is always the
 * end the tiles travel towards, which makes every merge routine direction agnostic.
 */

/**
 * Create an empty board.
 *
 * @param {number} rows Row count.
 * @param {number} cols Column count.
 * @returns {{ rows: number, cols: number, cells: Array<object|null> }} Board.
 */
export function createBoard(rows, cols) {
  return { rows, cols, cells: new Array(rows * cols).fill(null) };
}

/**
 * Convert a row and column pair into a flat cell index.
 *
 * @param {object} board Board.
 * @param {number} row Row index.
 * @param {number} col Column index.
 * @returns {number} Flat index.
 */
export function cellIndex(board, row, col) {
  return row * board.cols + col;
}

/**
 * Read a cell.
 *
 * @param {object} board Board.
 * @param {number} row Row index.
 * @param {number} col Column index.
 * @returns {object|null} Tile or null.
 */
export function getCell(board, row, col) {
  return board.cells[cellIndex(board, row, col)] ?? null;
}

/**
 * Write a cell.
 *
 * @param {object} board Board.
 * @param {number} row Row index.
 * @param {number} col Column index.
 * @param {object|null} tile Tile to store.
 * @returns {void}
 */
export function setCell(board, row, col, tile) {
  board.cells[cellIndex(board, row, col)] = tile;
}

/**
 * List the cells of every line in traversal order.
 *
 * @param {object} board Board.
 * @param {'left'|'right'|'up'|'down'} direction Slide direction.
 * @returns {Array<Array<{row: number, col: number}>>} Coordinates per line, head first.
 */
export function lineCoords(board, direction) {
  const lines = [];
  if (direction === 'left' || direction === 'right') {
    for (let row = 0; row < board.rows; row += 1) {
      const line = [];
      for (let col = 0; col < board.cols; col += 1) line.push({ row, col });
      lines.push(direction === 'left' ? line : line.reverse());
    }
    return lines;
  }
  for (let col = 0; col < board.cols; col += 1) {
    const line = [];
    for (let row = 0; row < board.rows; row += 1) line.push({ row, col });
    lines.push(direction === 'up' ? line : line.reverse());
  }
  return lines;
}

/**
 * Collect every tile on the board together with its coordinates.
 *
 * @param {object} board Board.
 * @returns {Array<{tile: object, row: number, col: number}>} Tiles in row major order.
 */
export function listTiles(board) {
  const output = [];
  for (let row = 0; row < board.rows; row += 1) {
    for (let col = 0; col < board.cols; col += 1) {
      const tile = getCell(board, row, col);
      if (tile) output.push({ tile, row, col });
    }
  }
  return output;
}

/**
 * Count the occupied cells.
 *
 * @param {object} board Board.
 * @returns {number} Occupied cell count.
 */
export function occupiedCount(board) {
  return board.cells.reduce((sum, tile) => (tile ? sum + 1 : sum), 0);
}

/**
 * Check whether the board has no free cell.
 *
 * @param {object} board Board.
 * @returns {boolean} True when every cell is occupied.
 */
export function isFull(board) {
  return occupiedCount(board) >= board.cells.length;
}

/**
 * List the free cells of the board.
 *
 * @param {object} board Board.
 * @returns {Array<{row: number, col: number}>} Free coordinates.
 */
export function emptyCells(board) {
  const output = [];
  for (let row = 0; row < board.rows; row += 1) {
    for (let col = 0; col < board.cols; col += 1) {
      if (!getCell(board, row, col)) output.push({ row, col });
    }
  }
  return output;
}

/**
 * Render the board as text, used by tests and the debug panel.
 *
 * @param {object} board Board.
 * @param {(tile: object) => string} render Tile renderer.
 * @returns {string} Multi line text.
 */
export function boardToText(board, render) {
  const rows = [];
  for (let row = 0; row < board.rows; row += 1) {
    const cells = [];
    for (let col = 0; col < board.cols; col += 1) {
      const tile = getCell(board, row, col);
      cells.push(tile ? render(tile).padEnd(8) : '.'.padEnd(8));
    }
    rows.push(cells.join(' '));
  }
  return rows.join('\n');
}
