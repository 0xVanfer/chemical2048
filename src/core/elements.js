/**
 * Element registry for the (CH2O)x synthesis game.
 *
 * The game represents every substance with an element-count formula: element symbol
 * followed by its atom count, elements written in the order declared by the active
 * element set. Quantities of 1 and quantities of 0 are omitted, so "CH2O" means one
 * carbon, two hydrogens and one oxygen atom.
 *
 * Only C, H and O are enabled by default. Additional elements exist here so that the
 * element set can be extended without changing the formula syntax: the element code
 * table below is limited to 27 entries because a single element slot occupies three
 * ternary digits (3^3 = 27) inside the configuration hash.
 *
 * Allotropes are intentionally not modelled: C always means carbon, O only means
 * oxygen, and no distinction is made between graphite, diamond or ozone.
 */

/** Element symbols addressable by a three ternary digit code. Order is part of the hash format. */
export const SUPPORTED_ELEMENTS = Object.freeze([
  'C', 'H', 'O', 'N', 'S', 'P', 'F', 'Cl', 'Br', 'I', 'B', 'Si', 'Se',
  'Na', 'K', 'Mg', 'Ca', 'Al', 'Fe', 'Zn', 'Cu', 'Mn', 'Ti', 'Ni', 'Co',
  'Cr', 'Mo',
]);

/** Element set used when no configuration overrides it. */
export const DEFAULT_ELEMENTS = Object.freeze(['C', 'H', 'O']);

/**
 * Target stoichiometry of the winning family (CH2O)x: C : H : O = 1 : 2 : 1.
 * The map is keyed by element symbol because extended element sets keep C, H and O
 * at their own symbols while adding further elements.
 */
export const TARGET_STOICHIOMETRY = Object.freeze({ C: 1, H: 2, O: 1 });

/** Elements that must be absent for a substance to belong to the (CH2O)x family. */
export const TARGET_CORE_SYMBOLS = Object.freeze(['C', 'H', 'O']);

/** Maximum atom count of a single element inside one formula (three ternary digits). */
export const MAX_ELEMENT_COUNT = 26;

/** Maximum number of elements addressable by the hash (three ternary digits). */
export const MAX_ELEMENTS = SUPPORTED_ELEMENTS.length;

/** Ternary digits reserved for one element count inside the configuration hash. */
export const ELEMENT_COUNT_DIGITS = 3;

/**
 * Resolve the hash code of an element symbol.
 *
 * @param {string} symbol Element symbol, for example "C".
 * @returns {number} Index inside SUPPORTED_ELEMENTS, or -1 when unknown.
 */
export function elementCode(symbol) {
  return SUPPORTED_ELEMENTS.indexOf(symbol);
}

/**
 * Resolve the element symbol of a hash code.
 *
 * @param {number} code Index inside SUPPORTED_ELEMENTS.
 * @returns {string|null} Symbol, or null when the code is out of range.
 */
export function elementByCode(code) {
  if (!Number.isInteger(code) || code < 0 || code >= SUPPORTED_ELEMENTS.length) return null;
  return SUPPORTED_ELEMENTS[code];
}

/**
 * Check whether an element symbol is known at all.
 *
 * @param {string} symbol Candidate symbol.
 * @returns {boolean} True when the symbol exists in the supported table.
 */
export function isSupportedElement(symbol) {
  return elementCode(symbol) >= 0;
}

/**
 * Validate an element set used by a configuration.
 *
 * An element set must be non empty, free of duplicates, made only of supported
 * symbols and no longer than MAX_ELEMENTS.
 *
 * @param {string[]} elements Candidate element symbols in canonical order.
 * @returns {{ ok: boolean, errors: string[] }} Validation outcome.
 */
export function validateElementSet(elements) {
  const errors = [];
  if (!Array.isArray(elements) || elements.length === 0) {
    errors.push('元素集合不能为空');
    return { ok: false, errors };
  }
  if (elements.length > MAX_ELEMENTS) {
    errors.push(`元素数量不能超过 ${MAX_ELEMENTS} 个`);
  }
  const seen = new Set();
  for (const symbol of elements) {
    if (!isSupportedElement(symbol)) {
      errors.push(`不支持的元素符号：${String(symbol)}`);
      continue;
    }
    if (seen.has(symbol)) errors.push(`元素重复：${symbol}`);
    seen.add(symbol);
  }
  return { ok: errors.length === 0, errors };
}
