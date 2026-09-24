/**
 * Settings page.
 *
 * One page, two depths: the index groups every section under the question a player is actually
 * asking, and a section shows the panel that configures it. Both render into the settings view,
 * which is a sibling of the game view and is never visible at the same time as the board — that
 * separation is the point of this page, and it replaces the editing modals that used to be layered
 * on top of the running game.
 *
 * The index used to be a flat list of six equal cards whose names were the names of the modules
 * behind them. It is now three groups — reading, shaping this game, moving data — because a player
 * arrives with one of those three in mind, and each card states the value of its own setting next to
 * its name so the index answers "what is set right now" without being opened.
 *
 * Every section can be left with one tap, and the bar carries both ways out on every depth: the menu
 * and the round. The menu is an action rather than the bar's back control because settings is reached
 * from three places, so its back control already has a different job on each depth; the action means
 * the same thing everywhere, and it mirrors the information area of a round, where the menu entry and
 * the settings entry sit next to each other as siblings.
 */

import { summarizeConfig } from '../../core/config/index.js?v=f46e7e8335';
import { el, shortHash } from '../dom.js?v=a514e99e58';
import { icon } from '../icons.js?v=22c0853709';
import { notify } from '../notifications.js?v=c5407b3730';
import { summaryBlock } from '../panels/shared.js?v=16e6181fed';
import { SETTINGS_GROUPS, sectionByKey } from './sections.js?v=8edadb6dc8';

/**
 * Icon of each section, addressed by the section key so the card list stays data driven.
 *
 * @type {Record<string, string>}
 */
const SECTION_ICONS = Object.freeze({
  lessons: 'book',
  presets: 'layers',
  io: 'exchange',
  substances: 'molecule',
  ugc: 'sparkles',
  debug: 'terminal',
});

/**
 * Create the settings page.
 *
 * @param {object} input Page input.
 * @param {object} input.api Application controller.
 * @param {HTMLElement} input.element Mount point.
 * @param {object} input.shell Application shell.
 * @param {(route: object) => void} input.navigate Router navigation.
 * @returns {{ render: (route: object) => void, clear: () => void }} Page.
 */
export function createSettingsPage(input) {
  const api = input.api;
  const element = input.element;
  const shell = input.shell;

  /** Route of the settings index. */
  const INDEX_ROUTE = { name: 'settings', section: null };

  /**
   * Build the action that leaves the page for the round.
   *
   * @returns {object} Action description.
   */
  const enterGameAction = () => ({
    label: '进入对局',
    icon: 'play',
    className: 'primary',
    onClick: () => input.navigate({ name: 'play', section: null }),
  });

  /**
   * Build the action that leaves the page for the menu.
   *
   * A player tuning a configuration can be in one of two minds: keep playing with it, or go back to
   * the menu the game started on. This is the second one, and it is offered at both depths — the
   * index and a section — so going home never means walking up through the index first.
   *
   * @returns {object} Action description.
   */
  const homeAction = () => ({
    label: '主页',
    icon: 'home',
    attrs: { 'data-settings': 'home' },
    onClick: () => input.navigate({ name: 'home', section: null }),
  });

  /**
   * Read the value currently held by one section, shown next to its name on the index.
   *
   * The value comes from the configuration that is being edited, so it is always the number the
   * player would find inside; sections without a single number worth quoting return an empty string
   * rather than a placeholder.
   *
   * @param {object} section Section definition.
   * @returns {string} Badge text.
   */
  function sectionBadge(section) {
    if (section.key === 'presets') return api.presetName;
    if (section.key === 'substances') {
      return `${Object.keys(api.config.substances ?? {}).length} 种`;
    }
    if (section.key === 'io') return `${api.configId.length} 字符`;
    return '';
  }

  /**
   * Build the navigation rail shown beside the content on a wide screen.
   *
   * On a phone the same navigation is the index itself, which is why the rail is the index rather
   * than a second menu: the two describe exactly the same six destinations.
   *
   * @param {string|null} activeKey Key of the section being shown, or null on the index.
   * @returns {HTMLElement} Rail element.
   */
  function railNode(activeKey) {
    /** One destination of the rail. */
    const item = (label, route, key) => el('button.rail-item', {
      text: label,
      class: key === activeKey ? 'active' : null,
      attrs: { type: 'button', 'aria-current': key === activeKey ? 'page' : null },
      on: { click: () => input.navigate(route) },
    });
    return el('nav.settings-rail', {
      attrs: { 'aria-label': '设置分区' },
      children: [
        item('设置首页', INDEX_ROUTE, null),
        ...SETTINGS_GROUPS.map((group) => el('div.rail-group', {
          children: [
            el('span.rail-group-name', { text: group.name }),
            ...group.sections.map((section) => item(section.name, {
              name: 'settings',
              section: section.key,
            }, section.key)),
          ],
        })),
      ],
    });
  }

  /**
   * Build one section card of the index.
   *
   * @param {object} section Section definition.
   * @returns {HTMLElement} Card element.
   */
  function cardNode(section) {
    const badge = sectionBadge(section);
    return el('button.settings-card', {
      attrs: { type: 'button', 'data-section': section.key },
      children: [
        icon(SECTION_ICONS[section.key] ?? 'molecule', 'card-icon'),
        el('span.card-body', {
          children: [
            // The value sits beside the name rather than beside the card: as a column of its own it
            // was squeezed to an ellipsis on a phone, where the summary needs every pixel it can get.
            el('span.card-head', {
              children: [
                el('span.name', { text: section.name }),
                badge ? el('span.card-badge', { text: badge }) : null,
              ].filter(Boolean),
            }),
            el('span.summary', { text: section.summary }),
          ],
        }),
        icon('chevron', 'card-go'),
      ],
      on: { click: () => input.navigate({ name: 'settings', section: section.key }) },
    });
  }

  /**
   * Build the configuration ID row.
   *
   * The configuration ID belongs to the configuration, not to the running round, so it is shown here
   * rather than during play: this is where a player copies it to share the exact rules they are
   * playing with.
   *
   * @returns {HTMLElement} Row element.
   */
  function hashRow() {
    return el('div.hash-row', {
      children: [
        el('span.tag', { text: '配置 ID' }),
        el('span.hash', { text: shortHash(api.configId, 26, 10), attrs: { title: api.configId } }),
        el('span.tag', { text: `${api.configId.length} 字符` }),
        el('button', {
          text: '复制',
          attrs: { type: 'button' },
          on: { click: () => api.copyHash() },
        }),
      ],
    });
  }

  /**
   * Render the section index.
   *
   * @returns {void}
   */
  function renderIndex() {
    const summary = summarizeConfig(api.config);
    shell.render({
      view: element,
      wide: true,
      title: '设置',
      subtitle: '改动立即写进配置 ID',
      actions: [homeAction(), enterGameAction()],
    });
    element.replaceChildren(
      el('div.settings-layout', {
        children: [
          railNode(null),
          el('div.settings-main', {
            children: [
              el('div.settings-overview', {
                children: [
                  summaryBlock([
                    { label: '棋盘', value: summary.board },
                    { label: '物质', value: `${summary.substanceTotal} 种` },
                    { label: '倒计时', value: summary.countdown },
                  ]),
                  hashRow(),
                ],
              }),
              ...SETTINGS_GROUPS.map((group) => el('section.settings-group', {
                children: [
                  el('div.group-head', {
                    children: [
                      el('h2', { text: group.name }),
                      el('p.group-note', { text: group.note }),
                    ],
                  }),
                  el('div.settings-list', { children: group.sections.map(cardNode) }),
                ],
              })),
            ],
          }),
        ],
      }),
    );
  }

  /**
   * Render one section.
   *
   * @param {object} section Section definition.
   * @returns {void}
   */
  function renderSection(section) {
    const panel = section.create(api, { close: () => input.navigate(INDEX_ROUTE) });
    const body = Array.isArray(panel.body) ? panel.body : [panel.body];
    const title = panel.title ?? section.name;
    const subtitle = panel.subtitle ?? section.summary;
    // The bar carries the name and the description of the section, so the body starts at the content
    // itself: a second heading inside the page would only repeat what the bar already says.
    shell.render({
      view: element,
      wide: true,
      title,
      subtitle,
      back: { label: '返回设置', onClick: () => input.navigate(INDEX_ROUTE) },
      actions: [homeAction(), enterGameAction()],
    });
    element.replaceChildren(
      el('div.settings-layout', {
        children: [
          railNode(section.key),
          el('div.settings-main', {
            children: [
              el('div.section-body', { children: body.filter(Boolean) }),
              panel.actions?.length
                ? el('div.section-actions', { children: panel.actions })
                : null,
            ],
          }),
        ],
      }),
    );
  }

  return {
    render(route) {
      const section = sectionByKey(route?.section ?? null);
      if (!section) {
        if (route?.section) notify('warn', '没有这一项设置', route.section);
        renderIndex();
        return;
      }
      renderSection(section);
    },
    clear() {
      element.replaceChildren();
    },
  };
}
