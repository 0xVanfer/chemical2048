/**
 * Substance records.
 *
 * A substance is a normalised element-count formula plus everything the game needs to
 * know about it: its status, whether it may be generated, whether it may take part in a
 * reaction as a reactant, whether it may be a reaction product, and the palette index the
 * renderer colours it with. The colour is derived from the composition by the library, so
 * every configuration renders the same composition the same way and nothing about the
 * appearance is a per-substance setting. Nothing in this module hard codes a substance
 * list: a record is always derived from the active element set and the configured library
 * rules.
 */

import {
  addCounts,
  formatFormula,
  isTargetFamily,
  targetFamilyIndex,
  totalAtoms,
  tryParseFormula,
} from './formula.js';
import { DEFAULT_ELEMENTS } from './elements.js';
import { enforceStructureStatus } from './status-policy.js';
import {
  STATUS,
  canBeProductWithStatus,
  canSpawnWithStatus,
  isWhitelisted,
  normalizeStatus,
  statusTicks,
} from './status.js';

/**
 * Display palette. Colour codes occupy two ternary digits in the hash, so the palette
 * is limited to nine entries. Values are the CSS colours used by the renderer.
 */
export const COLOR_PALETTE = Object.freeze([
  { key: 'neutral', label: '中性', css: '#8e8e93' },
  { key: 'carbon', label: '碳', css: '#3a3a3c' },
  { key: 'hydrogen', label: '氢', css: '#0a84ff' },
  { key: 'oxygen', label: '氧', css: '#ff375f' },
  { key: 'target', label: '目标', css: '#30d158' },
  { key: 'warn', label: '偏离', css: '#ff9f0a' },
  { key: 'danger', label: '危险', css: '#ff453a' },
  { key: 'cool', label: '冷色', css: '#5e5ce6' },
  { key: 'warm', label: '暖色', css: '#bf5af2' },
]);

/** Colour code range size (two ternary digits). */
export const COLOR_COUNT = COLOR_PALETTE.length;

/**
 * Resolve a colour entry by code.
 *
 * @param {number} code Colour code inside 0 to 8.
 * @returns {typeof COLOR_PALETTE[number]} Palette entry.
 */
export function colorMeta(code) {
  const index = Number.isInteger(code) && code >= 0 && code < COLOR_PALETTE.length ? code : 0;
  return COLOR_PALETTE[index];
}

/**
 * Canonical identity key of a substance, which is its element-count formula.
 *
 * @param {number[]} counts Atom count per element.
 * @param {string[]} [elements] Active element set.
 * @returns {string} Formula text used as the substance key.
 */
export function substanceKey(counts, elements = DEFAULT_ELEMENTS) {
  return formatFormula(counts, elements);
}

/**
 * Check whether a substance deviates from the (CH2O)x stoichiometry.
 *
 * @param {number[]} counts Atom count per element.
 * @param {string[]} [elements] Active element set.
 * @returns {boolean} True when the substance is not part of the target family.
 */
export function isOffRatio(counts, elements = DEFAULT_ELEMENTS) {
  return !isTargetFamily(counts, elements);
}

/**
 * Build a substance record.
 *
 * @param {object} input Record input.
 * @param {number[]} input.counts Atom count per element.
 * @param {string[]} [input.elements] Active element set.
 * @param {number} [input.status] Status code.
 * @param {boolean} [input.canSpawn] Override for the generation permission.
 * @param {boolean} [input.canReact] Permission to act as a reactant.
 * @param {boolean} [input.canBeProduct] Override for the product permission.
 * @param {number} [input.color] Palette index, derived from the composition by the library.
 * @param {object} [input.policy] Status policy, used to clamp a stable status on a composition
 *   that has no real structure.
 * @param {string} [input.source] "generated" or "ugc".
 * @returns {object} Substance record.
 */
export function makeSubstance(input) {
  const elements = input.elements ?? DEFAULT_ELEMENTS;
  const counts = input.counts.slice();
  const requested = normalizeStatus(input.status ?? STATUS.STABLE);
  // A composition without a real structure can never be stable, whichever way the status arrived.
  const status = enforceStructureStatus(requested, counts, elements, input.policy);
  return {
    counts,
    key: substanceKey(counts, elements),
    status,
    canSpawn: input.canSpawn ?? canSpawnWithStatus(status),
    canReact: input.canReact ?? true,
    canBeProduct: input.canBeProduct ?? canBeProductWithStatus(status),
    color: Number.isInteger(input.color) ? input.color : 0,
    whitelisted: isWhitelisted(status),
    ticks: statusTicks(status),
    atoms: totalAtoms(counts),
    familyX: targetFamilyIndex(counts, elements),
    offRatio: isOffRatio(counts, elements),
    source: input.source === 'ugc' ? 'ugc' : 'generated',
  };
}

/**
 * Validate a substance draft typed by a player.
 *
 * The draft is rejected when the formula is not canonical element-count notation, when
 * the substance already exists and when the status forbids every legal use.
 *
 * @param {object} draft Draft input.
 * @param {string} draft.formula Formula text.
 * @param {number} [draft.status] Status code.
 * @param {string[]} [elements] Active element set.
 * @param {Set<string>|Map<string, unknown>} [existingKeys] Keys already present.
 * @returns {{ ok: boolean, errors: string[], counts: number[]|null, formula: string }} Result.
 */
export function validateSubstanceDraft(draft, elements = DEFAULT_ELEMENTS, existingKeys = null) {
  const errors = [];
  const parsed = tryParseFormula(draft.formula ?? '', elements);
  if (!parsed.ok) {
    errors.push(parsed.error.message);
    return { ok: false, errors, counts: null, formula: '' };
  }
  const counts = parsed.counts;
  const formula = substanceKey(counts, elements);
  if (existingKeys) {
    const exists = existingKeys instanceof Map ? existingKeys.has(formula) : existingKeys.has(formula);
    if (exists) errors.push(`物质 ${formula} 已存在`);
  }
  const status = normalizeStatus(draft.status ?? STATUS.STABLE);
  const spawnable = canSpawnWithStatus(status);
  const producible = canBeProductWithStatus(status);
  if (!spawnable && !producible) {
    errors.push(`物质 ${formula} 的状态为「${status}」，既不能生成也不能作为产物，请选择其他状态`);
  }
  return { ok: errors.length === 0, errors, counts, formula };
}

/**
 * Resolve the index of a substance inside a library.
 *
 * @param {object} library Library produced by generateLibrary or a decoded configuration.
 * @param {string} formula Substance formula.
 * @returns {number} Index, or -1 when the substance is absent.
 */
export function substanceIndexOf(library, formula) {
  return library.index instanceof Map ? library.index.get(formula) ?? -1 : -1;
}

/**
 * Human readable description of a substance, used by the editors.
 *
 * @param {object} substance Substance record.
 * @param {string[]} [elements] Active element set.
 * @returns {string} Description text.
 */
export function describeSubstance(substance, elements = DEFAULT_ELEMENTS) {
  const parts = [`${substance.key}`];
  parts.push(`原子数 ${substance.atoms}`);
  parts.push(substance.familyX > 0 ? `目标态 x=${substance.familyX}` : '非目标态');
  if (substance.ticks > 0) parts.push(`倒计时 ${substance.ticks} 步`);
  parts.push(substance.canSpawn ? '可生成' : '不生成');
  return parts.join(' · ');
}

/**
 * Build the summed formula of two substances, used by the reaction editors.
 *
 * @param {object} left Left substance record.
 * @param {object} right Right substance record.
 * @param {string[]} [elements] Active element set.
 * @returns {string} Formula of the summed substance.
 */
export function sumFormula(left, right, elements = DEFAULT_ELEMENTS) {
  return substanceKey(addCounts(left.counts, right.counts), elements);
}
