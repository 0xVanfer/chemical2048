/**
 * Home page.
 *
 * The menu the game starts on, built as three layers of decreasing weight instead of one column of
 * equally loud cards.
 *
 * The first layer is the identity of the game: the brand, one line of what it is about, and the
 * molecule mark. The second layer is the single action that matters — going back to the round that is
 * already in progress, with the numbers of that round quoted next to it — because a player who has
 * been here before wants to play, not to choose. Only the third layer offers the choices: the two
 * modes, and behind them the catalogue of levels.
 *
 * Choosing a level is a page of its own (`#/levels`) rather than a list at the bottom of the menu, so
 * this file stays about *how* the game is played and the level page stays about *which* level.
 *
 * The hero art is inline SVG and CSS only: the menu then has no image asset to wait for, and the
 * decoration pauses itself under reduced motion.
 */

import { boardSizeText } from '../../core/board-shape.js?v=63414b111e';
import { CONFIG_FORMAT_VERSION } from '../../core/config/codec.js?v=b33392ea8b';
import { presetByKey } from '../../core/config/index.js?v=f46e7e8335';
import { el } from '../dom.js?v=a514e99e58';
import { icon } from '../icons.js?v=22c0853709';
import { isFiniteConfig, levelProgress, readFiniteLevels } from '../level-catalog.js?v=a9c8109c5f';
import { loadSnapshot } from '../storage.js?v=40a6865ed7';

/** Preset the endless mode falls back to when the current configuration is a finite level. */
const ENDLESS_PRESET = 'standard';

/**
 * Molecule mark of the hero block: one carbon, one oxygen and two hydrogens.
 *
 * The letters are part of the artwork, so they are painted as text inside the atoms rather than
 * left to fonts the surrounding page uses; the stylesheet colours the atoms through the classes.
 */
const HERO_MOLECULE = '<svg class="hero-molecule" viewBox="0 0 132 132" aria-hidden="true" focusable="false">'
  + '<line class="bond" x1="66" y1="66" x2="104" y2="44"/>'
  + '<line class="bond" x1="66" y1="66" x2="34" y2="40"/>'
  + '<line class="bond" x1="66" y1="66" x2="68" y2="106"/>'
  + '<circle class="atom atom-c" cx="66" cy="66" r="20"/>'
  + '<circle class="atom atom-o" cx="104" cy="44" r="13"/>'
  + '<circle class="atom atom-h" cx="34" cy="40" r="9"/>'
  + '<circle class="atom atom-h2" cx="68" cy="106" r="9"/>'
  + '<text class="symbol" x="66" y="72" text-anchor="middle">C</text>'
  + '<text class="symbol small" x="104" y="49" text-anchor="middle">O</text>'
  + '<text class="symbol tiny" x="34" y="44" text-anchor="middle">H</text>'
  + '<text class="symbol tiny" x="68" y="110" text-anchor="middle">H</text>'
  + '</svg>';

/**
 * Create the home page.
 *
 * @param {object} input Page input.
 * @param {object} input.api Application controller.
 * @param {HTMLElement} input.element Mount point.
 * @param {object} input.shell Application shell.
 * @param {() => void} input.startLevel Enters a preset as a round.
 * @param {(route: object) => void} input.navigate Router navigation.
 * @returns {{ render: () => void, clear: () => void }} Page.
 */
export function createHomePage(input) {
  const api = input.api;
  const element = input.element;
  const shell = input.shell;

  /** Route of the settings index. */
  const SETTINGS_ROUTE = { name: 'settings', section: null };

  /**
   * Build the settings entry shown in the bar.
   *
   * @returns {object} Action description.
   */
  const settingsAction = () => ({
    label: '设置',
    icon: 'gear',
    attrs: { 'data-home': 'settings' },
    onClick: () => input.navigate(SETTINGS_ROUTE),
  });

  /**
   * Build the hero block.
   *
   * @returns {HTMLElement} Hero element.
   */
  function heroBlock() {
    return el('header.hero', {
      children: [
        el('div.hero-art', { html: HERO_MOLECULE }),
        el('div.hero-copy', {
          children: [
            el('span.hero-badge', { text: '化学合成 · 2048 变体' }),
            el('h1', { text: 'CHO-2048' }),
            el('p.hero-tagline', {
              text: '按原子守恒合成物质，糖类家族 (CH2O)x 越深越好。',
            }),
          ],
        }),
        el('span.hero-dot.d1'),
        el('span.hero-dot.d2'),
        el('span.hero-dot.d3'),
      ],
    });
  }

  /**
   * Describe the round that is in progress.
   *
   * @returns {string} One line of numbers.
   */
  function roundMeta() {
    const game = api.game;
    if (!game) return '还没有对局';
    if (isFiniteConfig(api.config)) {
      const world = game.world;
      const left = world.stock.reduce((sum, amount) => sum + amount, 0);
      return `目标 ${world.targetKey} · 剩余原料 ${left} 个原子 · 已走 ${game.step} 步`;
    }
    return `已走 ${game.step} 步 · 最高产物 ${game.stats.maxProduct || '—'}`;
  }

  /**
   * Build the resume panel: the one action that matters, with the state of the round beside it.
   *
   * @returns {HTMLElement} Panel element.
   */
  function resumeBlock() {
    return el('section.home-cta', {
      children: [
        el('div.cta-copy', {
          children: [
            el('span.cta-kicker', { text: '当前对局' }),
            el('strong.cta-title', { text: api.presetName }),
            el('span.cta-meta', { text: roundMeta() }),
          ],
        }),
        el('button.primary.cta-go', {
          attrs: { type: 'button', 'data-home': 'play' },
          children: [icon('play', 'cta-icon'), el('span', { text: '继续对局' })],
          on: { click: () => input.navigate({ name: 'play', section: null }) },
        }),
      ],
    });
  }

  /**
   * Build one mode card.
   *
   * @param {object} mode Mode description.
   * @param {string} mode.iconName Icon of the mode.
   * @param {string} mode.name Mode name.
   * @param {string} mode.summary What the mode is.
   * @param {HTMLElement} mode.action The control that enters the mode.
   * @param {string} mode.hint Note under the summary.
   * @returns {HTMLElement} Mode card.
   */
  function modeCard(mode) {
    return el('div.mode-card', {
      children: [
        el('div.mode-title', {
          children: [
            icon(mode.iconName, 'mode-icon'),
            el('span.name', { text: mode.name }),
          ],
        }),
        el('span.summary', { text: mode.summary }),
        // The note says what state the mode is in, so it belongs with the description and before the
        // control that acts on it.
        el('span.hint-inline', { text: mode.hint }),
        el('div.mode-actions', { children: [mode.action] }),
      ],
    });
  }

  /**
   * Describe the endless entry: which round it opens, and whether that is a start or a continuation.
   *
   * The entry opens the round of one configuration — the one being played when that one is endless
   * already, and the standard preset when the current one is a level. Whether that counts as starting
   * or as continuing is a fact about the round, not about the mode: it continues whenever there is a
   * round to come back to, which is the board on screen or a stored round of the configuration it
   * would load. Worded from the mode instead, the card says "start" to a player who is standing in a
   * level while an endless round waits in storage, and pressing it then continues to their surprise.
   *
   * @returns {{ key: string, resumes: boolean, hint: string }} Entry description.
   */
  function endlessEntry() {
    const currentIsFinite = isFiniteConfig(api.config);
    const key = currentIsFinite ? ENDLESS_PRESET : api.presetKey;
    // A configuration that is not one of the built in presets has no key to look up, and the round it
    // opens is the one already loaded.
    const id = presetByKey(key)?.id ?? api.configId;
    const resumes = id === api.configId || loadSnapshot(id) !== null;
    if (!currentIsFinite) return { key, resumes, hint: `当前配置：${api.presetName}` };
    return {
      key,
      resumes,
      hint: resumes
        ? '标准预设里还留着一局没走完，进去会接着那一局；这一关的进度会留着'
        : '当前配置是有限关卡，进入无尽玩法会载入标准预设；这一关的进度会留着',
    };
  }

  /**
   * Build the mode block: the two ways this game is played.
   *
   * The finite levels come first. A level is a whole round with a beginning and an end, so it is the
   * mode that answers "what do I do now"; the endless round continues whatever configuration is
   * already loaded, and a player who wants it does not have to look for it.
   *
   * @param {Array<object>} levels Finite levels, for the counts on the finite card.
   * @returns {HTMLElement} Field element.
   */
  function modeBlock(levels) {
    const endless = endlessEntry();
    const progress = levelProgress(levels);
    return el('div.field', {
      children: [
        el('span.label', { text: '玩法' }),
        el('div.mode-grid', {
          children: [
            modeCard({
              iconName: 'target',
              name: '有限玩法',
              summary: '原料只发一份，用完不补。',
              action: el('button.primary', {
                text: '选择关卡',
                attrs: { type: 'button', 'data-mode': 'finite' },
                on: { click: () => input.navigate({ name: 'levels', section: null }) },
              }),
              hint: `共 ${progress.total} 关，已通关 ${progress.cleared} 关`,
            }),
            modeCard({
              iconName: 'infinity',
              name: '无尽玩法',
              summary: '原子不断出现，合成没有上限。',
              action: el('button', {
                text: endless.resumes ? '继续无尽' : '开始无尽',
                attrs: { type: 'button', 'data-mode': 'endless' },
                on: { click: () => input.startLevel(endless.key) },
              }),
              hint: endless.hint,
            }),
          ],
        }),
      ],
    });
  }

  /**
   * Build the footer strip.
   *
   * The configuration ID and the format version live here rather than on a settings page of their own:
   * they are the two facts that identify what is being played, and a player who wants to report a
   * problem should not have to go looking for them.
   *
   * @returns {HTMLElement} Footer element.
   */
  function footerBlock() {
    const elements = (api.config.library?.elements ?? []).join(' ') || '—';
    return el('footer.home-foot', {
      children: [
        el('div.foot-facts', {
          children: [
            el('span.foot-fact', { text: `棋盘 ${boardSizeText()}` }),
            el('span.foot-fact', { text: `元素 ${elements}` }),
            el('span.foot-fact', { text: `物质 ${Object.keys(api.config.substances ?? {}).length} 种` }),
          ],
        }),
        el('div.foot-links', {
          children: [
            el('button.link-button', {
              text: '排行榜',
              attrs: { type: 'button', 'data-home': 'leaderboard' },
              on: { click: () => input.navigate({ name: 'leaderboard', section: null }) },
            }),
            el('button.link-button', {
              text: '小课堂',
              attrs: { type: 'button', 'data-home': 'lessons' },
              on: { click: () => input.navigate({ name: 'settings', section: 'lessons' }) },
            }),
            el('span.foot-version', {
              text: `配置格式 v${CONFIG_FORMAT_VERSION} · 配置 ID ${api.configId.length} 字符`,
            }),
          ],
        }),
      ],
    });
  }

  /**
   * Render the page.
   *
   * @returns {void}
   */
  function render() {
    const levels = readFiniteLevels(api.configId);
    shell.render({
      view: element,
      brand: true,
      title: 'CHO-2048',
      subtitle: `${api.presetName} · ${boardSizeText()}`,
      actions: [settingsAction()],
    });
    element.replaceChildren(
      heroBlock(),
      resumeBlock(),
      modeBlock(levels),
      footerBlock(),
    );
  }

  return {
    render,
    clear() {
      element.replaceChildren();
    },
  };
}
