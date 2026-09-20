/**
 * Registry entries: system behaviour, display and the user generated spawn rules.
 *
 * These are the entries that do not change what the game is, only how it behaves and how it looks,
 * so they sit at the end of the registry. The one exception is the user generated spawn rule
 * section, which closes the format because it stores library indexes and therefore has to come after
 * every step that can change the library.
 */

import { boolEntry, enumEntry, fromTernary, intEntry } from '../../entries.js';
import {
  ANIMATION_SPEEDS,
  ARCHIVE_MODES,
  COLOR_MODES,
  CONSERVATION_LEVELS,
  EXPORT_FORMATS,
  IMPORT_CONFLICTS,
  SAVE_MODES,
} from '../../options.js';
import { buildSpawnRuleItems } from '../collectors.js';
import { pushInteger, sectionStep, substanceIndexDigits } from '../steps.js';

/** Ordered entries describing system behaviour, display and user generated spawn rules. */
export const SYSTEM_ENTRIES = [
  intEntry({ key: 'system.undoLimit', label: '撤销次数上限', group: '系统', path: 'system.undoLimit', min: 0, max: 8, fallback: 5 }),
  enumEntry({ key: 'system.saveMode', label: '存档方式', group: '系统', path: 'system.saveMode', values: SAVE_MODES, fallback: 'local' }),
  enumEntry({ key: 'system.importConflict', label: '导入冲突处理', group: '系统', path: 'system.importConflict', values: IMPORT_CONFLICTS, fallback: 'ask' }),
  enumEntry({ key: 'system.conservationStrength', label: '原子守恒校验强度', group: '系统', path: 'system.conservationStrength', values: CONSERVATION_LEVELS, fallback: 'strict' }),
  boolEntry({ key: 'system.reachabilityAnalysis', label: '可达性分析', group: '系统', path: 'system.reachabilityAnalysis', fallback: true }),
  boolEntry({ key: 'system.hints', label: '提示系统', group: '系统', path: 'system.hints', fallback: true }),
  boolEntry({ key: 'system.debugPanel', label: '调试面板', group: '系统', path: 'system.debugPanel', fallback: false }),
  enumEntry({ key: 'system.exportFormat', label: '导出格式', group: '系统', path: 'system.exportFormat', values: EXPORT_FORMATS, fallback: 'full' }),
  enumEntry({ key: 'system.archiveMode', label: '附加数据块', group: '系统', path: 'system.archiveMode', values: ARCHIVE_MODES, fallback: 'ugc' }),

  enumEntry({ key: 'display.animationSpeed', label: '动画速度', group: '显示', path: 'display.animationSpeed', values: ANIMATION_SPEEDS, fallback: 'normal' }),
  enumEntry({ key: 'display.colorMode', label: '配色方式', group: '显示', path: 'display.colorMode', values: COLOR_MODES, fallback: 'hybrid' }),
  boolEntry({ key: 'display.highlightTarget', label: '高亮目标态', group: '显示', path: 'display.highlightTarget', fallback: true }),
  boolEntry({ key: 'display.targetGlow', label: '目标态发光边框', group: '显示', path: 'display.targetGlow', fallback: true }),

  sectionStep({
    key: 'ugc.spawnRules',
    label: 'UGC 特殊生成规则',
    group: 'UGC',
    countDigits: 2,
    collect: (context) => (context.mode === 'encode' ? buildSpawnRuleItems(context) : []),
    encodeItem(context, item) {
      const digits = [];
      pushInteger(digits, item.index, substanceIndexDigits(context));
      pushInteger(digits, item.rate, 2);
      pushInteger(digits, item.condition, 1);
      return digits;
    },
    decodeItem(context, read) {
      const index = fromTernary(read(substanceIndexDigits(context)));
      const rate = fromTernary(read(2));
      const condition = fromTernary(read(1));
      return { index, rate, condition };
    },
    apply(context, items) {
      const rules = items
        .map((item) => ({
          formula: context.library.substances[item.index]?.key ?? '',
          rate: item.rate,
          condition: item.condition,
        }))
        .filter((item) => item.formula);
      if (context.mode === 'decode') {
        context.config.ugc.spawnRules = rules;
      }
      context.spawnRules = rules;
    },
    summary: (context) => `${(context.config.ugc?.spawnRules ?? []).length} 项`,
  }),
];
