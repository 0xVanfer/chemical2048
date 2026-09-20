/**
 * Preset section.
 *
 * Presents the built in configurations, the configurations saved in this browser, and the
 * actions to store or remove one. A preset is nothing but a name and a configuration hash, so
 * choosing one simply loads that hash.
 *
 * The section only describes its content; the settings page owns the chrome and the navigation,
 * which is why nothing here opens a window of its own.
 */

import { listPresets } from '../../core/config/presets.js';
import { summarizeConfig } from '../../core/config/index.js';
import { actionButton, summaryBlock } from './shared.js';
import { confirmDialog, promptDialog } from '../dialog.js';
import { copyText, el, shortHash } from '../dom.js';
import { notify, notifyError } from '../notifications.js?v=20260920-2';
import { listSaved, removeSaved, saveNamed } from '../storage.js';

/**
 * Build the preset section.
 *
 * @param {object} app Application controller.
 * @param {{ close: () => void }} context Section context.
 * @returns {{ title: string, subtitle: string, body: HTMLElement[], actions: HTMLElement[] }} Section.
 */
export function createPresetPanel(app, context) {
  const body = [];
  const summary = summarizeConfig(app.config);

  body.push(summaryBlock([
    { label: '当前棋盘', value: summary.board },
    { label: '元素', value: summary.elements },
    { label: '物质', value: `${summary.substanceTotal} 种` },
    { label: '启用规则', value: `${summary.ruleEnabled} / ${summary.ruleTotal}` },
    { label: '目标', value: summary.target },
  ]));

  body.push(el('p.hint', {
    text: '内置默认配置只提供名称与哈希，物质库和反应表都由参数枚举生成。选择任意预设会立即替换当前配置并重开一局。',
  }));

  const presetGrid = el('div.preset-grid');
  for (const preset of listPresets()) {
    presetGrid.append(el('button.preset-card', {
      attrs: { type: 'button' },
      children: [
        el('span.name', { text: preset.name }),
        el('span.summary', { text: preset.summary }),
        el('span.hash', { text: shortHash(preset.id, 26, 8), attrs: { title: preset.id } }),
      ],
      on: {
        click: () => {
          app.loadPreset(preset.key);
          context.close();
        },
      },
    }));
  }
  body.push(el('div.field', { children: [el('span.label', { text: '内置预设' }), presetGrid] }));

  const savedList = el('div.list');
  /** Re-render the list of configurations saved in this browser. */
  const renderSaved = () => {
    const saved = listSaved();
    savedList.replaceChildren();
    if (saved.length === 0) {
      savedList.append(el('p.hint', { text: '还没有保存过配置。导出面板或下方按钮可以把当前配置存到本浏览器。' }));
      return;
    }
    for (const entry of saved) {
      savedList.append(el('div.item', {
        children: [
          el('span.grow', {
            text: `${entry.name} · ${shortHash(entry.id, 20, 6)}`,
            attrs: { title: entry.id },
          }),
          actionButton('载入', () => {
            app.importConfigText(entry.id);
            context.close();
          }),
          actionButton('复制', async () => {
            const ok = await copyText(entry.id);
            if (ok) notify('success', '已复制配置 ID');
            else notifyError('复制失败', '浏览器拒绝了剪贴板操作');
          }),
          actionButton('删除', async () => {
            const ok = await confirmDialog({
              title: '删除本地配置',
              message: `确定删除「${entry.name}」吗？此操作不可恢复。`,
              confirmText: '删除',
              danger: true,
            });
            if (!ok) return;
            removeSaved(entry.id);
            renderSaved();
            notify('info', '已删除本地配置', entry.name);
          }),
        ],
      }));
    }
  };
  body.push(el('div.field', { children: [el('span.label', { text: '本浏览器保存的配置' }), savedList] }));
  renderSaved();

  return {
    title: '默认配置与预设',
    subtitle: `当前配置 ID ${shortHash(app.configId, 30, 10)}`,
    body,
    actions: [
      actionButton('保存当前配置到本地', async () => {
        const name = await promptDialog({
          title: '保存当前配置',
          label: '配置名称',
          value: '我的配置',
          hint: '保存的是当前配置 ID，之后可以随时载入。',
        });
        if (name === null) return;
        saveNamed({ name, id: app.configId });
        renderSaved();
        notify('success', '已保存到本地', name);
      }),
      actionButton('返回设置', () => context.close()),
    ],
  };
}
