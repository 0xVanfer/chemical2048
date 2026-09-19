/**
 * Configuration validation.
 *
 * Validation runs in two stages. The first stage only looks at the stored configuration and
 * reports values that cannot work together, for example a target threshold above what the
 * element limits allow. The second stage needs the assembled library and reaction table and
 * reports playability problems such as an empty generation pool, an unreachable victory
 * target or a rule cycle.
 *
 * Errors block a configuration from being played, warnings do not.
 */

import { analyzeConfiguration } from '../analysis.js';
import { validateElementSet, MAX_ELEMENT_COUNT } from '../elements.js';
import { buildAssets } from './assets.js';

/**
 * Validate the stored configuration values.
 *
 * @param {object} config Configuration object.
 * @returns {{ errors: string[], warnings: string[] }} Validation result.
 */
export function validateConfig(config) {
  const errors = [];
  const warnings = [];
  const library = config.library ?? {};

  const elementValidation = validateElementSet(library.elements ?? []);
  errors.push(...elementValidation.errors);

  const elements = library.elements ?? [];
  for (const symbol of elements) {
    const limit = library.limits?.[symbol];
    if (!Number.isInteger(limit) || limit < 0 || limit > MAX_ELEMENT_COUNT) {
      errors.push(`元素 ${symbol} 的原子数上限必须在 0 至 ${MAX_ELEMENT_COUNT} 之间`);
    }
  }
  if ((library.maxAtoms ?? 0) < (library.minAtoms ?? 1)) {
    errors.push('物质最多原子数不能小于最少原子数');
  }

  const goal = config.goal ?? {};
  if ((goal.targetX ?? 0) < 1) errors.push('目标 x 阈值必须至少为 1');
  if ((goal.requiredCount ?? 0) < 1) errors.push('需要同时存在的目标数必须至少为 1');
  if (goal.familyMode === 'specific') {
    if (!goal.specificSubstance) errors.push('胜利目标指定为具体物质时，必须选择一种物质');
    else if (!(config.substances ?? {})[goal.specificSubstance]) {
      errors.push(`指定目标物质 ${goal.specificSubstance} 不在物质库中`);
    }
  }

  if ((config.reaction?.maxProductAtoms ?? 0) < 2) {
    errors.push('产物原子数上限必须至少为 2');
  }
  if ((config.merge?.maxChainDepth ?? 0) < 1) {
    errors.push('最大链式深度必须至少为 1');
  }

  const ratioTotal = ['C', 'H', 'O'].reduce((sum, symbol) => sum + (config.spawn?.ratio?.[symbol] ?? 0), 0);
  const poolMode = config.spawn?.poolMode ?? 'bag';
  if (poolMode !== 'custom' && ratioTotal <= 0) {
    errors.push('单原子长期比例全部为 0，生成池无法产生任何单原子');
  }
  if (poolMode === 'custom' && (config.spawn?.bagSequence ?? []).length === 0) {
    warnings.push('生成池模式为自定义袋序列，但袋序列为空，将退回按权重抽取');
  }

  const enabledLose = Object.entries(config.lose ?? {}).filter(([, value]) => value?.enabled);
  if (enabledLose.length === 0) {
    warnings.push('所有失败条件均已关闭，游戏不会失败');
  }
  if (config.countdown?.enabled === false) {
    const hasUnstable = Object.values(config.substances ?? {}).some((state) => {
      const ticks = [0, 0, 1, 3, 5, 1, 3, 5, 0][state?.status ?? 1] ?? 0;
      return ticks > 0;
    });
    if (hasUnstable) warnings.push('存在不稳定态物质，但全局倒计时已关闭');
  }

  return { errors, warnings };
}

/**
 * Validate a configuration together with its assembled assets.
 *
 * @param {object} config Configuration object.
 * @param {object} [assets] Assets from buildAssets, assembled when omitted.
 * @returns {{ errors: string[], warnings: string[], notes: string[], analysis: object|null }} Result.
 */
export function validateConfigAssets(config, assets = null) {
  const base = validateConfig(config);
  const errors = [...base.errors];
  const warnings = [...base.warnings];
  const notes = [];
  let resolved = assets;
  if (!resolved) {
    resolved = buildAssets(config);
    errors.push(...resolved.issues.map((issue) => `配置装配问题：${issue}`));
  }

  if (resolved.library.substances.length === 0) {
    errors.push('物质库为空');
    return { errors, warnings, notes, analysis: null };
  }

  const analysis = analyzeConfiguration(config, resolved.library, resolved.table);
  const pool = analysis.pool;
  if (pool.entries.length === 0) {
    errors.push('生成池为空，游戏无法生成新物质');
  }
  if (analysis.summary.enabledRules === 0) {
    errors.push('反应表中没有启用任何规则，棋盘无法推进');
  }
  if (!analysis.cycles.acyclic) {
    errors.push(`反应表存在循环：${analysis.cycles.cycles.map((cycle) => cycle.join(' → ')).join('；')}`);
  }
  if (config.goal?.winEnabled !== false && !analysis.goal.reachable) {
    warnings.push(`胜利目标不可达：${analysis.goal.message}`);
  }
  if (analysis.reachability.wasted.length > 0) {
    warnings.push(`有 ${analysis.reachability.wasted.length} 种物质既不在生成池中也不可被合成，它们只会占用哈希长度`);
  }
  notes.push(`物质 ${analysis.summary.substances} 种，规则 ${analysis.summary.rules} 条（启用 ${analysis.summary.enabledRules} 条）`);
  notes.push(`可达物质 ${analysis.summary.reachable} 种，生成池 ${analysis.summary.seedSize} 项`);
  notes.push(analysis.goal.message);
  if (analysis.goal.witness.length > 0) {
    notes.push(`目标链示例：${analysis.goal.witness.join('；')}`);
  }

  return { errors, warnings, notes, analysis };
}
