/**
 * Configuration asset assembly.
 *
 * A configuration describes a substance library and a reaction table through parameters,
 * plus the effective state of each substance and each rule. Both the hash encoder and the
 * running game need exactly the same assembly, so it lives here once: the library is
 * enumerated from parameters, user generated substances are appended, stored substance
 * states are applied, the reaction table is derived, stored rule states are applied and
 * user generated reactions are appended.
 *
 * Reproduction matters: encoding a configuration and decoding it back must yield the same
 * digit stream, and that is only guaranteed while this assembly is deterministic.
 */

import { DEFAULT_ELEMENTS, MAX_ELEMENT_COUNT } from '../elements.js';
import { formatFormula, tryParseFormula } from '../formula.js';
import { addSubstance, generateLibrary, refreshSubstance } from '../library.js';
import { addUgcRules, finalizeRules, generateRules } from '../reactions.js';
import { STATUS } from '../status.js';
import { normalizeStatus } from '../status.js';
import { COLOR_COUNT } from '../substance.js';

/** Separator used inside canonical rule keys. */
const RULE_ARROW = ' = ';

/**
 * Build the canonical key of a reaction rule from formula texts.
 *
 * The two reactant formulas are sorted so that the key does not depend on which reactant
 * was written first.
 *
 * @param {string} a First reactant formula.
 * @param {string} b Second reactant formula.
 * @param {string} product Product formula.
 * @returns {string} Canonical rule key, for example "H2 + CH2O = CH4O".
 */
export function ruleKey(a, b, product) {
  const pair = [a, b].sort();
  return `${pair[0]} + ${pair[1]}${RULE_ARROW}${product}`;
}

/**
 * Assemble library and reaction table for a configuration.
 *
 * @param {object} config Configuration object.
 * @returns {{
 *   elements: string[],
 *   library: object,
 *   table: object,
 *   issues: string[]
 * }} Assembled assets.
 */
export function buildAssets(config) {
  const issues = [];
  const libraryConfig = config.library ?? {};
  const elements = libraryConfig.elements?.length ? libraryConfig.elements : DEFAULT_ELEMENTS;

  let library = generateLibrary({
    elements,
    limits: libraryConfig.limits,
    minAtoms: libraryConfig.minAtoms,
    maxAtoms: libraryConfig.maxAtoms,
    order: libraryConfig.order,
    statusPolicy: config.statusPolicy,
  });

  // User generated substances extend the library; duplicates are skipped with a note.
  for (const draft of config.ugc?.substances ?? []) {
    const parsed = tryParseFormula(draft.formula ?? '', elements);
    if (!parsed.ok) {
      issues.push(`UGC 物质 ${String(draft.formula)} 不是合法的元素计数式：${parsed.error.message}`);
      continue;
    }
    if (library.index.has(formatFormula(parsed.counts, elements))) continue;
    library = addSubstance(library, parsed.counts, { source: 'ugc' }).library;
  }

  applySubstanceStates(library, config.substances);

  let table = generateRules(library, config.reaction);
  table = applyRuleStates(table, config.reactionRules);

  const ugcDrafts = (config.ugc?.reactions ?? [])
    .map((draft) => {
      const a = tryParseFormula(draft.a ?? '', elements);
      const b = tryParseFormula(draft.b ?? '', elements);
      if (!a.ok || !b.ok) {
        issues.push(`UGC 反应 ${String(draft.a)} + ${String(draft.b)} 不是合法的元素计数式`);
        return null;
      }
      return {
        aCounts: a.counts,
        bCounts: b.counts,
        productCounts: a.counts.map((value, index) => value + (b.counts[index] ?? 0)),
        enabled: draft.enabled !== false,
        priority: Number.isInteger(draft.priority) ? draft.priority : 0,
        chainOnly: Boolean(draft.chainOnly),
        experimental: Boolean(draft.experimental),
      };
    })
    .filter(Boolean);

  if (ugcDrafts.length > 0) {
    const result = addUgcRules(library, table, ugcDrafts);
    table = result.table;
    for (const rejection of result.rejected) {
      issues.push(`UGC 反应被拒绝：${rejection.errors.join('；')}`);
    }
    table = applyRuleStates(table, config.reactionRules, library);
  }

  return { elements, library, table, issues };
}

/**
 * Apply the stored state of each substance onto the assembled library.
 *
 * Missing entries keep the value derived from the status policy, which is how a fresh
 * configuration gets sensible defaults.
 *
 * @param {object} library Library object produced by generateLibrary.
 * @param {Record<string, object>} [states] Stored substance states keyed by formula.
 * @returns {void}
 */
export function applySubstanceStates(library, states) {
  if (!states) return;
  for (const substance of library.substances) {
    const stored = states[substance.key];
    if (!stored) continue;
    refreshSubstance(substance, {
      status: normalizeStatus(stored.status, substance.status),
      canSpawn: typeof stored.canSpawn === 'boolean' ? stored.canSpawn : undefined,
      canReact: typeof stored.canReact === 'boolean' ? stored.canReact : undefined,
      canBeProduct: typeof stored.canBeProduct === 'boolean' ? stored.canBeProduct : undefined,
      priority: Number.isInteger(stored.priority) ? stored.priority : substance.priority,
      color: Number.isInteger(stored.color) ? stored.color : substance.color,
      note: typeof stored.note === 'string' ? stored.note : substance.note,
    });
  }
}

/**
 * Apply stored rule states onto a reaction table.
 *
 * @param {object} table Reaction table.
 * @param {Record<string, object>} [states] Stored rule states keyed by rule key.
 * @returns {object} Rebuilt reaction table.
 */
export function applyRuleStates(table, states) {
  const library = table.library ?? null;
  for (const rule of table.rules) {
    if (!states) break;
    const key = ruleKeyOf(rule, library);
    const stored = states[key];
    if (!stored) continue;
    rule.enabled = stored.enabled !== false;
    rule.priority = Number.isInteger(stored.priority) ? stored.priority : rule.priority;
    rule.chainOnly = Boolean(stored.chainOnly);
    rule.experimental = Boolean(stored.experimental);
  }
  return finalizeRules(library, table.rules, table.stats);
}

/**
 * Canonical key of a rule, requiring the owning library for formula lookup.
 *
 * @param {object} rule Reaction rule.
 * @param {object|null} library Library object.
 * @returns {string} Rule key.
 */
export function ruleKeyOf(rule, library) {
  if (!library) return `#${rule.index}`;
  const a = library.substances[rule.a]?.key ?? '?';
  const b = library.substances[rule.b]?.key ?? '?';
  const product = library.substances[rule.product]?.key ?? '?';
  return ruleKey(a, b, product);
}

/**
 * Export the effective state of every substance as the stored configuration section.
 *
 * @param {object} library Library object.
 * @returns {Record<string, object>} Substance state map keyed by formula.
 */
export function exportSubstanceStates(library) {
  const output = {};
  for (const substance of library.substances) {
    output[substance.key] = {
      status: substance.status,
      canSpawn: substance.canSpawn,
      canReact: substance.canReact,
      canBeProduct: substance.canBeProduct,
      priority: substance.priority,
      color: substance.color,
      note: substance.note,
    };
  }
  return output;
}

/**
 * Export the effective state of every rule as the stored configuration section.
 *
 * @param {object} table Reaction table.
 * @param {object} library Library object.
 * @returns {Record<string, object>} Rule state map keyed by canonical rule key.
 */
export function exportRuleStates(table, library) {
  const output = {};
  for (const rule of table.rules) {
    output[ruleKeyOf(rule, library)] = {
      enabled: rule.enabled,
      priority: rule.priority,
      chainOnly: rule.chainOnly,
      experimental: rule.experimental,
    };
  }
  return output;
}

/**
 * Create a substance state record with the documented defaults.
 *
 * @param {object} [input] Partial state.
 * @returns {object} Complete state record.
 */
export function makeSubstanceState(input = {}) {
  return {
    status: normalizeStatus(input.status ?? STATUS.STABLE),
    canSpawn: typeof input.canSpawn === 'boolean' ? input.canSpawn : true,
    canReact: typeof input.canReact === 'boolean' ? input.canReact : true,
    canBeProduct: typeof input.canBeProduct === 'boolean' ? input.canBeProduct : true,
    priority: Number.isInteger(input.priority) ? input.priority : 0,
    color: Number.isInteger(input.color) ? Math.min(Math.max(input.color, 0), COLOR_COUNT - 1) : 0,
    note: typeof input.note === 'string' ? input.note : '',
  };
}

/**
 * Create a rule state record with the documented defaults.
 *
 * @param {object} [input] Partial state.
 * @returns {object} Complete state record.
 */
export function makeRuleState(input = {}) {
  return {
    enabled: input.enabled !== false,
    priority: Number.isInteger(input.priority) ? Math.min(Math.max(input.priority, 0), 8) : 0,
    chainOnly: Boolean(input.chainOnly),
    experimental: Boolean(input.experimental),
  };
}

/**
 * Clamp an element atom limit into the encodable range.
 *
 * @param {unknown} value Candidate limit.
 * @param {number} [fallback] Value used when the candidate is not a number.
 * @returns {number} Integer inside 0 to MAX_ELEMENT_COUNT.
 */
export function clampElementLimit(value, fallback = 4) {
  const numeric = Number.isFinite(value) ? Math.trunc(value) : fallback;
  return Math.min(Math.max(numeric, 0), MAX_ELEMENT_COUNT);
}
