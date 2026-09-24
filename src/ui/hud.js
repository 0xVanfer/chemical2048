/**
 * Top information bar.
 *
 * Shows the state of the running round at a glance, and the two modes show different things because
 * they are played differently. An endless round is about how far up the ladder the player has
 * climbed, so it shows the steps and the largest substance made so far. A finite round is about
 * spending a fixed supply, so it shows the steps, the sugar the level asks for, and how much of the
 * supply is left — the last of which is the number the whole mode is played against.
 *
 * Numbers the player cannot act on are left out on purpose. The board occupancy is one of them,
 * because the board is right there and the cells count themselves, and the depth of the target
 * family is another, because it is an internal index rather than something a player reads a molecule
 * by; a finite level shows the formula it wants instead.
 *
 * A round has no outcome in the endless mode, so nothing here describes one. The configuration ID is
 * not shown during play either: it belongs with the configuration and therefore lives on the
 * settings page. The three entries are the rules of this round, the menu and the settings;
 * everything that configures the game lives behind the last one, never over the board.
 */

import { boardSizeText } from '../core/board-shape.js?v=63414b111e';
import { isFiniteWorld } from '../core/world.js?v=ebc0ea5e62';
import { el, formatNumber } from './dom.js?v=a514e99e58';

/**
 * Create the header view.
 *
 * @param {object} input View input.
 * @param {HTMLElement} input.element Header container.
 * @param {() => object} input.getGame Returns the current game state.
 * @param {() => string} input.getPresetName Returns the active preset name.
 * @param {() => void} input.onOpenRules Opens the rules of the running round.
 * @param {() => void} input.onOpenSettings Opens the settings view.
 * @param {() => void} input.onOpenHome Opens the menu.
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
    const finite = isFiniteWorld(game.world);

    element.replaceChildren(
      el('div.hud-head', {
        children: [
          el('div.hud-title', {
            children: [
              'CHO-2048',
              el('small', {
                text: `${input.getPresetName()} · ${boardSizeText()}`,
              }),
            ],
          }),
          el('div.hud-actions', {
            children: [
              // The rules of this round come first: a player who does not know what the round asks
              // for is not helped by leaving it.
              el('button.hud-button.rules-entry', {
                text: '本局规则',
                attrs: { type: 'button' },
                on: { click: () => input.onOpenRules() },
              }),
              el('button.hud-button', {
                text: '主页',
                attrs: { type: 'button' },
                on: { click: () => input.onOpenHome() },
              }),
              el('button.hud-button.settings-entry', {
                text: '设置',
                attrs: { type: 'button' },
                on: { click: () => input.onOpenSettings() },
              }),
            ],
          }),
        ],
      }),
      el('div.hud-stats', { children: finite ? supplyStats(game) : endlessStats(game) }),
    );
  }

  /**
   * Statistics of an endless round.
   *
   * @param {object} game Game state.
   * @returns {HTMLElement[]} Statistic elements.
   */
  function endlessStats(game) {
    return [
      stat('步数', formatNumber(game.step)),
      stat('最高产物', game.stats.maxProduct || '—'),
    ];
  }

  /**
   * Statistics of a finite round: what is wanted, and what is left to spend on it.
   *
   * @param {object} game Game state.
   * @returns {HTMLElement[]} Statistic elements.
   */
  function supplyStats(game) {
    const symbols = game.world.elements.join('/');
    return [
      stat('步数', formatNumber(game.step)),
      stat('目标', game.world.targetKey || '—'),
      stat(`剩余原料 ${symbols}`, game.world.stock.join('/')),
    ];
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
