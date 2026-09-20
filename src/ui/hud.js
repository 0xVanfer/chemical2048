/**
 * Top information bar.
 *
 * Shows the state of the running round at a glance — steps, best product, best target index and
 * board occupancy. All four are shown at every width: the target index is the only number that
 * says how far the ladder has been climbed, so hiding it on a phone leaves the player with a
 * chemical name that never changes once a large intermediate has been made.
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
          stat('最高 x', String(game.stats.maxX)),
          stat('棋盘占用', `${game.board.cells.filter(Boolean).length} / ${game.rows * game.cols}`),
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
