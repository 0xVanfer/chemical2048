/**
 * Enumerated configuration values.
 *
 * Every enum stored in the configuration hash is a table defined here. The hash stores the
 * index of a value, so the order of these tables is part of the hash format: appending a
 * value keeps old hashes readable, while reordering or removing one invalidates them.
 */

/** When a new substance appears after a valid move. */
export const SPAWN_TIMINGS = Object.freeze([
  { key: 'afterMove', label: '滑动与反应结束后生成' },
  { key: 'afterCountdown', label: '倒计时结算后生成' },
  { key: 'manual', label: '不自动生成（调试面板手动生成）' },
]);

/** How the generation pool picks the next substance. */
export const SPAWN_POOL_MODES = Object.freeze([
  { key: 'bag', label: '严格袋抽' },
  { key: 'weighted', label: '加权随机' },
  { key: 'uniform', label: '纯随机等概率' },
  { key: 'custom', label: '自定义袋序列' },
]);

/** Frequency levels used by the optional small intermediate spawn rules. */
export const RATE_LEVELS = Object.freeze([
  { key: 'none', label: '不生成' },
  { key: 'rare', label: '稀有' },
  { key: 'common', label: '常见' },
  { key: 'custom', label: '自定义概率' },
]);

/** Continuous-adjacency merge modes. */
export const MERGE_MODES = Object.freeze([
  { key: 'single', label: '仅二合一一次' },
  { key: 'chain', label: '链式连续触发' },
  { key: 'any', label: '任意相邻同时触发' },
]);

/** Direction in which a line is scanned for reactant pairs. */
export const SCAN_ORDERS = Object.freeze([
  { key: 'head', label: '从滑动方向一侧开始' },
  { key: 'tail', label: '从另一端开始' },
]);

/** What happens to a tile whose countdown reached zero. */
export const EXPIRED_ACTIONS = Object.freeze([
  { key: 'lose', label: '判定失败' },
  { key: 'remove', label: '移除该块' },
  { key: 'freeze', label: '冻结为稳定态' },
]);

/** When a stable-conditional substance actually starts its countdown. */
export const UNSTABLE_MARKINGS = Object.freeze([
  { key: 'none', label: '不标记为不稳定' },
  { key: 'inherit', label: '反应物不稳定时继承' },
  { key: 'always', label: '生成即标记为不稳定' },
]);

/** How the victory target is expressed. */
export const GOAL_FAMILY_MODES = Object.freeze([
  { key: 'familyX', label: '达到 (CH2O)x 的 x 阈值' },
  { key: 'specific', label: '合成指定物质' },
  { key: 'count', label: '棋盘上同时存在多个目标态' },
]);

/** Persistence behaviour of the running game. */
export const SAVE_MODES = Object.freeze([
  { key: 'local', label: '本地自动存档' },
  { key: 'manual', label: '手动存档' },
  { key: 'none', label: '不存档' },
]);

/** Conflict handling when an imported configuration meets an existing local preset. */
export const IMPORT_CONFLICTS = Object.freeze([
  { key: 'overwrite', label: '覆盖' },
  { key: 'merge', label: '合并' },
  { key: 'ask', label: '询问' },
  { key: 'reject', label: '拒绝' },
]);

/** Strength of the atom conservation check applied to imported and UGC rules. */
export const CONSERVATION_LEVELS = Object.freeze([
  { key: 'strict', label: '严格拒绝不守恒规则' },
  { key: 'warn', label: '警告但允许导入' },
  { key: 'ignore', label: '不校验' },
]);

/** Shape of the exported configuration ID. */
export const EXPORT_FORMATS = Object.freeze([
  { key: 'full', label: '完整配置 ID（含校验码）' },
  { key: 'hashOnly', label: '仅哈希段' },
]);

/** Extra data block carried by the exported configuration ID. */
export const ARCHIVE_MODES = Object.freeze([
  { key: 'none', label: '不携带附加数据块' },
  { key: 'ugc', label: '携带 UGC 数据块' },
  { key: 'all', label: '携带完整附加数据块' },
]);

/** Countdown rendering style. */
export const COUNTDOWN_DISPLAYS = Object.freeze([
  { key: 'none', label: '不显示' },
  { key: 'number', label: '显示数字' },
  { key: 'numberColor', label: '显示数字与颜色渐变' },
]);

/** Tile animation speed. */
export const ANIMATION_SPEEDS = Object.freeze([
  { key: 'off', label: '无动画' },
  { key: 'slow', label: '慢' },
  { key: 'normal', label: '标准' },
  { key: 'fast', label: '快' },
]);

/** Tile colouring strategy. */
export const COLOR_MODES = Object.freeze([
  { key: 'state', label: '按状态着色' },
  { key: 'substance', label: '按物质着色' },
  { key: 'hybrid', label: '状态与物质混合' },
]);

/** Board cell scale, used to adapt to different wide screen ratios. */
export const CELL_SCALES = Object.freeze([
  { key: 'small', label: '小' },
  { key: 'medium', label: '中' },
  { key: 'large', label: '大' },
]);

/**
 * Losing conditions. The list order defines both the hash layout and the default
 * evaluation order; the per-condition rank stored in the configuration decides which
 * condition wins when several trigger on the same move.
 */
export const LOSE_CONDITIONS = Object.freeze([
  { key: 'countdownExpired', label: '不稳定态倒计时归零' },
  { key: 'boardFull', label: '棋盘满且无合法反应' },
  { key: 'noLegalMove', label: '无合法滑动' },
  { key: 'forfeit', label: '玩家认输' },
  { key: 'targetUnreachable', label: '目标不可达提示后仍继续' },
]);

/** Kinds of victory condition that UGC can declare. */
export const UGC_GOAL_KINDS = Object.freeze([
  { key: 'produceSubstance', label: '合成指定物质' },
  { key: 'reachX', label: '达到指定 x' },
  { key: 'holdCount', label: '同时保持若干目标态' },
]);

/** Optional generation rules that UGC can declare. */
export const UGC_SPAWN_CONDITIONS = Object.freeze([
  { key: 'always', label: '始终生效' },
  { key: 'whenBoardSparse', label: '棋盘块数较少时' },
  { key: 'whenStalled', label: '无合法反应时' },
]);

/** Notes selectable for a substance record, kept as a short code inside the hash. */
export const SUBSTANCE_NOTES = Object.freeze([
  { key: '', label: '无备注' },
  { key: 'target', label: '目标态候选' },
  { key: 'interference', label: '干扰项' },
  { key: 'intermediate', label: '中间体' },
  { key: 'volatile', label: '易分解' },
  { key: 'rare', label: '稀有' },
  { key: 'blocked', label: '已封锁' },
  { key: 'experimental', label: '实验内容' },
  { key: 'custom', label: '自定义' },
]);

/**
 * Substance library ordering modes, shared by the library generator and the registry.
 * The table index is the value stored in the configuration hash.
 */
export const LIBRARY_ORDER_MODE_TABLE = Object.freeze([
  { key: 'complexity', label: '按复杂度' },
  { key: 'target-first', label: '目标态优先' },
]);

/**
 * Reaction table generation modes, shared by the rule generator and the registry.
 * The table index is the value stored in the configuration hash.
 */
export const REACTION_MODE_TABLE = Object.freeze([
  { key: 'all', label: '全部守恒二合一' },
  { key: 'targetPriority', label: '目标态产物优先' },
  { key: 'blockedInterference', label: '阻断新增偏离' },
  { key: 'custom', label: '仅 UGC 自定义' },
]);

/**
 * Look up an enum table entry by key.
 *
 * @param {ReadonlyArray<{key: string, label: string}>} table Enum table.
 * @param {string} key Requested key.
 * @returns {{key: string, label: string}|null} Entry, or null when absent.
 */
export function findEnumEntry(table, key) {
  return table.find((entry) => entry.key === key) ?? null;
}

/**
 * Resolve the index of an enum key inside its table.
 *
 * @param {ReadonlyArray<{key: string}>} table Enum table.
 * @param {string} key Requested key.
 * @param {number} [fallback] Index returned when the key is absent.
 * @returns {number} Table index.
 */
export function enumIndex(table, key, fallback = 0) {
  const found = table.findIndex((entry) => entry.key === key);
  return found >= 0 ? found : fallback;
}

/**
 * Resolve the key stored at a table index.
 *
 * @param {ReadonlyArray<{key: string}>} table Enum table.
 * @param {number} index Table index.
 * @returns {string} Key, or the first key when the index is out of range.
 */
export function enumKey(table, index) {
  const entry = table[index];
  return entry ? entry.key : table[0].key;
}

/**
 * Render a stored enum index as its label.
 *
 * @param {ReadonlyArray<{label: string}>} table Enum table.
 * @param {number} index Table index.
 * @returns {string} Label text.
 */
export function enumLabel(table, index) {
  const entry = table[index];
  return entry ? entry.label : `未知(${String(index)})`;
}
