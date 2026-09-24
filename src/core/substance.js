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
  formatFormula,
  isTargetFamily,
  targetFamilyIndex,
  totalAtoms,
  tryParseFormula,
} from './formula.js?v=82bd000a2c';
import { DEFAULT_ELEMENTS } from './elements.js?v=76d480c146';
import { enforceStructureStatus } from './status-policy.js?v=8b83b16e8a';
import {
  STATUS,
  canBeProductWithStatus,
  canSpawnWithStatus,
  isWhitelisted,
  normalizeStatus,
  statusTicks,
} from './status.js?v=2c87e4a3bc';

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
    if (existingKeys.has(formula)) errors.push(`物质 ${formula} 已存在`);
  }
  const status = normalizeStatus(draft.status ?? STATUS.STABLE);
  const spawnable = canSpawnWithStatus(status);
  const producible = canBeProductWithStatus(status);
  if (!spawnable && !producible) {
    errors.push(`物质 ${formula} 的状态为「${status}」，既不能生成也不能作为产物，请选择其他状态`);
  }
  return { ok: errors.length === 0, errors, counts, formula };
}
