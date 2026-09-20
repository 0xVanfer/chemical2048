/**
 * Reaction table generation and validation.
 *
 * Every reaction is a two-into-one combination: reactant A plus reactant B yields exactly
 * one product, and the atom counts must be identical on both sides. Because the product
 * is the element wise sum of its reactants, a reaction can never reduce a substance and
 * can never run backwards, which is what the game rules require. Reactions that would
 * need two products, or that would lose atoms, are rejected by the validator.
 *
 * The default table is derived from the library with a generation mode, so no reaction
 * list is hard coded. Player generated reactions are appended after the derived ones and
 * share the same validation.
 *
 * The target family ladder is never capped: (CH2O)x + (CH2O)y -> (CH2O)(x+y) is always generated,
 * whatever the product cap says and however large the members are. From `familyOnlyAtoms` atoms
 * upwards a ladder member must additionally be built from two ladder members, and a non family
 * product must be a known stable structure built from two anchors. Below the limit nothing is
 * restricted, because that is where the small intermediates live: C + H2O -> CH2O has to stay
 * possible.
 */

import { addCounts, totalAtoms } from './formula.js';
import { isKnownStructure } from './known-structures.js';
import { STATUS } from './status.js';
import { isOffRatio, substanceKey, sumFormula } from './substance.js';
import { REACTION_MODE_TABLE } from './config/options.js';

/** Reaction generation modes. The table index is what the configuration hash stores. */
export const REACTION_MODES = REACTION_MODE_TABLE;

/** Default reaction generation parameters. */
export const DEFAULT_REACTION_CONFIG = Object.freeze({
  mode: 0,
  maxProductAtoms: 6,
  familyOnlyAtoms: 12,
  allowSelfReaction: true,
  chainOnlyDefault: false,
  experimentalDefault: false,
  maxRules: 20000,
});

/**
 * Check whether a substance may act as the building block of a large product.
 *
 * An anchor is a structure the model knows by construction: an element on its own, a known
 * stable structure, or a member of the target family. Everything else is combinatorial
 * spill-over and may not be assembled into a large molecule.
 *
 * @param {object} substance Substance record.
 * @returns {boolean} True when the substance is an anchor.
 */
export function isAnchorStructure(substance) {
  if (substance.atoms <= 1) return true;
  if (substance.familyX > 0) return true;
  return isKnownStructure(substance.key);
}

/**
 * Generate the derived reaction table for a library.
 *
 * Both reactants must be allowed as reactants, the summed product must exist in the
 * library and must be allowed as a product. The reaction mode can additionally suppress
 * reactions that would create new off ratio substances from two target family reactants
 * is impossible by conservation, so the blocking mode instead suppresses reactions whose
 * product is off ratio while both reactants are off ratio as well, which keeps the board
 * from drifting further away from the target stoichiometry.
 *
 * @param {object} library Library object.
 * @param {object} [config] Reaction parameters.
 * @returns {{ rules: object[], lookup: Map<string, number[]>, stats: object }} Reaction table.
 */
export function generateRules(library, config = {}) {
  const options = { ...DEFAULT_REACTION_CONFIG, ...config };
  const modeIndex = typeof options.mode === 'string'
    ? REACTION_MODES.findIndex((entry) => entry.key === options.mode)
    : options.mode;
  const modeKey = REACTION_MODES[modeIndex]?.key ?? 'all';
  const substances = library.substances;
  const rules = [];
  const maxProductAtoms = options.maxProductAtoms > 0 ? options.maxProductAtoms : 26;
  const familyOnlyAtoms = options.familyOnlyAtoms > 0 ? options.familyOnlyAtoms : 12;
  let skipped = 0;
  let blockedLarge = 0;
  let truncated = false;

  if (modeKey !== 'custom') {
    for (let left = 0; left < substances.length; left += 1) {
      const a = substances[left];
      if (!isReactantUsable(a)) continue;
      for (let right = left; right < substances.length; right += 1) {
        if (right === left && !options.allowSelfReaction) continue;
        const b = substances[right];
        if (!isReactantUsable(b)) continue;
        const sumCounts = addCounts(a.counts, b.counts);
        const productTotal = totalAtoms(sumCounts);
        const productKey = substanceKey(sumCounts, library.elements);
        const productIndex = library.index.get(productKey);
        if (productIndex === undefined) {
          skipped += 1;
          continue;
        }
        const product = substances[productIndex];
        if (product.status === STATUS.DISABLED || product.canBeProduct === false) {
          skipped += 1;
          continue;
        }
        // 目标态阶梯是游戏的主线：(CH2O)x + (CH2O)y → (CH2O)(x+y)。阶梯产物不受产物原子数上限约束，
        // 否则两个同级的家族方块永远合并不出更高一级；作为交换，达到阈值后它只能由两个家族成员相加得到。
        // 阈值以下仍然保留任意一条守恒合成路径，CH2O 才可能由 C + H2O 得到。
        if (product.familyX > 0) {
          if (productTotal >= familyOnlyAtoms && !(a.familyX > 0 && b.familyX > 0)) {
            blockedLarge += 1;
            continue;
          }
        } else {
          if (productTotal > maxProductAtoms) {
            skipped += 1;
            continue;
          }
          // 阈值以上的非家族产物只有已知结构一种来路，且必须由两个锚点结构拼成。
          if (productTotal >= familyOnlyAtoms
            && !(isKnownStructure(product.key) && isAnchorStructure(a) && isAnchorStructure(b))) {
            blockedLarge += 1;
            continue;
          }
        }
        if (modeKey === 'blockedInterference') {
          const productOffRatio = isOffRatio(sumCounts, library.elements);
          if (productOffRatio && isOffRatio(a.counts, library.elements) && isOffRatio(b.counts, library.elements)) {
            skipped += 1;
            continue;
          }
        }
        if (rules.length >= options.maxRules) {
          truncated = true;
          break;
        }
        rules.push({
          index: rules.length,
          a: left,
          b: right,
          product: productIndex,
          priority: modeKey === 'targetPriority' && product.familyX > 0 ? 2 : 0,
          enabled: true,
          chainOnly: Boolean(options.chainOnlyDefault),
          experimental: Boolean(options.experimentalDefault),
          source: 'generated',
        });
      }
      if (truncated) break;
    }
  }

  return finalizeRules(library, rules, {
    skipped,
    blockedLarge,
    truncated,
    mode: modeKey,
    familyOnlyAtoms,
    maxProductAtoms,
  });
}

/**
 * Check whether a substance may take part in a reaction as a reactant.
 *
 * @param {object} substance Substance record.
 * @returns {boolean} True when the substance may react.
 */
function isReactantUsable(substance) {
  if (substance.status === STATUS.DISABLED) return false;
  if (substance.canReact === false) return false;
  return true;
}

/**
 * Rebuild indexes of a reaction table after rules changed.
 *
 * @param {object} library Library object.
 * @param {object[]} rules Reaction rules in canonical order.
 * @param {object} [stats] Generation statistics to keep.
 * @returns {{ rules: object[], lookup: Map<string, number[]>, stats: object }} Reaction table.
 */
export function finalizeRules(library, rules, stats = {}) {
  rules.forEach((rule, position) => {
    rule.index = position;
  });
  const lookup = new Map();
  for (const rule of rules) {
    const key = pairKey(rule.a, rule.b);
    const bucket = lookup.get(key);
    if (bucket) bucket.push(rule.index);
    else lookup.set(key, [rule.index]);
  }
  const enabledRules = rules.filter((rule) => rule.enabled && !rule.experimental);
  return {
    rules,
    lookup,
    stats: {
      derived: stats.derived ?? 0,
      skipped: stats.skipped ?? 0,
      blockedLarge: stats.blockedLarge ?? 0,
      truncated: Boolean(stats.truncated),
      mode: stats.mode ?? 'all',
      total: rules.length,
      enabled: enabledRules.length,
      maxProductAtoms: stats.maxProductAtoms ?? null,
      familyOnlyAtoms: stats.familyOnlyAtoms ?? null,
    },
  };
}

/**
 * Stable lookup key of an unordered reactant pair.
 *
 * @param {number} a First substance index.
 * @param {number} b Second substance index.
 * @returns {string} Lookup key.
 */
export function pairKey(a, b) {
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Fetch every rule that can consume a given unordered pair of substances.
 *
 * @param {object} table Reaction table from generateRules or finalizeRules.
 * @param {number} a First substance index.
 * @param {number} b Second substance index.
 * @returns {object[]} Candidate rules in canonical order.
 */
export function rulesForPair(table, a, b) {
  const indexes = table.lookup.get(pairKey(a, b));
  if (!indexes) return [];
  return indexes.map((index) => table.rules[index]);
}

/**
 * Pick the winning rule for a pair according to the documented ranking.
 *
 * Ranking is: higher priority first, then non experimental rules, then the lower rule
 * index. Disabled rules never win.
 *
 * @param {object} table Reaction table.
 * @param {number} a First substance index.
 * @param {number} b Second substance index.
 * @param {(rule: object) => boolean} [accept] Optional additional filter.
 * @returns {object|null} Chosen rule, or null when nothing matches.
 */
export function selectRule(table, a, b, accept = null) {
  const candidates = rulesForPair(table, a, b).filter((rule) => {
    if (!rule.enabled || rule.experimental) return false;
    return accept ? accept(rule) : true;
  });
  if (candidates.length === 0) return null;
  candidates.sort((left, right) => {
    if (left.priority !== right.priority) return right.priority - left.priority;
    return left.index - right.index;
  });
  return candidates[0];
}

/**
 * Check the atom conservation of a reaction draft.
 *
 * @param {number[]} aCounts Reactant A counts.
 * @param {number[]} bCounts Reactant B counts.
 * @param {number[]} productCounts Product counts.
 * @param {string[]} elements Active element set.
 * @returns {{ ok: boolean, errors: string[], expected: string, actual: string }} Result.
 */
export function checkConservation(aCounts, bCounts, productCounts, elements) {
  const expected = addCounts(aCounts, bCounts);
  const errors = [];
  const size = Math.max(expected.length, productCounts.length);
  for (let index = 0; index < size; index += 1) {
    const left = expected[index] ?? 0;
    const right = productCounts[index] ?? 0;
    if (left !== right) {
      errors.push(
        `原子守恒校验失败：${elements[index] ?? `元素 ${index}`} 左侧 ${left} 个，右侧 ${right} 个`,
      );
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    expected: substanceKey(expected, elements),
    actual: substanceKey(productCounts, elements),
  };
}

/**
 * Validate a reaction draft typed by a player.
 *
 * @param {object} draft Reaction draft.
 * @param {number[]} draft.aCounts Reactant A counts.
 * @param {number[]} draft.bCounts Reactant B counts.
 * @param {number[]} draft.productCounts Product counts.
 * @param {object} library Library object.
 * @param {object} [options] Validation options.
 * @param {boolean} [options.requireLibraryMembers] Require all three substances to exist.
 * @returns {{ ok: boolean, errors: string[], product: string, productIndex: number }} Result.
 */
export function validateReaction(draft, library, options = {}) {
  const elements = library.elements;
  const errors = [];
  const requireMembers = options.requireLibraryMembers !== false;
  const conservation = checkConservation(draft.aCounts, draft.bCounts, draft.productCounts, elements);
  errors.push(...conservation.errors);

  const aTotal = totalAtoms(draft.aCounts);
  const bTotal = totalAtoms(draft.bCounts);
  const productTotal = totalAtoms(draft.productCounts);
  if (productTotal <= aTotal || productTotal <= bTotal) {
    errors.push('禁止还原与逆向反应：产物原子数必须大于任一反应物');
  }

  const memberKeys = [
    substanceKey(draft.aCounts, elements),
    substanceKey(draft.bCounts, elements),
    substanceKey(draft.productCounts, elements),
  ];
  if (requireMembers) {
    memberKeys.forEach((key, position) => {
      if (!library.index.has(key)) {
        const role = position === 2 ? '产物' : `反应物 ${position === 0 ? 'A' : 'B'}`;
        errors.push(`${role} ${key} 不在物质库中，请先在物质库或 UGC 中定义`);
      }
    });
  }

  const productIndex = library.index.get(memberKeys[2]) ?? -1;
  if (productIndex >= 0) {
    const product = library.substances[productIndex];
    if (product.status === STATUS.DISABLED) {
      errors.push(`产物 ${memberKeys[2]} 的状态为禁用，不能作为产物`);
    }
    if (product.canBeProduct === false) {
      errors.push(`产物 ${memberKeys[2]} 被标记为不可作为产物`);
    }
  }
  for (let position = 0; position < 2; position += 1) {
    const index = library.index.get(memberKeys[position]);
    if (index === undefined) continue;
    const reactant = library.substances[index];
    if (reactant.status === STATUS.DISABLED) {
      errors.push(`反应物 ${memberKeys[position]} 的状态为禁用，不能参与反应`);
    }
    if (reactant.canReact === false) {
      errors.push(`反应物 ${memberKeys[position]} 被标记为不可参与反应`);
    }
  }

  return { ok: errors.length === 0, errors, product: memberKeys[2], productIndex };
}

/**
 * Add player generated rules to a reaction table.
 *
 * @param {object} library Library object.
 * @param {object} table Reaction table.
 * @param {Array<{aCounts: number[], bCounts: number[], enabled?: boolean, priority?: number,
 *   chainOnly?: boolean, experimental?: boolean}>} drafts Rule drafts.
 * @returns {{ table: object, added: number[], rejected: Array<{ draft: object, errors: string[] }> }} Result.
 */
export function addUgcRules(library, table, drafts) {
  const rules = table.rules.map((rule) => ({ ...rule }));
  const added = [];
  const rejected = [];
  for (const draft of drafts) {
    // The product of a conserving reaction is fully determined by its reactants, so a draft may
    // omit it; when it is present the validator compares it against the summed reactants.
    const normalized = {
      ...draft,
      productCounts: draft.productCounts
        ?? addCounts(draft.aCounts ?? [], draft.bCounts ?? []),
    };
    const validation = validateReaction(normalized, library);
    if (!validation.ok) {
      rejected.push({ draft, errors: validation.errors });
      continue;
    }
    const first = library.index.get(substanceKey(normalized.aCounts, library.elements));
    const second = library.index.get(substanceKey(normalized.bCounts, library.elements));
    const rule = {
      index: rules.length,
      a: Math.min(first, second),
      b: Math.max(first, second),
      product: validation.productIndex,
      enabled: normalized.enabled !== false,
      priority: Number.isInteger(normalized.priority) ? normalized.priority : 0,
      chainOnly: Boolean(normalized.chainOnly),
      experimental: Boolean(normalized.experimental),
      source: 'ugc',
    };
    rules.push(rule);
    added.push(rule.index);
  }
  return { table: finalizeRules(library, rules, table.stats), added, rejected };
}

/**
 * Render a rule as readable text.
 *
 * @param {object} rule Reaction rule.
 * @param {object} library Library object.
 * @returns {string} Text such as "C + H2O → CH2O".
 */
export function ruleToText(rule, library) {
  const a = library.substances[rule.a]?.key ?? '?';
  const b = library.substances[rule.b]?.key ?? '?';
  const product = library.substances[rule.product]?.key ?? '?';
  return `${a} + ${b} → ${product}`;
}

/**
 * Render the summed product formula of two substances without touching the table.
 *
 * @param {object} left Left substance record.
 * @param {object} right Right substance record.
 * @param {string[]} elements Active element set.
 * @returns {string} Product formula text.
 */
export function previewProduct(left, right, elements) {
  return sumFormula(left, right, elements);
}
