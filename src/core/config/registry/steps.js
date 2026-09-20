/**
 * Registry step builders.
 *
 * A registry step knows how to write its own ternary digits, read the same digits back, and
 * describe itself for the debug panel. Three shapes cover the whole configuration format:
 *
 * - scalar steps occupy a fixed number of digits;
 * - section steps store an item count followed by the item payloads, so how many digits they use
 *   depends on data decoded earlier in the same pass;
 * - derived steps own no digits at all and only rebuild data, such as the substance library and the
 *   reaction table, so that later steps can refer to them.
 *
 * This module is also the only place that knows how a substance state or a rule state is packed.
 * Keeping that knowledge in one place is what keeps the encoder and the decoder symmetric, which is
 * the invariant the tests assert.
 */

import { DEFAULT_ELEMENTS } from '../../elements.js';
import { normalizeStatus } from '../../status.js';
import { enforceStructureStatus } from '../../status-policy.js';
import { customEntry, digitsFor, fromTernary, toTernary } from '../entries.js';

/** Digits used by one substance state record: status, spawn, reactant, product. */
export const SUBSTANCE_STATE_DIGITS = 5;

/** Digits used by one rule state record: three flags packed together plus the priority. */
export const RULE_STATE_DIGITS = 4;

/** Digits used for one element atom count, aligned with MAX_ELEMENT_COUNT. */
export const ELEMENT_DIGIT_COUNT = 3;

/** Maximum number of entries accepted by a user generated list section. */
export const SECTION_LIMIT = 26;

/**
 * Append an integer as a fixed width ternary group.
 *
 * @param {number[]} target Digit accumulator.
 * @param {number} value Integer value.
 * @param {number} digits Digit count.
 * @returns {void}
 */
export function pushInteger(target, value, digits) {
  target.push(...toTernary(value, digits));
}

/**
 * Build a section step whose item count and item payload are both stored.
 *
 * @param {object} input Section input.
 * @param {string} input.key Entry key.
 * @param {string} input.label Entry label.
 * @param {string} input.group Entry group.
 * @param {number} [input.countDigits] Digits used by the item count.
 * @param {(context: object) => Array<unknown>} input.collect Valid items for encoding.
 * @param {(context: object, item: unknown) => number[]} input.encodeItem Item encoder.
 * @param {(context: object, read: (count: number) => number[]) => unknown} input.decodeItem Item decoder.
 * @param {(context: object, items: unknown[]) => void} input.apply Applies decoded items.
 * @param {(context: object) => string} [input.summary] Debug summary.
 * @returns {object} Section step.
 */
export function sectionStep(input) {
  const countDigits = input.countDigits ?? digitsFor(SECTION_LIMIT + 1);
  const itemCapacity = Math.min(SECTION_LIMIT, 3 ** countDigits - 1);
  return customEntry({
    key: input.key,
    label: input.label,
    group: input.group,
    kind: 'section',
    encode(context) {
      const items = input.collect(context) ?? [];
      const digits = [];
      pushInteger(digits, Math.min(items.length, itemCapacity), countDigits);
      for (const item of items.slice(0, itemCapacity)) {
        digits.push(...input.encodeItem(context, item));
      }
      // The apply hook also runs while encoding so that later steps, and the decoded
      // configuration, see exactly the same normalised section content. Implementations guard
      // their configuration writes by the codec direction.
      input.apply(context, items.slice(0, itemCapacity));
      return digits;
    },
    decode(context, read) {
      const count = fromTernary(read(countDigits));
      const items = [];
      for (let position = 0; position < count; position += 1) {
        items.push(input.decodeItem(context, read));
      }
      input.apply(context, items);
    },
    describe(context) {
      return input.summary ? input.summary(context) : '列表';
    },
  });
}

/**
 * Build a derived step that carries no digits.
 *
 * @param {object} input Step input.
 * @param {string} input.key Entry key.
 * @param {string} input.label Entry label.
 * @param {string} input.group Entry group.
 * @param {(context: object) => void} input.run Work performed for both directions.
 * @param {(context: object) => string} [input.describe] Debug text producer.
 * @returns {object} Derived step.
 */
export function derivedStep(input) {
  return customEntry({
    key: input.key,
    label: input.label,
    group: input.group,
    kind: 'derived',
    digits: 0,
    encode(context) {
      input.run(context);
      return [];
    },
    decode(context) {
      input.run(context);
    },
    describe: input.describe,
  });
}

/**
 * Resolve the digit width of one substance index inside the current library.
 *
 * @param {object} context Codec context.
 * @returns {number} Digit count, at least one so that an empty library stays readable.
 */
export function substanceIndexDigits(context) {
  const size = context.library?.substances?.length ?? 0;
  return Math.max(1, digitsFor(size));
}

/**
 * Pack the three rule flags into a single value stored in two ternary digits.
 *
 * @param {object} state Rule state.
 * @returns {number} Value inside 0 to 7.
 */
export function packRuleFlags(state) {
  return (state.enabled === false ? 0 : 1) + (state.experimental ? 2 : 0) + (state.chainOnly ? 4 : 0);
}

/**
 * Unpack the three rule flags.
 *
 * @param {number} value Packed value.
 * @returns {{ enabled: boolean, experimental: boolean, chainOnly: boolean }} Flags.
 */
export function unpackRuleFlags(value) {
  return {
    enabled: (value & 1) === 1,
    experimental: (value & 2) === 2,
    chainOnly: (value & 4) === 4,
  };
}

/**
 * Read one substance state record from the configuration.
 *
 * The stored status is clamped by the structure rule before it is encoded, so a stored value that
 * asks for a stable status on a composition without a real structure is written as the unstable
 * status it actually plays as. Encoding and decoding therefore stay symmetric.
 *
 * @param {object} substance Substance record.
 * @param {object} [stored] Stored state.
 * @param {object} [policy] Stored status policy.
 * @param {string[]} [elements] Active element set.
 * @returns {object} Effective state.
 */
export function effectiveSubstanceState(substance, stored, policy, elements) {
  return {
    status: enforceStructureStatus(
      normalizeStatus(stored?.status ?? substance.status, substance.status),
      substance.counts,
      elements ?? DEFAULT_ELEMENTS,
      policy,
    ),
    canSpawn: typeof stored?.canSpawn === 'boolean' ? stored.canSpawn : substance.canSpawn,
    canReact: typeof stored?.canReact === 'boolean' ? stored.canReact : substance.canReact,
    canBeProduct: typeof stored?.canBeProduct === 'boolean' ? stored.canBeProduct : substance.canBeProduct,
  };
}

/**
 * Read one rule state record from the configuration.
 *
 * @param {object} rule Reaction rule.
 * @param {object} [stored] Stored state.
 * @returns {object} Effective state.
 */
export function effectiveRuleState(rule, stored) {
  return {
    enabled: typeof stored?.enabled === 'boolean' ? stored.enabled : rule.enabled,
    priority: Number.isInteger(stored?.priority) ? stored.priority : rule.priority,
    chainOnly: typeof stored?.chainOnly === 'boolean' ? stored.chainOnly : rule.chainOnly,
    experimental: typeof stored?.experimental === 'boolean' ? stored.experimental : rule.experimental,
  };
}
