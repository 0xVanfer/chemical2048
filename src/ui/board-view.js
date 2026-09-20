/**
 * Board rendering.
 *
 * The board keeps one persistent element per tile so that a move can animate as a translation
 * instead of a redraw: the element is positioned with a transform, and CSS transitions the
 * change. Elements are keyed by tile id, which the engine keeps across moves, so a tile that
 * moves keeps its identity while a merged tile disappears and its product appears in place.
 *
 * The board never tolerates anything drawn on top of it: the end of game message is an in flow
 * banner below the board rather than an overlay. An overlay used to sit on the board surface with
 * a blurred translucent background, which made the board unreadable on every device.
 *
 * The cell size comes from the space the stage really offers (see `layout.js`) and is recomputed
 * whenever that space changes, which is what makes the board fully visible on a narrow phone.
 *
 * Appearance otherwise follows the configuration:
 * - the colour mode decides whether a tile is coloured by substance, by status or by both;
 * - target family tiles get a highlight border, off ratio tiles get diagonal stripes;
 * - the countdown display decides whether the remaining steps are shown as a number, and
 *   whether that number is colour graded;
 * - the animation speed maps to the transition duration.
 */

import { COLOR_PALETTE } from '../core/substance.js';
import { STATUS, statusTicks } from '../core/status.js';
import { el } from './dom.js';
import { CELL_GAP, computeCellSize, measureBox } from './layout.js';

/** Transition duration per animation speed, in milliseconds. */
const SPEED_MS = Object.freeze({ off: 0, slow: 220, normal: 110, fast: 60 });

/** Shell padding assumed when the computed style cannot be read (test shim). */
const FALLBACK_SHELL_PADDING = 12;

/** Smallest cell the board is allowed to shrink to before the layout is considered broken. */
const MIN_CELL = 30;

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
 * Read the horizontal and vertical padding of an element.
 *
 * @param {HTMLElement|null} node Element.
 * @returns {number} Padding in pixels, using a fixed fallback when it cannot be read.
 */
function readShellPadding(node) {
  if (!node || typeof getComputedStyle !== 'function') return FALLBACK_SHELL_PADDING;
  const style = getComputedStyle(node);
  const value = Number.parseFloat(style.paddingLeft) || FALLBACK_SHELL_PADDING;
  return value;
}

/**
 * Create a board view.
 *
 * @param {object} input View input.
 * @param {HTMLElement} input.boardElement Container for the grid and tiles.
 * @param {HTMLElement} input.bannerElement In flow element that carries the end of game message.
 * @param {HTMLElement} input.stageElement Element whose free space the board must fit into.
 * @param {() => object} input.getGame Returns the current game state.
 * @param {() => object} input.getConfig Returns the current configuration.
 * @param {() => object} input.getLibrary Returns the current substance library.
 * @returns {{ render: () => void, layout: () => void, measure: () => object, destroy: () => void }} Board view.
 */
export function createBoardView(input) {
  const boardElement = input.boardElement;
  const bannerElement = input.bannerElement;
  const stageElement = input.stageElement;
  const tiles = new Map();
  const positions = new Map();
  let gridSignature = '';
  let cellSize = 64;
  let gap = CELL_GAP;
  let observer = null;
  let lastBox = { width: 0, height: 0 };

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
    positions.clear();
  }

  /**
   * Measure the free area the board has to fit into.
   *
   * @returns {{ width: number, height: number }} Free area in pixels.
   */
  function measure() {
    const stage = stageElement ?? boardElement.parentElement?.parentElement ?? null;
    const shell = boardElement.parentElement ?? null;
    const padding = readShellPadding(shell);
    const stageBox = measureBox(stage, {
      width: typeof window !== 'undefined' ? window.innerWidth : 640,
      height: typeof window !== 'undefined' ? window.innerHeight : 480,
    });
    const bannerBox = bannerElement && !bannerElement.hidden
      ? measureBox(bannerElement, { width: 0, height: 0 })
      : { width: 0, height: 0 };
    return {
      width: Math.max(0, stageBox.width - padding * 2),
      height: Math.max(0, stageBox.height - padding * 2 - bannerBox.height),
    };
  }

  /**
   * Recompute the cell size from the available space and write it to the board.
   *
   * @returns {void}
   */
  function layout() {
    const game = input.getGame();
    const config = input.getConfig();
    const available = measure();
    lastBox = available;
    const next = computeCellSize({
      width: available.width,
      height: available.height,
      cols: game.cols,
      rows: game.rows,
      gap: CELL_GAP,
      scale: config.board?.cellScale ?? 'medium',
    });
    const stable = Math.max(MIN_CELL, next);
    cellSize = stable;
    gap = CELL_GAP;
    boardElement.style.setProperty('--cell', `${stable}px`);
    boardElement.style.setProperty('--gap', `${CELL_GAP}px`);
    boardElement.style.setProperty(
      '--tile-transition',
      `${SPEED_MS[config.display?.animationSpeed ?? 'normal']}ms`,
    );
    applyPositions();
  }

  /**
   * Apply the stored grid position of every live tile to its transform.
   *
   * Called after a layout change so existing tiles follow the new cell size without a redraw.
   *
   * @returns {void}
   */
  function applyPositions() {
    const stride = cellSize + gap;
    for (const [id, position] of positions.entries()) {
      const node = tiles.get(id);
      if (!node) continue;
      const x = position.col * stride;
      const y = position.row * stride;
      node.style.setProperty('--x', `${x}px`);
      node.style.setProperty('--y', `${y}px`);
      if (!node.classList.contains('leave')) node.style.transform = `translate(${x}px, ${y}px)`;
    }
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
    positions.set(tile.id, { row, col });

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
    const stride = cellSize + gap;
    node.style.transform = `translate(${col * stride}px, ${row * stride}px)`;
    return node;
  }

  /**
   * Render the board and the end of game banner.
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
      positions.delete(id);
      node.classList.add('leave');
      node.style.transform = `${node.style.transform} scale(0.86)`;
      window.setTimeout(() => node.remove(), 180);
    }

    renderBanner(game);
  }

  /**
   * Render the end of game message into the in flow banner.
   *
   * @param {object} game Game state.
   * @returns {void}
   */
  function renderBanner(game) {
    if (!bannerElement) return;
    if (game.status === 'playing') {
      bannerElement.hidden = true;
      bannerElement.replaceChildren();
      return;
    }
    const won = game.status === 'won';
    bannerElement.hidden = false;
    bannerElement.dataset.kind = won ? 'won' : 'lost';
    bannerElement.replaceChildren(
      el('span.headline', { text: won ? '合成完成' : '本局结束' }),
      el('span.detail', { text: game.reason || (won ? '已达成目标态' : '未能达成目标态') }),
      el('span.hint', {
        text: won
          ? '可以重开、去设置里换一个配置，或者复制配置 ID 分享给他人。'
          : '可以撤销、重开，或者去设置里调整配置后重新开始。',
      }),
    );
  }

  /**
   * Watch the stage for size changes so the board keeps fitting after an orientation change or a
   * browser chrome resize.
   *
   * The callback compares the measured box with the one the last layout used and returns early
   * when nothing changed. Writing the cell size back into the board can change the size of its
   * container, and reacting to that change unconditionally makes the observer feed itself and
   * report an undelivered notification loop.
   *
   * @returns {void}
   */
  function observe() {
    if (typeof ResizeObserver !== 'function') return;
    const stage = stageElement ?? boardElement.parentElement?.parentElement ?? null;
    if (!stage) return;
    observer = new ResizeObserver(() => {
      const box = measure();
      if (box.width === lastBox.width && box.height === lastBox.height) return;
      layout();
    });
    observer.observe(stage);
  }

  observe();

  return {
    render,
    layout,
    measure,
    destroy() {
      observer?.disconnect();
      observer = null;
      tiles.clear();
      positions.clear();
      boardElement.replaceChildren();
      gridSignature = '';
    },
  };
}
