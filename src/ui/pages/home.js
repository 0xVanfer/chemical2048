/**
 * Home page.
 *
 * The menu the game starts on. It answers one question — what am I about to play — and offers
 * exactly two kinds of answer.
 *
 * An endless round is the game the board has always been: atoms keep coming, the ladder has no
 * depth limit, and there is nothing to finish. A finite round starts from a fixed stock instead, and
 * its goal is a specific sugar; the supply is the whole level, so every atom that leaves the board
 * before it is part of the goal is lost. The levels differ in the size of the supply and in how deep
 * the goal sits, which is the difficulty.
 *
 * The page reads its numbers from the configurations themselves rather than from a list written
 * here: a level is a configuration with a stock and a goal, so the rules that encode a level are
 * also the rules that display it.
 */

import { boardSizeText } from '../../core/board-shape.js';
import { createWorld, isFiniteWorld } from '../../core/world.js';
import { listPresets, presetByKey, presetConfig } from '../../core/config/index.js';
import { el } from '../dom.js';
import { summaryBlock } from '../panels/shared.js';
import { readLevelRecords } from '../storage.js';

/** Preset the endless mode starts from when the current configuration is not endless itself. */
const ENDLESS_PRESET = 'standard';

/**
 * Create the home page.
 *
 * @param {object} input Page input.
 * @param {object} input.api Application controller.
 * @param {HTMLElement} input.element Mount point.
 * @param {() => void} input.startLevel Enters a preset as a round.
 * @param {(route: object) => void} input.navigate Router navigation.
 * @returns {{ render: () => void, clear: () => void }} Page.
 */
export function createHomePage(input) {
  const api = input.api;
  const element = input.element;

  /**
   * Read the level a preset describes.
   *
   * @param {object} preset Preset metadata.
   * @returns {object|null} Level row, or null when the preset is not a finite level.
   */
  const readLevel = (preset) => {
    const config = presetConfig(preset.key);
    const world = createWorld(config, config.library?.elements ?? []);
    if (!isFiniteWorld(world)) return null;
    const supply = Object.entries(config.world?.stocks ?? {})
      .filter(([, amount]) => amount > 0)
      .map(([symbol, amount]) => `${symbol} ${amount}`)
      .join(' · ');
    const record = readLevelRecords()[preset.key];
    return {
      key: preset.key,
      preset,
      name: preset.name,
      summary: preset.summary,
      total: world.stock.reduce((sum, amount) => sum + amount, 0),
      supply,
      target: world.targetKey,
      best: Number.isFinite(record?.steps) ? record.steps : null,
      current: api.configId === preset.id,
    };
  };

  /**
   * Build one level card.
   *
   * @param {object} level Level row.
   * @returns {HTMLElement} Card element.
   */
  const levelCard = (level) => el('button.level-card', {
    attrs: { type: 'button', 'data-level': level.key },
    children: [
      el('div.level-head', {
        children: [
          el('span.name', { text: level.name }),
          level.best === null
            ? el('span.tag', { text: '未通关' })
            : el('span.tag.best', { text: `最佳 ${level.best} 步` }),
        ],
      }),
      el('span.summary', { text: level.summary }),
      el('div.level-stats', {
        children: [
          el('span.stat-line', { text: `原料共 ${level.total} 个原子（${level.supply}）` }),
          el('span.stat-line', { text: `目标：合成出 ${level.target}` }),
          level.current ? el('span.stat-line.current', { text: '当前配置' }) : null,
        ].filter(Boolean),
      }),
    ],
    on: { click: () => input.startLevel(level.key) },
  });

  /**
   * Build the mode block.
   *
   * @param {object[]} levels Finite levels.
   * @returns {HTMLElement} Mode field.
   */
  const modeBlock = (levels) => {
    // The endless card continues the configuration the player is already on; when that
    // configuration is a finite level, there is no endless round to continue and the standard
    // configuration is loaded instead.
    const currentIsFinite = isFiniteWorld(createWorld(api.config, api.config.library?.elements ?? []));
    return el('div.field', {
      children: [
        el('span.label', { text: '玩法' }),
        el('div.settings-list', {
          children: [
            el('div.mode-card', {
              children: [
                el('span.name', { text: '无尽玩法' }),
                el('span.summary', {
                  text: '原子不断出现，阶梯没有上限，对局没有终点。多余的物体会过期消失，留着一条链往上长就行。',
                }),
                el('div.row', {
                  children: [
                    el('button.primary', {
                      text: currentIsFinite ? '开始无尽' : '继续无尽',
                      attrs: { type: 'button', 'data-mode': 'endless' },
                      on: { click: () => input.startLevel(currentIsFinite ? ENDLESS_PRESET : api.presetKey) },
                    }),
                    el('span.hint-inline', {
                      text: currentIsFinite
                        ? `将载入${presetByKey(ENDLESS_PRESET)?.name ?? ENDLESS_PRESET}配置（当前是有限关卡）`
                        : `当前配置：${api.presetName}`,
                    }),
                  ],
                }),
              ],
            }),
            el('div.mode-card', {
              children: [
                el('span.name', { text: '有限玩法' }),
                el('span.summary', {
                  text: '只发一份固定原料。原料取完不再补，方块消失会带走它的原子，浪费越多越难通关。',
                }),
                el('div.row', {
                  children: [
                    el('button', {
                      text: '从第一关开始',
                      attrs: { type: 'button', 'data-mode': 'finite' },
                      on: { click: () => input.startLevel(levels[0]?.key ?? ENDLESS_PRESET) },
                    }),
                    el('span.hint-inline', { text: `共 ${levels.length} 关，越往下原料越多、目标越深` }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    });
  };

  /**
   * Render the page.
   *
   * @returns {void}
   */
  const render = () => {
    const levels = listPresets().map(readLevel).filter(Boolean);

    element.replaceChildren(
      el('header.page-head', {
        children: [
          el('h1', { text: 'CHO-2048' }),
          el('p', { text: '按原子守恒合成物质。糖类家族 (CH2O)x 合成得越深越好。' }),
        ],
      }),
      modeBlock(levels),
      el('div.field', {
        attrs: { id: 'home-levels' },
        children: [
          el('span.label', { text: '有限关卡' }),
          el('div.level-list', { children: levels.map(levelCard) }),
          el('p.hint', {
            text: '原料只发一次，方块到期消失会把原子一起带走，所以越省越容易通关。通关步数只记在本机。',
          }),
        ],
      }),
      summaryBlock([
        { label: '当前配置', value: api.presetName },
        { label: '棋盘', value: boardSizeText() },
        { label: '元素', value: (api.config.library?.elements ?? []).join(' ') || '—' },
        { label: '物质', value: `${Object.keys(api.config.substances ?? {}).length} 种` },
      ]),
      el('div.row', {
        children: [
          el('button', {
            text: '设置',
            attrs: { type: 'button', 'data-home': 'settings' },
            on: { click: () => input.navigate({ name: 'settings', section: null }) },
          }),
          el('button', {
            text: '进入对局',
            attrs: { type: 'button', 'data-home': 'play' },
            on: { click: () => input.navigate({ name: 'play', section: null }) },
          }),
        ],
      }),
    );
  };

  return {
    render,
    clear() {
      element.replaceChildren();
    },
  };
}
