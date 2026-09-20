/**
 * Top information bar.
 *
 * Shows the state of the running round at a glance — steps, status, best product, best target
 * index, board occupancy and the configuration ID — in a block that stays short on a phone: the
 * statistics that are merely nice to know are marked optional and dropped by the stylesheet on
 * narrow screens, so the board keeps the vertical space instead.
 *
 * The ID is displayed in abbreviated form and can be copied in full, which is how a configuration
 * is shared. The only navigation entry here is settings: everything that configures the game
 * lives there, never over the board.
 */

import { LOSE_CONDITIONS } from '../core/config/options.js';
import { el, formatNumber, shortHash } from './dom.js';

/**
 * Create the header view.
 *
 * @param {object} input View input.
 * @param {HTMLElement} input.element Header container.
 * @param {() => object} input.getGame Returns the current game state.
 * @param {() => object} input.getConfig Returns the current configuration.
 * @param {() => string} input.getConfigId Returns the current configuration ID.
 * @param {() => string} input.getPresetName Returns the active preset name.
 * @param {() => void} input.onCopyHash Copy action.
 * @param {() => void} input.onOpenSettings Opens the settings view.
 * @returns {{ render: () => void }} Header view.
 */
export function createHud(input) {
  const element = input.element;

  /**
   * Describe the victory condition of the current configuration in one line.
   *
   * @param {object} config Current configuration.
   * @returns {string} Target description.
   */
  function targetText(config) {
    const goal = config.goal ?? {};
    if (goal.familyMode === 'specific') return `合成 ${goal.specificSubstance || '未指定'}`;
    if (goal.familyMode === 'count') return `同时存在 ${goal.requiredCount ?? 1} 个目标态`;
    return `x ≥ ${goal.targetX ?? 1}`;
  }

  /**
   * Render the header.
   *
   * @returns {void}
   */
  function render() {
    const game = input.getGame();
    const config = input.getConfig();
    const id = input.getConfigId();
    const target = targetText(config);
    // The engine reports the failure as a configuration key; the header shows the Chinese label of
    // that condition so the status line never mixes an internal key into the interface.
    const loseLabel = LOSE_CONDITIONS.find((condition) => condition.key === game.endKey)?.label ?? '';
    const statusText = game.status === 'playing'
      ? '进行中'
      : game.status === 'won'
        ? '已达成目标'
        : `已结束${loseLabel ? ` · ${loseLabel}` : ''}`;

    element.replaceChildren(
      el('div.hud-head', {
        children: [
          el('div.hud-title', {
            children: [
              'CHO-2048',
              el('small', {
                text: `${input.getPresetName()} · ${config.board?.rows ?? 0}×${config.board?.cols ?? 0} · 目标 ${target}`,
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
          stat('状态', statusText),
          stat('最高 x', String(game.stats.maxX), true),
          stat('棋盘占用', `${game.board.cells.filter(Boolean).length} / ${game.rows * game.cols}`, true),
          stat('目标', target, true),
        ],
      }),
      el('div.hash-row', {
        children: [
          el('span.tag', { text: '配置 ID' }),
          el('span.hash', { text: shortHash(id, 26, 10), attrs: { title: id } }),
          el('span.tag', { text: `${id.length} 字符` }),
          el('button', {
            text: '复制',
            attrs: { type: 'button' },
            on: { click: () => input.onCopyHash() },
          }),
        ],
      }),
    );
  }

  /**
   * Build one statistic block.
   *
   * @param {string} label Label text.
   * @param {string} value Value text.
   * @param {boolean} [optional] True when the block may be hidden on narrow screens.
   * @returns {HTMLElement} Statistic element.
   */
  function stat(label, value, optional = false) {
    return el('div.stat', {
      class: optional ? 'optional' : '',
      children: [el('span.label', { text: label }), el('span.value', { text: value })],
    });
  }

  return { render };
}
