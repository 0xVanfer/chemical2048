/**
 * Top information bar.
 *
 * Shows the rules of the current configuration at a glance: step count, target, best product,
 * best target family index, board occupancy and the configuration ID. The ID is displayed in
 * abbreviated form and can be copied in full, which is how a configuration is shared.
 */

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
 * @param {() => object} input.getPresetInfo Returns the active preset description.
 * @param {() => void} input.onCopyHash Copy action.
 * @param {() => void} input.onOpenDebug Opens the debug panel.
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
    const id = input.getConfigId();
    const goal = config.goal ?? {};
    const targetText = goal.familyMode === 'specific'
      ? `合成 ${goal.specificSubstance || '未指定'}`
      : goal.familyMode === 'count'
        ? `同时存在 ${goal.requiredCount ?? 1} 个目标态`
        : `x ≥ ${goal.targetX ?? 1}`;
    const statusText = game.status === 'playing'
      ? '进行中'
      : game.status === 'won'
        ? '已达成目标'
        : `已结束 · ${game.endKey ?? ''}`;

    element.replaceChildren(
      el('div.hud-title', {
        children: [
          'CHO-2048',
          el('small', { text: `${input.getPresetName()} · ${config.board?.rows ?? 0}×${config.board?.cols ?? 0} · 目标 ${targetText}` }),
        ],
      }),
      el('div.hash-row', {
        children: [
          el('span.tag', { text: '配置 ID' }),
          el('span.hash', { text: shortHash(id, 34, 14), attrs: { title: id } }),
          el('span.tag', { text: `${id.length} 字符` }),
          el('button', {
            text: '复制',
            attrs: { type: 'button' },
            on: { click: () => input.onCopyHash() },
          }),
          el('button', {
            text: '调试',
            attrs: { type: 'button' },
            on: { click: () => input.onOpenDebug() },
          }),
        ],
      }),
      el('div.hud-stats', {
        children: [
          stat('步数', formatNumber(game.step)),
          stat('目标', targetText),
          stat('最高产物', game.stats.maxProduct || '—'),
          stat('最高 x', String(game.stats.maxX)),
          stat('棋盘占用', `${game.board.cells.filter(Boolean).length} / ${game.rows * game.cols}`),
          stat('状态', statusText),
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
