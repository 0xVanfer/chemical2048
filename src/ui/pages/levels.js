/**
 * Level page.
 *
 * The catalogue of finite levels, at its own address (`#/levels`) rather than at the bottom of the
 * menu. A level is a whole way of playing — a fixed supply spent against a goal — so it deserves a
 * page where every level can be described in full: what it hands out, what it asks for, and whether
 * this machine has ever cleared it. The menu keeps a single entry into this page and stays a menu.
 *
 * The page reads the levels from the configurations themselves, so a level is described by exactly
 * the rules that define it and adding a preset adds its card here with nothing else to keep in step.
 */

import { el } from '../dom.js?v=a514e99e58';
import { icon } from '../icons.js?v=22c0853709';
import { levelProgress, readFiniteLevels } from '../level-catalog.js?v=a9c8109c5f';

/**
 * Create the level page.
 *
 * @param {object} input Page input.
 * @param {object} input.api Application controller.
 * @param {HTMLElement} input.element Mount point.
 * @param {object} input.shell Application shell.
 * @param {() => (string|null)} [input.origin] Route name this page was entered from.
 * @param {(key: string) => void} input.startLevel Enters a preset as a round.
 * @param {(route: object) => void} input.navigate Router navigation.
 * @returns {{ render: () => void, clear: () => void }} Page.
 */
export function createLevelsPage(input) {
  const api = input.api;
  const element = input.element;
  const shell = input.shell;

  /**
   * Build the settings entry shown in the bar.
   *
   * @returns {object} Action description.
   */
  const settingsAction = () => ({
    label: '设置',
    icon: 'gear',
    attrs: { 'data-levels': 'settings' },
    onClick: () => input.navigate({ name: 'settings', section: null }),
  });

  /**
   * Build the way back.
   *
   * Back means where the player came from. The board offers this page from its own bottom bar, so a
   * player who came from a round and changes their mind returns to that round directly instead of
   * taking the detour through the menu that the bottom bar entry exists to remove. From the menu —
   * and on a direct visit to the address — the way back is the menu.
   *
   * @returns {object} Back description.
   */
  function backAction() {
    // The label is kept as short as the menu's own: on the narrowest phone the bar holds the way back,
    // the title and the actions on one line, and a longer word ellipsised the line under the title.
    return input.origin?.() === 'play'
      ? { label: '对局', onClick: () => input.navigate({ name: 'play', section: null }) }
      : { label: '主页', onClick: () => input.navigate({ name: 'home', section: null }) };
  }

  /**
   * Build one level card.
   *
   * @param {object} level Level row.
   * @param {number} index Position in the level order, zero based.
   * @returns {HTMLElement} Card element.
   */
  function levelCard(level, index) {
    const cleared = level.best !== null;
    return el('button.level-card', {
      class: cleared ? 'cleared' : null,
      attrs: { type: 'button', 'data-level': level.key },
      children: [
        el('div.level-head', {
          children: [
            el('span.level-no', { text: `第 ${index + 1} 关` }),
            el('span.name', { text: level.name }),
            cleared
              ? el('span.tag.best', {
                children: [icon('flag', 'tag-icon'), el('span', { text: `最佳 ${level.best} 步` })],
              })
              : el('span.tag', { text: '未通关' }),
          ],
        }),
        el('span.summary', { text: level.summary }),
        el('div.level-stats', {
          children: [
            el('span.stat-line', { text: `目标：做出 ${level.target}；做出比它更深的糖也一样算通关` }),
            el('span.stat-line', { text: `原料：${level.supply}，共 ${level.total} 个原子；做出目标要用 ${level.need} 个，多出来的可以浪费` }),
            // A level that treats unstable compositions as absent never has one on the board, so its
            // countdown tier never runs and printing it would describe a rule the round does not play.
            // Every other level runs its tier, because that is what the tier is for.
            el('span.stat-line', {
              text: level.policyKey === 'spillOverUnproducible'
                ? '凑不成分子的组合不会出现，棋盘上只留下真实存在的分子'
                : `凑不成分子的方块${level.tierPhrase}。${level.policy}`,
            }),
            level.current ? el('span.stat-line.current', { text: '当前配置' }) : null,
          ].filter(Boolean),
        }),
        icon('chevron', 'level-go'),
      ],
      on: { click: () => input.startLevel(level.key) },
    });
  }

  /**
   * Build the progress strip above the list.
   *
   * @param {{total: number, cleared: number}} progress Level counts.
   * @returns {HTMLElement} Progress element.
   */
  function progressBlock(progress) {
    const ratio = progress.total > 0 ? progress.cleared / progress.total : 0;
    return el('section.levels-progress', {
      children: [
        el('div.progress-copy', {
          children: [
            el('strong', { text: `已通关 ${progress.cleared} / ${progress.total} 关` }),
            el('span.progress-note', {
              text: '过关不难：做出这一关要求的那一级糖就行，做得更深也算过关。成绩只记在这台设备上。',
            }),
          ],
        }),
        el('div.progress-bar', {
          attrs: { role: 'presentation' },
          children: [el('span.progress-fill', { style: { width: `${Math.round(ratio * 100)}%` } })],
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
    const progress = levelProgress(levels);
    shell.render({
      view: element,
      title: '有限关卡',
      subtitle: `共 ${progress.total} 关 · 已通关 ${progress.cleared} 关`,
      back: backAction(),
      actions: [settingsAction()],
    });
    element.replaceChildren(
      progressBlock(progress),
      el('div.level-list', { children: levels.map(levelCard) }),
      el('p.hint', {
        text: '原料只发这一次，用完不再补；方块到点消失会把原子一起带走，所以越省越容易过关。',
      }),
    );
  }

  return {
    render,
    clear() {
      element.replaceChildren();
    },
  };
}
