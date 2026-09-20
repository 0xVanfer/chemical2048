/**
 * Import and export panel.
 *
 * Export renders the current configuration as its ID, optionally with an extra data block that
 * carries user generated content or the whole readable configuration. Import parses a pasted
 * ID, reports exactly what it found, and applies the chosen conflict strategy.
 */

import { summarizeConfig, validateConfigAssets } from '../../core/config/index.js';
import { CONFIG_FORMAT_VERSION, parseConfigId } from '../../core/config/codec.js';
import { assetsOf } from '../../core/config/index.js';
import { ARCHIVE_MODES, IMPORT_CONFLICTS } from '../../core/config/options.js';
import { actionButton, analysisBlock, summaryBlock, validationBlock } from './shared.js';
import { copyText, el, shortHash } from '../dom.js';
import { notify, notifyError } from '../notifications.js?v=20260920-6';
import { saveNamed } from '../storage.js';

/**
 * Build the extra data block for an export.
 *
 * @param {object} config Configuration object.
 * @param {string} archiveMode Archive mode key.
 * @returns {unknown} Payload or null.
 */
export function buildExportPayload(config, archiveMode) {
  if (archiveMode === 'all') {
    return { version: CONFIG_FORMAT_VERSION, config, savedAt: new Date().toISOString() };
  }
  if (archiveMode === 'ugc') {
    return { version: CONFIG_FORMAT_VERSION, ugc: config.ugc ?? {}, savedAt: new Date().toISOString() };
  }
  return null;
}

/**
 * Build the import and export section.
 *
 * @param {object} app Application controller.
 * @param {{ close: () => void }} context Section context.
 * @returns {{ title: string, subtitle: string, body: HTMLElement[], actions: HTMLElement[] }} Section.
 */
export function createImportExportPanel(app, context) {
  const exportArea = el('textarea.code', { attrs: { readonly: 'readonly' } });
  const exportHint = el('p.hint');
  const importArea = el('textarea.code', { attrs: { placeholder: '粘贴 CHO- 开头的配置 ID' } });
  const importReport = el('div.list');
  const strategySelect = el('select');

  let archiveMode = app.config.system?.archiveMode ?? 'ugc';
  let conflictStrategy = app.config.system?.importConflict ?? 'ask';

  for (const mode of ARCHIVE_MODES) {
    strategySelect.append(el('option', { text: mode.label, attrs: { value: mode.key } }));
  }

  const exportSelect = el('select');
  for (const mode of ARCHIVE_MODES) {
    exportSelect.append(el('option', { text: mode.label, attrs: { value: mode.key } }));
  }
  exportSelect.value = archiveMode;
  exportSelect.addEventListener('change', () => {
    archiveMode = exportSelect.value;
    refreshExport();
  });

  const importSelect = el('select');
  for (const mode of IMPORT_CONFLICTS) {
    importSelect.append(el('option', { text: mode.label, attrs: { value: mode.key } }));
  }
  importSelect.value = conflictStrategy;
  importSelect.addEventListener('change', () => {
    conflictStrategy = importSelect.value;
  });
  strategySelect.addEventListener('change', () => {
    conflictStrategy = strategySelect.value;
  });

  /**
   * Refresh the exported string for the current archive mode.
   *
   * @returns {void}
   */
  function refreshExport() {
    try {
      const result = app.exportConfigId({ archiveMode });
      exportArea.value = result.id;
      exportHint.textContent = `${result.digitsCount} 位三进制，${result.id.length} 字符`
        + `（含附加数据块：${archiveMode === 'none' ? '否' : '是'}）`;
    } catch (error) {
      notifyError('导出失败', error);
    }
  }
  refreshExport();

  /**
   * Parse the pasted ID and report what it contains.
   *
   * @returns {void}
   */
  function inspectImport() {
    importReport.replaceChildren();
    const text = importArea.value.trim();
    if (!text) {
      importReport.append(el('p.hint', { text: '把配置 ID 粘贴到上方输入框后点「检查」。' }));
      return;
    }
    const parsed = parseConfigId(text);
    if (!parsed.ok) {
      importReport.append(el('div.item', {
        children: [el('span.grow', { text: parsed.error })],
      }));
      return;
    }
    const decoded = app.decodeConfigText(text);
    if (!decoded.ok) {
      importReport.append(el('div.item', {
        children: [el('span.grow', { text: decoded.error })],
      }));
      return;
    }
    const summary = summarizeConfig(decoded.config);
    const validation = validateConfigAssets(decoded.config, assetsOf(decoded.config));
    importReport.append(summaryBlock([
      { label: '版本', value: `v${parsed.version}` },
      { label: '校验码', value: parsed.checksumOk ? '通过' : '不匹配' },
      { label: '棋盘', value: summary.board },
      { label: '物质', value: `${summary.substanceTotal} 种` },
      { label: '规则', value: `${summary.ruleTotal} 条` },
      { label: '附加数据', value: parsed.payload ? '有' : '无' },
    ]));
    importReport.append(validationBlock(validation));
    if (validation.analysis) importReport.append(analysisBlock(validation.analysis));
    if (decoded.warnings.length > 0) {
      importReport.append(el('p.hint', { text: `解析提示：${decoded.warnings.join('；')}` }));
    }
    importReport.dataset.pending = text;
  }

  const body = [
    el('div.field', {
      children: [
        el('span.label', { text: '当前配置 ID' }),
        exportArea,
        exportHint,
      ],
    }),
    el('div.row', {
      children: [
        el('div.field', { children: [el('span.label', { text: '附加数据块' }), exportSelect] }),
        el('div.field', { children: [el('span.label', { text: '导入冲突处理' }), importSelect] }),
      ],
    }),
    el('div.field', {
      children: [
        el('span.label', { text: '导入配置' }),
        importArea,
        el('div.row', {
          children: [
            actionButton('检查', () => inspectImport()),
            actionButton('应用导入', () => {
              const text = importArea.value.trim() || importReport.dataset.pending || '';
              if (!text) {
                notify('warn', '还没有可导入的内容', '请先粘贴配置 ID 并检查');
                return;
              }
              const ok = app.importConfigText(text, conflictStrategy);
              if (ok) context.close();
            }),
          ],
        }),
        importReport,
      ],
    }),
  ];

  return {
    title: '导入与导出',
    subtitle: `当前哈希 ${shortHash(app.configId, 34, 12)}`,
    body,
    actions: [
      actionButton('复制配置 ID', async () => {
        const ok = await copyText(exportArea.value);
        if (ok) notify('success', '已复制配置 ID', `${exportArea.value.length} 字符`);
        else notifyError('复制失败', '浏览器拒绝了剪贴板操作');
      }),
      actionButton('保存到本地预设', async () => {
        const name = `导入配置 ${new Date().toLocaleString('zh-CN')}`;
        saveNamed({ name, id: app.configId });
        notify('success', '已保存到本地预设', name);
      }),
      actionButton('返回设置', () => context.close()),
    ],
  };
}
