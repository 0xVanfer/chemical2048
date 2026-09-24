/**
 * Substance library generation.
 *
 * The library is never a hard coded list. It is enumerated from the element set and the
 * configured atom limits, so every configuration describes its own library and the hash
 * can rebuild it. The order of the library is deterministic for a given set of
 * parameters, and that order is what the per-substance section of the configuration hash
 * refers to.
 *
 * Two orderings are supported:
 * - `complexity`: fewer atoms first, then element counts in element order;
 * - `target-first`: target family substances first, then single atoms, then the rest by
 *   complexity.
 *
 * Two groups are added on top of the enumeration because the limits must not be allowed to hide
 * them:
 *
 * - the (CH2O)x ladder, which is the spine of the game and whose members must always be able to
 *   add up to a higher member;
 * - the compositions that are real, named molecules, which are exempt from the atom ceiling.
 *
 * The difference between the two matters. The element limits say which elements this world is made
 * of and how much of each it holds, and a molecule that needs an element the world does not have
 * cannot be built no matter how real it is, so that limit still applies. The atom ceiling says how
 * large a combinatorial spill-over may get, and applying it to a named molecule would silently
 * remove the molecule: with a ceiling of six atoms, propanoic acid is not enumerated at all, and
 * every combination that needs it becomes impossible without anything reporting why.
 */

import { MAX_ELEMENT_COUNT, DEFAULT_ELEMENTS } from './elements.js?v=76d480c146';
import {
  compareCounts,
  targetFamilyIndex,
  totalAtoms,
  tryParseFormula,
} from './formula.js?v=82bd000a2c';
import { KNOWN_STRUCTURES } from './known-structures.js?v=ee1783c7df';
import { makeSubstance, substanceKey } from './substance.js?v=21c2b49a35';
import {
  DEFAULT_STATUS_POLICY,
  defaultStatusFor,
  enforceStructureStatus,
  resolveStatusPolicy,
} from './status-policy.js?v=8b83b16e8a';
import { STATUS, canBeProductWithStatus, canSpawnWithStatus, isWhitelisted, statusTicks } from './status.js?v=2c87e4a3bc';
import { LIBRARY_ORDER_MODE_TABLE } from './config/options.js?v=9f2f51bb0b';

/** Library ordering modes. The table index is what the configuration hash stores. */
export const LIBRARY_ORDER_MODES = LIBRARY_ORDER_MODE_TABLE;

/** Colour codes used by the default colouring: single atoms follow their element. */
const ELEMENT_COLORS = Object.freeze({ C: 1, H: 2, O: 3 });

/** Colour code of a target family substance. */
const TARGET_COLOR = 4;

/** Colour code of an off ratio substance. */
const OFF_RATIO_COLOR = 5;

/**
 * Derive the default display colour of a substance.
 *
 * Colouring is part of the stored configuration, so a generated library starts from a
 * readable default: target family substances share one colour, single atoms follow their
 * element and everything else is marked as off ratio. Players can override any of them.
 *
 * @param {number[]} counts Atom count per element.
 * @param {string[]} elements Active element set.
 * @param {number} atoms Total atom count.
 * @param {number} familyX Target family index, 0 when not in the family.
 * @returns {number} Colour code.
 */
export function defaultColorFor(counts, elements, atoms, familyX) {
  if (familyX > 0) return TARGET_COLOR;
  if (atoms === 1) {
    for (let position = 0; position < elements.length; position += 1) {
      if ((counts[position] ?? 0) === 1) return ELEMENT_COLORS[elements[position]] ?? 0;
    }
  }
  return OFF_RATIO_COLOR;
}

/** Default library parameters. */
export const DEFAULT_LIBRARY_CONFIG = Object.freeze({
  elements: DEFAULT_ELEMENTS,
  limits: { C: 4, H: 8, O: 4 },
  minAtoms: 1,
  maxAtoms: 6,
  familyMaxX: 6,
  order: 0,
  statusPolicy: undefined,
});

/**
 * Build the count vectors of the target family ladder.
 *
 * The ladder is the spine of the game: (CH2O)x + (CH2O)y -> (CH2O)(x+y). Its members are therefore
 * always enumerated up to `familyMaxX`, independently of the element limits and of the atom
 * ceiling, which only bound the combinatorial spill-over. Without this a library would stop the
 * ladder at whatever size the limits happen to allow and two x=2 tiles could never build x=4.
 *
 * @param {string[]} elements Active element set.
 * @param {number} familyMaxX Deepest family index to enumerate.
 * @returns {number[][]} Count vectors, shallowest first.
 */
export function familyCounts(elements, familyMaxX) {
  const positionOf = new Map(elements.map((symbol, position) => [symbol, position]));
  const carbon = positionOf.get('C');
  const hydrogen = positionOf.get('H');
  const oxygen = positionOf.get('O');
  if (carbon === undefined || hydrogen === undefined || oxygen === undefined) return [];
  const deepest = Math.min(Math.max(Math.trunc(familyMaxX) || 0, 0), 26);
  const ladder = [];
  for (let index = 1; index <= deepest; index += 1) {
    const vector = new Array(elements.length).fill(0);
    vector[carbon] = index;
    vector[hydrogen] = index * 2;
    vector[oxygen] = index;
    ladder.push(vector);
  }
  return ladder;
}

/**
 * Check whether a composition stays inside the per element limits.
 *
 * Elements the configuration does not hold count as a limit of zero, so a composition that needs
 * one of them never passes.
 *
 * @param {number[]} counts Atom counts in element order.
 * @param {Record<string, number>} limits Upper atom count per element symbol.
 * @param {string[]} elements Active element set.
 * @returns {boolean} True when every element stays within its limit.
 */
function withinLimits(counts, limits, elements) {
  return elements.every((symbol, position) => (counts[position] ?? 0) <= (limits[symbol] ?? 0));
}

/**
 * Enumerate every element-count combination inside the configured limits.
 *
 * Enumeration is depth first over the element set and independent of any substance list. The
 * target family ladder and the known real molecules are appended afterwards, because both are part
 * of the game even when they are larger than the atom ceiling.
 *
 * @param {object} config Library configuration.
 * @param {string[]} config.elements Active element set.
 * @param {Record<string, number>} config.limits Upper atom count per element symbol.
 * @param {number} config.minAtoms Lower bound of total atom count.
 * @param {number} config.maxAtoms Upper bound of total atom count for substances outside the ladder.
 * @param {number} [config.familyMaxX] Deepest target family index, see familyCounts.
 * @param {number} [config.order] Index inside LIBRARY_ORDER_MODES.
 * @returns {Array<number[]>} Count vectors in canonical library order.
 */
export function enumerateCounts(config) {
  const elements = config.elements ?? DEFAULT_ELEMENTS;
  const limits = config.limits ?? {};
  const minAtoms = Math.max(1, config.minAtoms ?? 1);
  const maxAtoms = Math.min(MAX_ELEMENT_COUNT * elements.length, config.maxAtoms ?? 6);
  const results = [];
  const current = new Array(elements.length).fill(0);

  const walk = (position, used) => {
    if (position === elements.length) {
      if (used >= minAtoms && used <= maxAtoms) results.push(current.slice());
      return;
    }
    const symbol = elements[position];
    const upper = Math.min(limits[symbol] ?? 0, MAX_ELEMENT_COUNT);
    for (let count = 0; count <= upper; count += 1) {
      const nextUsed = used + count;
      if (nextUsed > maxAtoms) break;
      current[position] = count;
      walk(position + 1, nextUsed);
    }
    current[position] = 0;
  };

  walk(0, 0);

  // Additions past the ceiling are accepted once each, so the library order stays a pure function
  // of the parameters no matter how the groups overlap the enumeration.
  const seen = new Set(results.map((vector) => vector.join(',')));
  const append = (vector) => {
    const key = vector.join(',');
    if (seen.has(key)) return;
    if (totalAtoms(vector) < minAtoms) return;
    seen.add(key);
    results.push(vector);
  };

  // The ladder is exempt from every limit: two members of the same depth have to be able to add up
  // to the next depth, which is the main line of the game.
  for (const vector of familyCounts(elements, config.familyMaxX ?? DEFAULT_LIBRARY_CONFIG.familyMaxX)) {
    append(vector);
  }

  // Real molecules are exempt from the atom ceiling only, so the element limits still describe the
  // world: a molecule that needs an element the world does not hold stays out, one that is merely
  // larger than the spill-over ceiling stays in.
  for (const entry of KNOWN_STRUCTURES) {
    const parsed = tryParseFormula(entry.formula, elements);
    if (!parsed.ok) continue;
    if (!withinLimits(parsed.counts, limits, elements)) continue;
    append(parsed.counts);
  }

  const order = config.order ?? 0;
  const orderIndex = typeof order === 'string'
    ? LIBRARY_ORDER_MODES.findIndex((entry) => entry.key === order)
    : order;
  if (LIBRARY_ORDER_MODES[orderIndex]?.key === 'target-first') {
    results.sort((left, right) => {
      const leftFamily = targetFamilyIndex(left, elements);
      const rightFamily = targetFamilyIndex(right, elements);
      const leftGroup = leftFamily > 0 ? 0 : totalAtoms(left) === 1 ? 1 : 2;
      const rightGroup = rightFamily > 0 ? 0 : totalAtoms(right) === 1 ? 1 : 2;
      if (leftGroup !== rightGroup) return leftGroup - rightGroup;
      if (leftGroup === 0 && leftFamily !== rightFamily) return leftFamily - rightFamily;
      return compareCounts(left, right);
    });
  } else {
    results.sort(compareCounts);
  }
  return results;
}

/**
 * Generate a substance library from configuration.
 *
 * Every substance receives the default status derived from the status policy. The
 * configuration hash later stores the effective status of each substance, so a decoded
 * game never depends on the policy staying unchanged.
 *
 * @param {object} [config] Library configuration.
 * @returns {{
 *   elements: string[],
 *   limits: Record<string, number>,
 *   minAtoms: number,
 *   maxAtoms: number,
 *   familyMaxX: number,
 *   order: number,
 *   substances: object[],
 *   index: Map<string, number>,
 *   byFormula: Map<string, object>,
 *   whitelist: string[],
 *   spawnable: string[],
 *   stats: { total: number, disabled: number, unstable: number, targetFamily: number }
 * }} Library object.
 */
export function generateLibrary(config = {}) {
  const merged = { ...DEFAULT_LIBRARY_CONFIG, ...config };
  const elements = merged.elements ?? DEFAULT_ELEMENTS;
  const policy = resolveStatusPolicy(merged.statusPolicy);
  const counts = enumerateCounts({ ...merged, elements });
  const substances = counts.map((vector) => {
    const status = defaultStatusFor(vector, elements, policy);
    const familyX = targetFamilyIndex(vector, elements);
    return makeSubstance({
      counts: vector,
      elements,
      status,
      color: defaultColorFor(vector, elements, totalAtoms(vector), familyX),
      policy,
    });
  });
  return buildLibraryView({
    elements,
    limits: { ...merged.limits },
    minAtoms: merged.minAtoms,
    maxAtoms: merged.maxAtoms,
    familyMaxX: merged.familyMaxX,
    order: merged.order,
    statusPolicy: merged.statusPolicy,
    substances,
  });
}

/**
 * Assemble a library view from an explicit substance list.
 *
 * Used for both freshly generated and decoded libraries so index maps and derived
 * collections stay consistent.
 *
 * @param {object} input Library parts.
 * @returns {object} Library object with index maps and derived collections.
 */
export function buildLibraryView(input) {
  const substances = input.substances;
  const index = new Map();
  const byFormula = new Map();
  substances.forEach((substance, position) => {
    index.set(substance.key, position);
    byFormula.set(substance.key, substance);
  });
  const library = {
    elements: input.elements,
    limits: input.limits ?? {},
    minAtoms: input.minAtoms ?? 1,
    maxAtoms: input.maxAtoms ?? 6,
    familyMaxX: input.familyMaxX ?? DEFAULT_LIBRARY_CONFIG.familyMaxX,
    order: input.order ?? 0,
    statusPolicy: input.statusPolicy,
    substances,
    index,
    byFormula,
    whitelist: substances.filter((substance) => isWhitelisted(substance.status)).map((s) => s.key),
    spawnable: substances.filter((substance) => substance.canSpawn).map((s) => s.key),
    stats: {
      total: substances.length,
      disabled: substances.filter((substance) => substance.status === STATUS.DISABLED).length,
      unstable: substances.filter((substance) => statusTicks(substance.status) > 0).length,
      targetFamily: substances.filter((substance) => substance.familyX > 0).length,
    },
  };
  return library;
}

/**
 * Refresh the derived fields of a substance after its status or flags changed.
 *
 * The status is authoritative for the generation and product permissions unless the
 * patch carries an explicit boolean for them. The structure rule is applied here as well, so a
 * status that arrived from a stored configuration, an imported configuration ID or the substance
 * editor cannot make a composition without a real structure stable.
 *
 * @param {object} substance Substance record to refresh in place.
 * @param {object} [patch] Optional field patch applied before refreshing.
 * @param {object} [library] Owning library, used for its element set and status policy.
 * @returns {object} The same substance record.
 */
export function refreshSubstance(substance, patch = {}, library = null) {
  const explicitSpawn = typeof patch.canSpawn === 'boolean' ? patch.canSpawn : null;
  const explicitProduct = typeof patch.canBeProduct === 'boolean' ? patch.canBeProduct : null;
  Object.assign(substance, patch);
  const elements = library?.elements ?? DEFAULT_ELEMENTS;
  substance.status = enforceStructureStatus(
    Number.isInteger(substance.status) ? substance.status : STATUS.STABLE,
    substance.counts,
    elements,
    library?.statusPolicy ?? DEFAULT_STATUS_POLICY,
  );
  substance.canSpawn = explicitSpawn ?? canSpawnWithStatus(substance.status);
  substance.canBeProduct = explicitProduct ?? canBeProductWithStatus(substance.status);
  substance.whitelisted = isWhitelisted(substance.status);
  substance.ticks = statusTicks(substance.status);
  substance.atoms = totalAtoms(substance.counts);
  return substance;
}

/**
 * Add a substance to a library and rebuild the derived collections.
 *
 * The palette index follows the same rule as every generated substance, so an added substance
 * never carries a colour of its own.
 *
 * @param {object} library Library object.
 * @param {number[]} counts Atom count per element.
 * @param {object} [options] Record options forwarded to makeSubstance.
 * @returns {{ library: object, index: number }} Rebuilt library and the new index.
 */
export function addSubstance(library, counts, options = {}) {
  const record = makeSubstance({
    counts,
    elements: library.elements,
    status: options.status,
    color: defaultColorFor(
      counts,
      library.elements,
      totalAtoms(counts),
      targetFamilyIndex(counts, library.elements),
    ),
    policy: library.statusPolicy,
    source: options.source ?? 'ugc',
  });
  const substances = library.substances.concat([record]);
  const rebuilt = buildLibraryView({
    elements: library.elements,
    limits: library.limits,
    minAtoms: library.minAtoms,
    maxAtoms: library.maxAtoms,
    familyMaxX: library.familyMaxX,
    order: library.order,
    statusPolicy: library.statusPolicy,
    substances,
  });
  return { library: rebuilt, index: substances.length - 1 };
}

/**
 * List the formulas of a library in canonical order.
 *
 * @param {object} library Library object.
 * @returns {string[]} Formula list.
 */
export function libraryFormulas(library) {
  return library.substances.map((substance) => substance.key);
}

/**
 * Bring a composition into being in a library that was assembled before it existed.
 *
 * The target ladder has no depth limit, so a member deeper than the enumerated range can be asked
 * for while the game is running; this is what makes it exist. The record is appended in place so
 * that every reference to the library stays valid and the indexes of the substances already in it
 * are untouched, which matters because the board addresses substances by index.
 *
 * Such a substance never carries a stored state. The configuration hash covers the enumerated
 * range only, and a ladder member is stable by construction, so there is nothing to store: the
 * status follows from the composition, not from a configuration entry. Asking for a composition
 * that already exists returns the existing index, which keeps the call idempotent.
 *
 * @param {object} library Library object.
 * @param {number[]} counts Atom count per element.
 * @returns {number} Index of the substance in the library.
 */
export function materializeSubstance(library, counts) {
  const key = substanceKey(counts, library.elements);
  const existing = library.index.get(key);
  if (existing !== undefined) return existing;

  const record = makeSubstance({
    counts,
    elements: library.elements,
    color: defaultColorFor(
      counts,
      library.elements,
      totalAtoms(counts),
      targetFamilyIndex(counts, library.elements),
    ),
    policy: library.statusPolicy,
  });

  library.substances.push(record);
  library.index.set(record.key, library.substances.length - 1);
  library.byFormula.set(record.key, record);
  if (record.whitelisted) library.whitelist.push(record.key);
  if (record.canSpawn) library.spawnable.push(record.key);
  library.stats.total += 1;
  if (record.status === STATUS.DISABLED) library.stats.disabled += 1;
  if (record.ticks > 0) library.stats.unstable += 1;
  if (record.familyX > 0) library.stats.targetFamily += 1;
  return library.substances.length - 1;
}

