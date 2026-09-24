/**
 * Play page.
 *
 * The game surface: the information bar, the board and the three actions that belong to a round.
 * Nothing that configures the game is mounted here — the settings entry is the only way out, and
 * it navigates to a separate page — so the board can never be covered by an editing surface.
 *
 * The rules of the round are the one overlay that does belong here: they are read only and built
 * from the configuration, so they explain the round being played without offering to change it.
 *
 * Input handling lives here as well: arrow keys and WASD for a keyboard, a pointer drag on the
 * board for touch and mouse, and a double tap (double click with a mouse) on a tile to read its
 * mini lesson. The board element owns the touch gesture (`touch-action: none` in the stylesheet),
 * so a swipe is never mistaken for a page scroll on a phone.
 */

import { boardSizeText } from '../../core/board-shape.js?v=63414b111e';
import { lessonFor } from '../../core/lessons/index.js?v=5eadcc2de9';
import { createBoardView } from '../board-view.js?v=346edfd1a5';
import { confirmDialog, contentDialog } from '../dialog.js?v=f46bcb6a7b';
import { el } from '../dom.js?v=a514e99e58';
import { createDoubleTapDetector } from '../double-tap.js?v=75e1b70a5e';
import { dismissHint } from '../hints.js?v=d246e6401f';
import { createHud } from '../hud.js?v=8d30c644aa';
import { lessonBlock } from '../lesson-block.js?v=8984725830';
import { roundRules, rulesBlock } from '../round-rules.js?v=c862759588';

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
 * @param {() => void} input.onOpenHome Navigates back to the menu.
 * @param {() => void} input.onOpenLevels Navigates to the level catalogue.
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
    toolbar: document.getElementById('toolbar'),
    dialogRoot: document.getElementById('dialog-root'),
  };
  // Pending drag on the board: the origin, the pointer that started it and whether it already
  // produced a slide.
  let gesture = null;
  // Two quick taps on the same tile open its lesson.
  const doubleTap = createDoubleTapDetector();

  const hud = createHud({
    element: elements.hud,
    getGame: () => api.game,
    getPresetName: () => api.presetName,
    onOpenRules: () => openRules(),
    onOpenSettings: () => input.onOpenSettings(),
    onOpenHome: () => input.onOpenHome(),
  });

  const board = createBoardView({
    boardElement: elements.board,
    stageElement: elements.stage,
    getGame: () => api.game,
    getConfig: () => api.config,
    getLibrary: () => api.assets.library,
  });

  /**
   * Start a new round, asking first when the current one has been played.
   *
   * A new round is the only reset a round has, and it is unrecoverable: the board it replaces is
   * gone, and there is nothing to undo it with. A player who has not moved yet is not asked, because
   * there is nothing to lose and a question with no consequence is noise. From the first move on the
   * question is asked, because losing a round to a mis-tap is exactly the kind of accident a
   * confirmation is for.
   *
   * @returns {Promise<void>} Resolves when the round was started, or when the player declined.
   */
  async function startNewRound() {
    const steps = api.game.step;
    if (steps > 0) {
      const confirmed = await confirmDialog({
        title: '开始新的一局？',
        message: `这一局已经走了 ${steps} 步。新的一局会重新发牌，现在的棋盘会被丢掉，而且不能撤销。`,
        confirmText: '开始新的一局',
        cancelText: '继续这一局',
        danger: true,
      });
      if (!confirmed) return;
    }
    api.newRound();
  }

  /**
   * Rebuild the toolbar with the actions that belong to the running round.
   *
   * Three actions, and each one does something the other two cannot. Undo takes back a step. The
   * level list replaces the round without a detour through the menu, which is where a player who
   * wants another level is going anyway. A new round restarts the same configuration, which is the
   * only reset a round has: restarting the same configuration a second way would be the same action
   * under a second name.
   *
   * Undo is disabled when there is nothing to undo, which is the normal state of a finite level: its
   * configuration keeps no history, because undoing would hand back the atoms of a tile that ran out
   * of steps, and that loss is the whole difficulty of the mode.
   *
   * @returns {void}
   */
  function buildToolbar() {
    const undoable = api.game.history.length > 0;
    elements.toolbar.replaceChildren(
      el('button', {
        text: '撤销',
        attrs: { type: 'button', disabled: !undoable && 'disabled' },
        on: { click: () => api.undo() },
      }),
      el('button', {
        text: '选关',
        attrs: { type: 'button' },
        on: { click: () => input.onOpenLevels() },
      }),
      el('button', {
        text: '新的一局',
        class: 'primary',
        attrs: { type: 'button' },
        on: { click: () => startNewRound() },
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
   * A slide consumes the pending tap, so a quick tap right after a swipe is not mistaken for the
   * second half of a double tap.
   *
   * @param {number} dx Horizontal offset in pixels.
   * @param {number} dy Vertical offset in pixels.
   * @returns {boolean} True when a slide was issued.
   */
  function slideFromOffset(dx, dy) {
    if (Math.abs(dx) < SWIPE_THRESHOLD && Math.abs(dy) < SWIPE_THRESHOLD) return false;
    doubleTap.reset();
    if (Math.abs(dx) > Math.abs(dy)) api.slide(dx > 0 ? 'right' : 'left');
    else api.slide(dy > 0 ? 'down' : 'up');
    return true;
  }

  /**
   * Open the rules of the running round.
   *
   * The panel is read only and built from the configuration that is being played, so the same entry
   * answers for a finite level, an imported configuration and a hand written one. It is deliberately
   * not a settings surface: nothing in it can be edited, which is exactly what allows it to be drawn
   * over the board — the rule that no configuration surface may cover the board is untouched by it.
   *
   * @returns {void}
   */
  function openRules() {
    contentDialog({
      title: '本局规则',
      subtitle: `${api.presetName} · 棋盘 ${boardSizeText()}`,
      body: [rulesBlock(roundRules(api.config, api.assets.library))],
    });
  }

  /**
   * Open the mini lesson of one tile.
   *
   * Every substance the library holds has a lesson: the elements, the sugar ladder, the known
   * structures, and - for the compositions chemistry does not recognise - the text that explains
   * whether such a molecule exists at all. The dialog shows chemistry and nothing else, exactly the
   * same text the mini lesson section lists: the rules of this round are played, not read.
   *
   * @param {object} tile Tile record.
   * @returns {boolean} True when a lesson was shown.
   */
  function openLesson(tile) {
    const substance = api.assets.library.substances[tile.substance];
    if (!substance) return false;
    const lesson = lessonFor(substance.key, substance.familyX);
    if (!lesson) return false;
    // The player has found this on their own, so the hint about it has done its job: being told about
    // something you are already doing is noise.
    dismissHint();
    contentDialog({
      title: lesson.name,
      subtitle: substance.key,
      body: [lessonBlock(lesson, {
        formula: substance.key,
        // The dialog heading already carries the name.
        showName: false,
      })],
    });
    return true;
  }

  /**
   * Open the lesson of the tile under a point.
   *
   * The point is mapped to a board cell rather than to the element under it, so a tap always
   * means the cell the player is pointing at; an empty cell does nothing.
   *
   * @param {number} x Viewport x coordinate.
   * @param {number} y Viewport y coordinate.
   * @returns {boolean} True when a lesson was shown.
   */
  function openLessonAt(x, y) {
    const cell = board.cellAt(x, y);
    if (!cell) return false;
    const game = api.game;
    const tile = game.board.cells[cell.row * game.cols + cell.col];
    if (!tile) return false;
    return openLesson(tile);
  }

  /**
   * Wire pointer input on the board.
   *
   * A gesture is settled as soon as it crosses the threshold instead of waiting for the pointer to
   * be released: a quick flick raises `pointerup` late, or not at all, and the move then looks
   * unresponsive. Settling on the move also keeps one gesture to one slide, which is what a player
   * expects from a drag.
   *
   * Two taps in the same place open the lesson of that tile. The detector runs on pointer down, so
   * the mouse and the finger share one path, and it is reset whenever a gesture turns into a slide.
   *
   * @returns {void}
   */
  function wirePointer() {
    elements.shell.addEventListener('pointerdown', (event) => {
      if (dialogOpen()) return;
      if (doubleTap.tap({ x: event.clientX, y: event.clientY })) {
        gesture = null;
        openLessonAt(event.clientX, event.clientY);
        return;
      }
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
      doubleTap.reset();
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
    buildToolbar();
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
      doubleTap.reset();
    },
  };
}
