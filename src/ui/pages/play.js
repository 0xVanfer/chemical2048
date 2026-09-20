/**
 * Play page.
 *
 * The game surface: the information bar, the board and the four actions that belong to a round.
 * Nothing that configures the game is mounted here — the settings entry is the only way out, and
 * it navigates to a separate page — so the board can never be covered by an editing surface.
 *
 * Input handling lives here as well: arrow keys and WASD for a keyboard, a pointer drag on the
 * board for touch and mouse. The board element owns the touch gesture (`touch-action: none` in
 * the stylesheet), so a swipe is never mistaken for a page scroll on a phone.
 */

import { createBoardView } from '../board-view.js?v=20260920-2';
import { el } from '../dom.js';
import { createHud } from '../hud.js';

/** Smallest drag distance, in pixels, that counts as a swipe. */
const SWIPE_THRESHOLD = 24;
/** Key to direction map shared by arrows and WASD. */
const KEY_DIRECTIONS = Object.freeze({
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  a: 'left',
  d: 'right',
  w: 'up',
  s: 'down',
});

/**
 * Create the play page.
 *
 * @param {object} input Page input.
 * @param {object} input.api Application controller.
 * @param {() => void} input.onOpenSettings Navigates to the settings page.
 * @returns {{ render: () => void, layout: () => void, activate: () => void, deactivate: () => void }} Page.
 */
export function createPlayPage(input) {
  const api = input.api;
  const elements = {
    view: document.getElementById('view-play'),
    hud: document.getElementById('hud'),
    stage: document.getElementById('stage'),
    shell: document.getElementById('board-shell'),
    board: document.getElementById('board'),
    banner: document.getElementById('board-banner'),
    toolbar: document.getElementById('toolbar'),
    dialogRoot: document.getElementById('dialog-root'),
  };
  // Pending drag on the board: the origin, the pointer that started it and whether it already
  // produced a slide.
  let gesture = null;

  const hud = createHud({
    element: elements.hud,
    getGame: () => api.game,
    getConfig: () => api.config,
    getConfigId: () => api.configId,
    getPresetName: () => api.presetName,
    onCopyHash: () => api.copyHash(),
    onOpenSettings: () => input.onOpenSettings(),
  });

  const board = createBoardView({
    boardElement: elements.board,
    bannerElement: elements.banner,
    stageElement: elements.stage,
    getGame: () => api.game,
    getConfig: () => api.config,
    getLibrary: () => api.assets.library,
  });

  /**
   * Rebuild the toolbar with the actions that belong to the running round.
   *
   * @returns {void}
   */
  function buildToolbar() {
    elements.toolbar.replaceChildren(
      el('button', { text: '撤销', attrs: { type: 'button' }, on: { click: () => api.undo() } }),
      el('button', { text: '重开', attrs: { type: 'button' }, on: { click: () => api.restart() } }),
      el('button', { text: '认输', attrs: { type: 'button' }, on: { click: () => api.forfeit() } }),
      el('button', {
        text: '新的一局',
        class: 'primary',
        attrs: { type: 'button' },
        on: { click: () => api.newRound() },
      }),
    );
  }

  /**
   * True when the page is the visible one.
   *
   * @returns {boolean} Visibility.
   */
  function isActive() {
    return !elements.view?.hidden;
  }

  /**
   * True when a dialog is waiting for an answer.
   *
   * @returns {boolean} Dialog state.
   */
  function dialogOpen() {
    return (elements.dialogRoot?.children.length ?? 0) > 0;
  }

  /**
   * Turn a drag offset into a slide when it is long enough.
   *
   * @param {number} dx Horizontal offset in pixels.
   * @param {number} dy Vertical offset in pixels.
   * @returns {boolean} True when a slide was issued.
   */
  function slideFromOffset(dx, dy) {
    if (Math.abs(dx) < SWIPE_THRESHOLD && Math.abs(dy) < SWIPE_THRESHOLD) return false;
    if (Math.abs(dx) > Math.abs(dy)) api.slide(dx > 0 ? 'right' : 'left');
    else api.slide(dy > 0 ? 'down' : 'up');
    return true;
  }

  /**
   * Wire pointer input on the board.
   *
   * A gesture is settled as soon as it crosses the threshold instead of waiting for the pointer to
   * be released: a quick flick raises `pointerup` late, or not at all, and the move then looks
   * unresponsive. Settling on the move also keeps one gesture to one slide, which is what a player
   * expects from a drag.
   *
   * @returns {void}
   */
  function wirePointer() {
    elements.shell.addEventListener('pointerdown', (event) => {
      if (dialogOpen()) return;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, settled: false };
      elements.shell.setPointerCapture?.(event.pointerId);
    });

    elements.shell.addEventListener('pointermove', (event) => {
      if (!gesture || gesture.settled || event.pointerId !== gesture.id) return;
      gesture.settled = slideFromOffset(event.clientX - gesture.x, event.clientY - gesture.y);
    });

    elements.shell.addEventListener('pointerup', (event) => {
      const pending = gesture;
      gesture = null;
      if (!pending || pending.settled || event.pointerId !== pending.id) return;
      slideFromOffset(event.clientX - pending.x, event.clientY - pending.y);
    });

    elements.shell.addEventListener('pointercancel', () => {
      gesture = null;
    });
  }

  /**
   * Wire keyboard input.
   *
   * @returns {void}
   */
  function wireKeyboard() {
    window.addEventListener('keydown', (event) => {
      if (!isActive() || dialogOpen()) return;
      const target = event.target;
      const typing = target instanceof HTMLElement
        && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (typing) return;
      const key = typeof event.key === 'string' ? event.key : '';
      const direction = KEY_DIRECTIONS[key] ?? KEY_DIRECTIONS[key.toLowerCase?.()];
      if (direction) {
        event.preventDefault();
        api.slide(direction);
        return;
      }
      if (key === 'u' || key === 'U') api.undo();
      if (key === 'r' || key === 'R') api.restart();
    });
  }

  buildToolbar();
  wireKeyboard();
  wirePointer();

  /**
   * Repaint the information bar and the board.
   *
   * @returns {void}
   */
  function paint() {
    hud.render();
    board.render();
  }

  return {
    render: paint,
    layout() {
      board.layout();
    },
    activate() {
      // The board was not laid out while the settings page was showing, so measure and repaint
      // before the first frame the player sees.
      board.layout();
      paint();
    },
    deactivate() {
      gesture = null;
    },
  };
}
