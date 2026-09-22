/**
 * Settings sections.
 *
 * Every configuration surface of the game is a section here, addressed by its own route
 * (`#/settings/<key>`). The registry is the single place that knows which panels exist, which is
 * what lets the settings page stay a plain list and keeps the game page free of editing entries.
 */

import { createDebugPanel } from '../panels/debug-panel.js';
import { createImportExportPanel } from '../panels/import-export.js';
import { createLessonPanel } from '../panels/lesson-panel.js?v=20260922-2';
import { createPresetPanel } from '../panels/presets.js';
import { createSubstanceEditor } from '../panels/substance-editor.js?v=20260921-1';
import { createUgcEditor } from '../panels/ugc-editor.js';

/** All settings sections, in the order they are listed. */
export const SETTINGS_SECTIONS = Object.freeze([
  {
    key: 'lessons',
    name: '小课堂',
    summary: '每个物质的化学身份、结构要点、真实路径与化学事实；对局中双击方块也能看到。',
    create: createLessonPanel,
  },
  {
    key: 'presets',
    name: '默认配置与预设',
    summary: '载入内置预设，或把当前配置存到本浏览器随时取回。',
    create: createPresetPanel,
  },
  {
    key: 'io',
    name: '导入与导出',
    summary: '导出当前配置 ID，或粘贴他人的配置 ID 导入。',
    create: createImportExportPanel,
  },
  {
    key: 'substances',
    name: '物质库',
    summary: '逐个设置物质的状态、生成与产物权限。',
    create: createSubstanceEditor,
  },
  {
    key: 'ugc',
    name: 'UGC 内容',
    summary: '自定义新物质与特殊生成规则。',
    create: createUgcEditor,
  },
  {
    key: 'debug',
    name: '调试面板',
    summary: '查看注册表、位宽、可达性分析与运行状态。',
    create: createDebugPanel,
  },
]);

/**
 * Find a section by its route key.
 *
 * @param {string|null} key Section key.
 * @returns {object|null} Section definition.
 */
export function sectionByKey(key) {
  if (!key) return null;
  return SETTINGS_SECTIONS.find((section) => section.key === key) ?? null;
}
