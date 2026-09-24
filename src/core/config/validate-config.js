/**
 * Configuration validation.
 *
 * Validation runs in two stages. The first stage only looks at the stored configuration and reports
 * values that cannot work together, for example an atom limit outside the allowed range. The second
 * stage needs the assembled library and reports playability problems such as an empty generation
 * pool or a substance that can never appear.
 *
 * Errors block a configuration from being played, warnings do not.
 */

import { analyzeConfiguration } from '../analysis.js?v=a1a1395c09';
import { validateElementSet, MAX_ELEMENT_COUNT } from '../elements.js?v=76d480c146';
import { buildAssets } from './assets.js?v=dee1306e61';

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

  const ratioTotal = ['C', 'H', 'O'].reduce((sum, symbol) => sum + (config.spawn?.ratio?.[symbol] ?? 0), 0);
  const poolMode = config.spawn?.poolMode ?? 'bag';
  if (poolMode !== 'custom' && ratioTotal <= 0) {
    errors.push('单原子长期比例全部为 0，生成池无法产生任何单原子');
  }
  if (poolMode === 'custom' && (config.spawn?.bagSequence ?? []).length === 0) {
    warnings.push('生成池模式为自定义袋序列，但袋序列为空，将退回按权重抽取');
  }

  // An unstable status always carries a countdown and there is no switch that turns it off, so the
  // "countdown was disabled" warning is no longer needed here. A family ladder reaching past the
  // element limit is not a warning either: ladder members are exempt from that limit by design.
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

  const analysis = analyzeConfiguration(config, resolved.library);
  const pool = analysis.pool;
  if (pool.entries.length === 0) {
    errors.push('生成池为空，游戏无法生成新物质');
  }
  // A configuration that can produce nothing at all is not playable, and neither of the two
  // questions answers that on its own:
  //
  // - "no pair of the library combines" rejects a configuration whose only opening move is a longer
  //   run, because two to four adjacent cells are summed and judged in one step: H + H + O is water
  //   while no pair of those three adds up to anything;
  // - "the pool cannot form a run" rejects a configuration whose raw material is deliberately inert,
  //   which is still a round that plays: the board slides, the countdown runs, and a stalled board is
  //   a state the game supports.
  if (analysis.summary.pairs === 0 && !analysis.summary.advanceable) {
    errors.push('物质库里没有任何一组方块可以合成，棋盘无法推进');
  }
  if (!analysis.family.reachable) {
    warnings.push(`目标态不可达：${analysis.family.message}`);
  }
  if (analysis.reachability.wasted.length > 0) {
    warnings.push(`有 ${analysis.reachability.wasted.length} 种物质既不在生成池中也不可被合成，它们只会占用哈希长度`);
  }
  notes.push(`物质 ${analysis.summary.substances} 种，可合成组合 ${analysis.summary.pairs} 组`);
  notes.push(`可达物质 ${analysis.summary.reachable} 种，生成池 ${analysis.summary.seedSize} 项`);
  notes.push(analysis.family.message);
  if (analysis.family.witness.length > 0) {
    notes.push(`目标态合成链示例：${analysis.family.witness.join('；')}`);
  }

  return { errors, warnings, notes, analysis };
}
