/**
 * Settings page.
 *
 * One page, two depths: the index lists every section, and a section shows the panel that
 * configures it. Both render into the settings view, which is a sibling of the game view and is
 * never visible at the same time as the board — that separation is the point of this page, and it
 * replaces the editing modals that used to be layered on top of the running game.
 *
 * Every section ends with a back button and the way back to the game, so a player can always
 * leave with one tap.
 */

import { summarizeConfig } from '../../core/config/index.js';
import { el, shortHash } from '../dom.js';
import { notify } from '../notifications.js?v=20260920-6';
import { summaryBlock } from '../panels/shared.js';
import { sectionByKey, SETTINGS_SECTIONS } from './sections.js';

/**
 * Create the settings page.
 *
 * @param {object} input Page input.
 * @param {object} input.api Application controller.
 * @param {HTMLElement} input.element Mount point.
 * @param {(route: object) => void} input.navigate Router navigation.
 * @returns {{ render: (route: object) => void, clear: () => void }} Page.
 */
export function createSettingsPage(input) {
  const api = input.api;
  const element = input.element;

  /**
   * Build the page header.
   *
   * @param {object} options Header options.
   * @param {string} options.title Title text.
   * @param {string} [options.subtitle] Subtitle text.
   * @param {string} options.backText Back button label.
   * @param {object|null} options.backRoute Route the back button leads to.
   * @returns {HTMLElement} Header element.
   */
  function buildHeader(options) {
    const children = [];
    if (options.backRoute) {
      children.push(el('button', {
        text: options.backText,
        attrs: { type: 'button' },
        on: { click: () => input.navigate(options.backRoute) },
      }));
    }
    children.push(el('div.title', {
      children: [
        el('h2', { text: options.title }),
        options.subtitle ? el('p', { text: options.subtitle }) : null,
      ],
    }));
    children.push(el('button', {
      text: '回到对局',
      attrs: { type: 'button' },
      on: { click: () => input.navigate({ name: 'play', section: null }) },
    }));
    return el('div.settings-head', { children });
  }

  /**
   * Render the section index.
   *
   * The configuration ID belongs to the configuration, not to the running round, so it is shown
   * here rather than during play: this is where a player copies it to share the exact rules they
   * are playing with.
   *
   * @returns {void}
   */
  function renderIndex() {
    const summary = summarizeConfig(api.config);
    const cards = SETTINGS_SECTIONS.map((section) => el('button.settings-card', {
      attrs: { type: 'button' },
      children: [
        el('span.name', { text: section.name }),
        el('span.summary', { text: section.summary }),
      ],
      on: {
        click: () => input.navigate({ name: 'settings', section: section.key }),
      },
    }));

    element.replaceChildren(
      buildHeader({
        title: '设置',
        subtitle: '全部配置都在这里，改动立即写进配置 ID，不影响正在进行的对局',
        backText: '回到对局',
        backRoute: null,
      }),
      summaryBlock([
        { label: '棋盘', value: summary.board },
        { label: '物质', value: `${summary.substanceTotal} 种` },
        { label: '启用规则', value: `${summary.ruleEnabled} / ${summary.ruleTotal}` },
        { label: '倒计时', value: summary.countdown },
      ]),
      el('div.hash-row', {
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
      }),
      el('div.settings-list', { children: cards }),
    );
  }

  /**
   * Render one section.
   *
   * @param {object} section Section definition.
   * @returns {void}
   */
  function renderSection(section) {
    const panel = section.create(api, {
      close: () => input.navigate({ name: 'settings', section: null }),
    });
    const body = Array.isArray(panel.body) ? panel.body : [panel.body];
    element.replaceChildren(
      buildHeader({
        title: panel.title ?? section.name,
        subtitle: panel.subtitle ?? section.summary,
        backText: '返回设置',
        backRoute: { name: 'settings', section: null },
      }),
      el('div.section-body', { children: body.filter(Boolean) }),
      panel.actions?.length
        ? el('div.section-actions', { children: panel.actions })
        : null,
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
