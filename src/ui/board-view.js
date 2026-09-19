/**
 * Board rendering.
 *
 * The board keeps one persistent element per tile so that a move can animate as a translation
 * instead of a redraw: the element is positioned with a transform, and CSS transitions the
 * change. Elements are keyed by tile id, which the engine keeps across moves, so a tile that
 * moves keeps its identity while a merged tile disappears and its product appears in place.
 *
 * Appearance follows the configuration:
 * - the colour mode decides whether a tile is coloured by substance, by status or by both;
 * - target family tiles get a highlight border, off ratio tiles get diagonal stripes;
 * - the countdown display decides whether the remaining steps are shown as a number, and
 *   whether that number is colour graded;
 * - the animation speed maps to the transition duration.
 */

import { COLOR_PALETTE } from '../core/substance.js';
import { STATUS, statusTicks } from '../core/status.js';
import { el } from './dom.js';

/** Transition duration per animation speed, in milliseconds. */
const SPEED_MS = Object.freeze({ off: 0, slow: 220, normal: 110, fast: 60 });

/** Base tile colour per status, used when a tile is coloured by status. */
const STATUS_COLORS = Object.freeze({
  [STATUS.STABLE]: '#5b6b7c',
  [STATUS.UNSTABLE_1]: '#c0392b',
  [STATUS.UNSTABLE_3]: '#c9752b',
  [STATUS.UNSTABLE_5]: '#b8973a',
  [STATUS.STABLE_UNSTABLE_1]: '#3d6f80',
  [STATUS.STABLE_UNSTABLE_3]: '#3f7a63',
  [STATUS.STABLE_UNSTABLE_5]: '#4a7a4f',
  [STATUS.DISABLED]: '#3a3a3c',
  [STATUS.EXPERIMENTAL]: '#6b4a9c',
});

/**
 * Create a board view.
 *
 * @param {object} input View input.
 * @param {HTMLElement} input.boardElement Container for the grid and tiles.
 * @param {HTMLElement} input.overlayElement Overlay used for end of game messages.
 * @param {() => object} input.getGame Returns the current game state.
 * @param {() => object} input.getConfig Returns the current configuration.
 * @param {() => object} input.getLibrary Returns the current substance library.
 * @returns {{ render: () => void, layout: () => void, destroy: () => void }} Board view.
 */
export function createBoardView(input) {
  const boardElement = input.boardElement;
  const overlay = input.overlayElement;
  const tiles = new Map();
  let gridSignature = '';

  /**
   * Rebuild the static grid when the board shape or the zoom level changed.
   *
   * @returns {void}
   */
  function buildGrid() {
    const game = input.getGame();
    const config = input.getConfig();
    const signature = `${game.rows}x${game.cols}:${config.board?.cellScale ?? 'medium'}`;
    if (signature === gridSignature) return;
    gridSignature = signature;
    boardElement.replaceChildren();
    boardElement.style.gridTemplateColumns = `repeat(${game.cols}, var(--cell))`;
    for (let index = 0; index < game.rows * game.cols; index += 1) {
      boardElement.append(el('div.cell'));
    }
    tiles.clear();
  }

  /**
   * Recompute the cell size from the available space.
   *
   * @returns {void}
   */
  function layout() {
    const game = input.getGame();
    const config = input.getConfig();
    const stage = boardElement.parentElement?.parentElement ?? document.body;
    const available = Math.min(stage.clientWidth - 48, window.innerHeight * 0.68);
    const scale = config.board?.cellScale ?? 'medium';
    const zoom = scale === 'large' ? 1.18 : scale === 'small' ? 0.86 : 1;
    const gap = 10;
    const raw = (available - gap * (game.cols - 1)) / game.cols;
    const cell = Math.max(38, Math.min(Math.round(raw * zoom), 122));
    const minHeight = (window.innerHeight * 0.68 - gap * (game.rows - 1)) / game.rows;
    const finalCell = Math.max(38, Math.min(cell, Math.round(minHeight)));
    boardElement.style.setProperty('--cell', `${finalCell}px`);
    boardElement.style.setProperty('--gap', `${gap}px`);
    boardElement.style.setProperty(
      '--tile-transition',
      `${SPEED_MS[config.display?.animationSpeed ?? 'normal']}ms`,
    );
  }

  /**
   * Resolve the fill colour of a tile.
   *
   * @param {object} tile Tile record.
   * @param {object} substance Substance record.
   * @param {string} mode Colour mode from the configuration.
   * @returns {string} CSS colour.
   */
  function tileColor(tile, substance, mode) {
    const substanceColor = COLOR_PALETTE[substance.color]?.css ?? '#8e8e93';
    const statusColor = STATUS_COLORS[tile.status] ?? '#8e8e93';
    if (mode === 'substance') return substanceColor;
    if (mode === 'state') {
      if (substance.familyX > 0) return substanceColor;
      return statusColor;
    }
    return substance.color > 0 ? substanceColor : statusColor;
  }

  /**
   * Build or update one tile element.
   *
   * @param {object} tile Tile record.
   * @param {number} row Row index.
   * @param {number} col Column index.
   * @param {object} context Rendering context.
   * @param {boolean} animate True when the tile already existed before this render.
   * @returns {HTMLElement} Tile element.
   */
  function paintTile(tile, row, col, context, animate) {
    const substance = input.getLibrary().substances[tile.substance];
    let node = tiles.get(tile.id);
    const created = !node;
    if (!node) {
      node = el('div.tile', { attrs: { 'data-tile-id': String(tile.id) } });
      tiles.set(tile.id, node);
      boardElement.append(node);
    }

    const gap = 10;
    const cell = Number.parseFloat(boardElement.style.getPropertyValue('--cell')) || 84;
    const stride = cell + gap;
    node.style.setProperty('--x', `${col * stride}px`);
    node.style.setProperty('--y', `${row * stride}px`);
    node.style.transform = `translate(${col * stride}px, ${row * stride}px)`;

    node.className = 'tile';
    node.style.background = tileColor(tile, substance, context.colorMode);
    if (substance.offRatio) node.classList.add('offratio');
    if (substance.familyX > 0 && context.highlightTarget) {
      node.classList.add('target');
      if (context.targetGlow) node.classList.add('glow');
    }
    if (tile.status === STATUS.EXPERIMENTAL) node.classList.add('experimental');
    if (animate && created) node.classList.add('enter');
    if (!created && tile.flashUntil > Date.now()) node.classList.add('flash');

    const formulaClass = tile.key.length <= 3 ? 'formula' : tile.key.length <= 5 ? 'formula small' : 'formula tiny';
    const meta = substance.familyX > 0 ? `x=${substance.familyX}` : `${substance.atoms} 原子`;
    const children = [
      el('span', { class: formulaClass, text: tile.key }),
      el('span.meta', { text: context.showNote && substance.note ? substance.note : meta }),
    ];
    if (context.countdownDisplay !== 'none' && tile.ticksLeft !== null) {
      const ticks = el('span.ticks', { text: String(Math.max(0, tile.ticksLeft)) });
      if (context.countdownDisplay === 'numberColor') {
        const max = Math.max(1, statusTicks(tile.status));
        const ratio = Math.min(1, Math.max(0, tile.ticksLeft / max));
        ticks.style.color = `hsl(${Math.round(ratio * 120)}, 90%, 62%)`;
      }
      children.push(ticks);
    }
    node.replaceChildren(...children);
    return node;
  }

  /**
   * Render the board and the end of game overlay.
   *
   * @returns {void}
   */
  function render() {
    buildGrid();
    layout();
    const game = input.getGame();
    const config = input.getConfig();
    const context = {
      colorMode: config.display?.colorMode ?? 'hybrid',
      countdownDisplay: config.display?.countdownDisplay ?? 'numberColor',
      highlightTarget: config.display?.highlightTarget !== false,
      targetGlow: config.display?.targetGlow !== false,
      showNote: Boolean(config.display?.showNote),
    };

    const live = new Set();
    for (let row = 0; row < game.rows; row += 1) {
      for (let col = 0; col < game.cols; col += 1) {
        const tile = game.board.cells[row * game.cols + col];
        if (!tile) continue;
        live.add(tile.id);
        paintTile(tile, row, col, context, true);
      }
    }
    for (const [id, node] of tiles.entries()) {
      if (live.has(id)) continue;
      tiles.delete(id);
      node.classList.add('leave');
      window.setTimeout(() => node.remove(), 180);
    }

    renderOverlay(game);
  }

  /**
   * Render the end of game overlay.
   *
   * @param {object} game Game state.
   * @returns {void}
   */
  function renderOverlay(game) {
    if (game.status === 'playing') {
      overlay.hidden = true;
      overlay.replaceChildren();
      return;
    }
    const won = game.status === 'won';
    overlay.hidden = false;
    overlay.replaceChildren(
      el('div.headline', { text: won ? '合成完成' : '本局结束' }),
      el('div.detail', { text: game.reason || (won ? '已达成目标态' : '未能达成目标态') }),
      el('div.hint', {
        text: won
          ? '可以重开、换一个配置，或者导出当前配置 ID 分享给他人。'
          : '可以撤销、重开，或者调整配置后重新开始。',
      }),
    );
  }

  return {
    render,
    layout,
    destroy() {
      tiles.clear();
      boardElement.replaceChildren();
      gridSignature = '';
    },
  };
}
