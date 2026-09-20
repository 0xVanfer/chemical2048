/**
 * Encode-side item collectors for the user generated sections.
 *
 * A section step stores element counts or library indexes, never text: the hash must not depend on
 * how a formula was spelled or on the order the library happens to have. These collectors therefore
 * translate the readable configuration (formula strings) into the addressable form (indexes and
 * count vectors) on the way in, and drop anything the current library cannot address — a dropped
 * item is reported as a warning rather than silently changing the encoded meaning.
 */

import { DEFAULT_ELEMENTS } from '../../elements.js';
import { formatFormula, tryParseFormula } from '../../formula.js';

/**
 * Collect the custom generation pool entries in a form that can be encoded.
 *
 * @param {object} context Codec context.
 * @returns {Array<{index: number, weight: number}>} Pool items.
 */
export function buildPoolItems(context) {
  const items = context.config.spawn?.customPool ?? [];
  const output = [];
  for (const item of items) {
    const index = context.library.index.get(item.formula);
    if (index === undefined) {
      context.warnings.push(`自定义生成池中的 ${item.formula} 不在物质库中，已忽略`);
      continue;
    }
    output.push({ index, weight: Math.min(Math.max(item.weight ?? 1, 0), 8) });
  }
  return output;
}

/**
 * Collect user generated substance declarations in a form that can be encoded.
 *
 * A declaration is stored as a canonical formula; the encoder resolves it back to element
 * counts because the hash stores counts, which keeps the format independent of the formula
 * text and of the library order.
 *
 * @param {object} context Codec context.
 * @returns {Array<{counts: number[]}>} Substance declarations.
 */
export function buildUgcSubstanceItems(context) {
  const elements = context.elements ?? DEFAULT_ELEMENTS;
  const output = [];
  const seen = new Set();
  for (const draft of context.config.ugc?.substances ?? []) {
    const parsed = tryParseFormula(draft.formula ?? '', elements);
    if (!parsed.ok) {
      context.warnings.push(`UGC 物质 ${String(draft.formula)} 不是合法的元素计数式，已忽略`);
      continue;
    }
    const formula = formatFormula(parsed.counts, elements);
    if (seen.has(formula)) continue;
    seen.add(formula);
    output.push({ counts: parsed.counts });
  }
  return output;
}

/**
 * Collect the custom bag sequence in a form that can be encoded.
 *
 * @param {object} context Codec context.
 * @returns {Array<{index: number}>} Bag items.
 */
export function buildBagItems(context) {
  const items = context.config.spawn?.bagSequence ?? [];
  const output = [];
  for (const formula of items) {
    const index = context.library.index.get(formula);
    if (index === undefined) {
      context.warnings.push(`自定义袋序列中的 ${formula} 不在物质库中，已忽略`);
      continue;
    }
    output.push({ index });
  }
  return output;
}

/**
 * Collect user generated reaction drafts in a form that can be encoded.
 *
 * @param {object} context Codec context.
 * @returns {Array<{aCounts: number[], bCounts: number[]}>} Reaction drafts.
 */
export function buildUgcReactionItems(context) {
  const elements = context.elements ?? DEFAULT_ELEMENTS;
  const output = [];
  for (const draft of context.config.ugc?.reactions ?? []) {
    const a = context.library.index.get(draft.a);
    const b = context.library.index.get(draft.b);
    if (a === undefined || b === undefined) {
      context.warnings.push(`UGC 反应 ${String(draft.a)} + ${String(draft.b)} 的反应物不在物质库中，已忽略`);
      continue;
    }
    output.push({
      aCounts: context.library.substances[a].counts.slice(0, elements.length),
      bCounts: context.library.substances[b].counts.slice(0, elements.length),
    });
  }
  return output;
}

/**
 * Collect user generated spawn rules in a form that can be encoded.
 *
 * @param {object} context Codec context.
 * @returns {Array<{index: number, rate: number, condition: number}>} Spawn rule items.
 */
export function buildSpawnRuleItems(context) {
  const output = [];
  for (const rule of context.config.ugc?.spawnRules ?? []) {
    const index = context.library.index.get(rule.formula);
    if (index === undefined) {
      context.warnings.push(`UGC 生成规则的 ${rule.formula} 不在物质库中，已忽略`);
      continue;
    }
    const rate = Math.min(Math.max(rule.rate ?? 0, 0), 3);
    const condition = Math.min(Math.max(rule.condition ?? 0, 0), 2);
    output.push({ index, rate, condition });
  }
  return output;
}
