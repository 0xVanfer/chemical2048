/**
 * Application shell.
 *
 * One bar at the top of the document for the whole application: where the player is, the way back,
 * and the single action that leaves the current surface. Every page used to draw a header of its
 * own, which made four surfaces look like four documents that happened to share a stylesheet; the
 * location is described in one place here instead, so the bar keeps its place, its height and its
 * buttons across a route change, and no page has to know how it is addressed.
 *
 * The bar is emptied while a round is running. The playing surface owns the whole screen and draws
 * its own information area, so no navigation control can ever end up over the board — that rule is
 * enforced structurally here rather than remembered by every page that might add a button.
 *
 * The shell also owns the enter transition: switching surfaces replays one short animation on the
 * view that becomes visible, which is what makes a navigation read as a change of place instead of a
 * silent repaint. The animation is restarted through a forced reflow because removing and re-adding
 * a class in the same frame does not restart a CSS animation.
 */

import { el } from './dom.js?v=a514e99e58';
import { icon } from './icons.js?v=22c0853709';

/**
 * Molecule mark of the bar, drawn inline.
 *
 * The letters would be unreadable at this size, so the mark is the shape alone: one carbon bonded to
 * one oxygen and one hydrogen, which is the same molecule the menu hero draws.
 */
const LOGO_MARK = '<svg class="bar-logo-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">'
  + '<line class="bond" x1="16" y1="16.6" x2="26.4" y2="10.4"/>'
  + '<line class="bond" x1="16" y1="16.6" x2="6.6" y2="9.6"/>'
  + '<circle class="ball ball-c" cx="16" cy="16.6" r="6.6"/>'
  + '<circle class="ball ball-o" cx="26.4" cy="10.4" r="3.8"/>'
  + '<circle class="ball ball-h" cx="6.6" cy="9.6" r="2.9"/>'
  + '</svg>';

/**
 * Create the shell.
 *
 * @param {object} input Shell input.
 * @param {HTMLElement} input.element Bar element.
 * @returns {{ render: (state: object) => void, clear: () => void }} Shell.
 */
export function createShell(input) {
  const bar = input.element;

  /**
   * Replay the enter animation of a view.
   *
   * @param {HTMLElement|undefined} view View element.
   * @returns {void}
   */
  function replayEnter(view) {
    if (!view) return;
    view.classList.remove('route-enter');
    // Reading the box flushes the pending style change, so the class below starts a new animation
    // instead of being folded into the one already running.
    view.getBoundingClientRect?.();
    view.classList.add('route-enter');
  }

  /**
   * Build the action buttons of the bar.
   *
   * The label is written twice: as the text of its own span, and as the accessible name of the
   * button. On the narrowest phones the text is dropped by the stylesheet so the page name keeps its
   * room — an action always carries an icon, which is what is left standing when the words go — and
   * the accessible name is then the only thing that still says what the button does.
   *
   * @param {Array<object>} actions Action descriptions.
   * @returns {HTMLElement} Action container.
   */
  function actionsNode(actions) {
    return el('div.bar-actions', {
      children: actions.map((action) => el('button.bar-action', {
        class: [action.className, action.icon ? 'bar-action-has-icon' : null],
        attrs: { type: 'button', 'aria-label': action.label, ...(action.attrs ?? {}) },
        children: [
          action.icon ? icon(action.icon, 'bar-action-icon') : null,
          el('span.bar-action-label', { text: action.label }),
        ].filter(Boolean),
        on: action.onClick ? { click: action.onClick } : {},
      })),
    });
  }

  /**
   * Build the back control of the bar.
   *
   * @param {{label: string, route?: object, onClick?: () => void}} back Back description.
   * @returns {HTMLElement} Back button.
   */
  function backNode(back) {
    return el('button.bar-back', {
      attrs: { type: 'button' },
      children: [icon('chevron', 'flip'), el('span', { text: back.label })],
      on: { click: () => back.onClick?.() },
    });
  }

  /**
   * Build the brand mark.
   *
   * @returns {HTMLElement} Mark element.
   */
  function logoNode() {
    return el('span.bar-logo', { html: LOGO_MARK });
  }

  /**
   * Render the bar for one surface.
   *
   * @param {object} state Bar state.
   * @param {HTMLElement} [state.view] View that becomes visible.
   * @param {boolean} [state.brand] Draw the molecule mark.
   * @param {string} [state.title] Surface title.
   * @param {string} [state.subtitle] Line under the title.
   * @param {object|null} [state.back] Back control.
   * @param {boolean} [state.wide] Widen the bar to a page that needs the room.
   * @param {Array<object>} [state.actions] Action buttons.
   * @returns {void}
   */
  function render(state = {}) {
    if (!bar) return;
    // The bar is aligned with the column of the surface it describes, which is what makes the two
    // read as one page instead of a header floating over a document.
    bar.classList.toggle('bar-wide', state.wide === true);
    const children = [];
    if (state.back) children.push(backNode(state.back));
    else if (state.brand) children.push(logoNode());

    if (state.title) {
      children.push(el('div.bar-title', {
        children: [
          el('strong', { text: state.title }),
          state.subtitle ? el('span', { text: state.subtitle }) : null,
        ].filter(Boolean),
      }));
    }
    if (state.actions?.length) children.push(actionsNode(state.actions));
    bar.replaceChildren(...children);
    bar.hidden = children.length === 0;
    replayEnter(state.view);
  }

  /**
   * Empty the bar.
   *
   * @returns {void}
   */
  function clear() {
    if (!bar) return;
    bar.replaceChildren();
    bar.hidden = true;
  }

  return { render, clear };
}
