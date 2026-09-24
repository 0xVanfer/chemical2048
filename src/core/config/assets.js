/**
 * Configuration asset assembly.
 *
 * A configuration describes a substance library through parameters, plus the effective state of
 * each substance. Both the hash encoder and the running game need exactly the same assembly, so it
 * lives here once: the library is enumerated from parameters, user generated substances are
 * appended, and the stored substance states are applied.
 *
 * A reaction table used to be assembled here as well. It is gone because it was derived twice from
 * its own set of parameters, which meant whether a chemically valid combination was possible
 * depended on a second list staying in agreement with the library. The product of a combination is
 * computed from its reactants instead, so the library is the only thing left to assemble; see
 * `core/combining.js`.
 *
 * Reproduction matters: encoding a configuration and decoding it back must yield the same digit
 * stream, and that is only guaranteed while this assembly is deterministic.
 */

import { DEFAULT_ELEMENTS } from '../elements.js?v=76d480c146';
import { formatFormula, tryParseFormula } from '../formula.js?v=82bd000a2c';
import { addSubstance, generateLibrary, refreshSubstance } from '../library.js?v=d102da1212';
import { normalizeStatus } from '../status.js?v=2c87e4a3bc';

/**
 * Assemble the library for a configuration.
 *
 * @param {object} config Configuration object.
 * @returns {{
 *   elements: string[],
 *   library: object,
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
    familyMaxX: libraryConfig.familyMaxX,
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

  return { elements, library, issues };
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
    }, library);
  }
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
    };
  }
  return output;
}
