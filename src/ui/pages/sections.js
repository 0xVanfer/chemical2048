/**
 * Settings sections.
 *
 * Every configuration surface of the game is a section here, addressed by its own route
 * (`#/settings/<key>`). The registry is the single place that knows which panels exist, which is
 * what lets the settings page stay a plain list and keeps the game page free of editing entries.
 *
 * A section also carries the group it belongs to. The groups are the player's own question — am I
 * reading, am I shaping this game, or am I moving data about — rather than the modules the panels
 * happen to live in, and they are declared next to the sections so a new section cannot be added
 * without saying where a player will find it.
 */

import { createDebugPanel } from '../panels/debug-panel.js?v=01e097c446';
import { createImportExportPanel } from '../panels/import-export.js?v=36c3d688a0';
import { createLessonPanel } from '../panels/lesson-panel.js?v=18a91e5f17';
import { createPresetPanel } from '../panels/presets.js?v=a3baeb341b';
import { createSubstanceEditor } from '../panels/substance-editor.js?v=cad6bf28cb';
import { createUgcEditor } from '../panels/ugc-editor.js?v=02a471913c';

/** All settings sections, in the order they are listed. */
export const SETTINGS_SECTIONS = Object.freeze([
  {
    key: 'lessons',
    name: '小课堂',
    summary: '每个物质的化学身份、结构要点、真实路径与化学事实；对局中双击方块也能看到。',
    group: 'play',
    create: createLessonPanel,
  },
  {
    key: 'presets',
    name: '默认配置与预设',
    summary: '载入内置预设，或把当前配置存到本浏览器随时取回。',
    group: 'mine',
    create: createPresetPanel,
  },
  {
    key: 'substances',
    name: '物质库',
    summary: '逐个设置物质的状态、生成与产物权限。',
    group: 'mine',
    create: createSubstanceEditor,
  },
  {
    key: 'ugc',
    name: 'UGC 内容',
    summary: '自定义新物质与特殊生成规则。',
    group: 'mine',
    create: createUgcEditor,
  },
  {
    key: 'io',
    name: '导入与导出',
    summary: '导出当前配置 ID，或粘贴他人的配置 ID 导入。',
    group: 'data',
    create: createImportExportPanel,
  },
  {
    key: 'debug',
    name: '调试面板',
    summary: '开发调试用：注册表、位宽、可达性分析与运行状态。',
    group: 'data',
    create: createDebugPanel,
  },
]);

/**
 * Display groups of the settings index.
 *
 * Each group is a heading, a line saying what the group is for, and the sections that belong to it.
 */
const SETTINGS_GROUPS_DECLARED = Object.freeze([
  { key: 'play', name: '玩与学', note: '棋盘之外读一读：这些物质在化学里到底是什么。' },
  { key: 'mine', name: '我的游戏', note: '决定这一局玩什么：预设、物质库，以及你自己加进去的内容。' },
  { key: 'data', name: '数据与维护', note: '把配置带走、核对它，或在出问题时排查。' },
]);

/**
 * The index as it is drawn, built from the registry so the grouping cannot drift from the sections.
 */
export const SETTINGS_GROUPS = Object.freeze(SETTINGS_GROUPS_DECLARED.map((group) => Object.freeze({
  ...group,
  sections: Object.freeze(SETTINGS_SECTIONS.filter((section) => section.group === group.key)),
})));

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
