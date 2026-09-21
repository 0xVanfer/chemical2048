/**
 * Top information bar.
 *
 * Shows the state of the running round at a glance: how many steps have been taken and the largest
 * substance made so far. Numbers the player cannot act on are left out on purpose. The board
 * occupancy is one of them, because the board is right there and the cells count themselves, and the
 * depth of the target family is another, because it is an internal index rather than something a
 * player reads a molecule by.
 *
 * A round has no target and no outcome, so nothing here describes either of them, and the
 * configuration ID is not shown during play: it belongs with the configuration and therefore
 * lives on the settings page. The only navigation entry here is settings; everything that
 * configures the game lives there, never over the board.
 */

import { el, formatNumber } from './dom.js';

/**
 * Create the header view.
 *
 * @param {object} input View input.
 * @param {HTMLElement} input.element Header container.
 * @param {() => object} input.getGame Returns the current game state.
 * @param {() => object} input.getConfig Returns the current configuration.
 * @param {() => string} input.getPresetName Returns the active preset name.
 * @param {() => void} input.onOpenSettings Opens the settings view.
 * @returns {{ render: () => void }} Header view.
 */
export function createHud(input) {
  const element = input.element;

  /**
   * Render the header.
   *
   * @returns {void}
   */
  function render() {
    const game = input.getGame();
    const config = input.getConfig();

    element.replaceChildren(
      el('div.hud-head', {
        children: [
          el('div.hud-title', {
            children: [
              'CHO-2048',
              el('small', {
                text: `${input.getPresetName()} · ${config.board?.rows ?? 0}×${config.board?.cols ?? 0}`,
              }),
            ],
          }),
          el('button.settings-entry', {
            text: '设置',
            attrs: { type: 'button' },
            on: { click: () => input.onOpenSettings() },
          }),
        ],
      }),
      el('div.hud-stats', {
        children: [
          stat('步数', formatNumber(game.step)),
          stat('最高产物', game.stats.maxProduct || '—'),
        ],
      }),
    );
  }

  /**
   * Build one statistic block.
   *
   * @param {string} label Label text.
   * @param {string} value Value text.
   * @returns {HTMLElement} Statistic element.
   */
  function stat(label, value) {
    return el('div.stat', {
      children: [el('span.label', { text: label }), el('span.value', { text: value })],
    });
  }

  return { render };
}
