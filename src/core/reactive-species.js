/**
 * Reactive species.
 *
 * Chemistry has two different things to say about a composition, and the game needs both.
 *
 * The first is whether the composition can sit on a board: whether a structure with that formula
 * exists, has a name, and stays put. That question is answered by `known-structures.js`, because a
 * tile that never leaves is a claim that the substance is isolable, and a radical is not.
 *
 * The second is whether the composition exists at all. Hydroxyl (HO), the methyl radical (CH3), the
 * carbene (CH2) and the ketene (C2H2O) are real species with real chemistry: they are made in gas
 * phase reactions and in low temperature matrices, ketene is manufactured industrially by the tonne,
 * and every one of them appears as an intermediate on the way to something that can be stored. They
 * are absent from the stable table because they do not keep, not because they are not real.
 *
 * This module is the second answer. It exists because a composition chemistry has never had and a
 * composition chemistry has but cannot keep are different facts, and a rule that treats them as one
 * fact is wrong in both directions: it refuses a path such as H + O + H, which is how water is
 * assembled from its atoms, and it teaches that a radical is a counting artifact.
 *
 * What is listed is every named reactive species of the C/H/O system with at most two carbon atoms:
 * the radicals, the carbene, the ketene and the two diatomic species, from hydroxyl up to the ethyl
 * peroxy radical at nine atoms. Larger ones exist as well, and the table stops at the second carbon
 * for the same reason the structure table stops at 24 atoms: a table that grows by a factor per
 * carbon stops being a statement and becomes a list. A path that would need a C3 radical is not the
 * only way to reach any level this game ships, and a player who disagrees with the cut can still flip
 * that substance's permission in the substance library editor.
 *
 * Being listed here grants nothing. Every entry takes the unstable status, because nothing in this
 * table can be stored: these are exactly the compositions `hasRealStructure` still refuses to make
 * stable, and a configuration that asked for a stable radical would be clamped back.
 *
 * The table is chemistry, not configuration: it is identical for every configuration and takes no
 * part in the configuration hash.
 */

/**
 * Largest reactive species the table covers.
 *
 * The heaviest entry is the ethyl peroxy radical at nine atoms. The limit is stated rather than
 * implied so that a test can hold the table to it, and so that it stays visible that this is a small
 * species table rather than a second structure table.
 */
export const REACTIVE_SPECIES_LIMIT_ATOMS = 10;

/**
 * Named reactive species, keyed by element count notation in the canonical element order.
 *
 * Each entry is a single molecular species: no aggregates, no ions, and nothing that is already a
 * known stable structure. The name is what a reader is shown when a composition is recognised as
 * real but not keepable.
 */
export const REACTIVE_SPECIES = Object.freeze([
  // Without carbon: the hydroxyl radical and the two peroxy radicals of hydrogen.
  { formula: 'HO', name: '羟基自由基（·OH）' },
  { formula: 'HO2', name: '过氧羟基自由基（HO₂·）' },

  // C1 species: the carbon radicals, the carbene and the acyl species.
  { formula: 'CH', name: '次甲基自由基（·CH）' },
  { formula: 'CH2', name: '卡宾（亚甲基，:CH₂）' },
  { formula: 'CH3', name: '甲基自由基（·CH₃）' },
  { formula: 'CHO', name: '甲酰基自由基（·CHO）' },
  { formula: 'CHO2', name: '羧基自由基（HOCO·）' },
  { formula: 'CH3O', name: '甲氧基自由基（·OCH₃）' },
  { formula: 'CH3O2', name: '甲基过氧自由基（CH₃OO·）' },

  // C2 species: the diatomic pair, the ketene and the C2 radicals.
  { formula: 'C2', name: '双原子碳（C₂）' },
  { formula: 'C2H', name: '乙炔基自由基（·C≡CH）' },
  { formula: 'C2O', name: '一氧化二碳（C₂O）' },
  { formula: 'C2H3', name: '乙烯基自由基（·CH=CH₂）' },
  { formula: 'C2H5', name: '乙基自由基（·C₂H₅）' },
  { formula: 'C2H2O', name: '烯酮（CH₂=C=O）' },
  { formula: 'C2H3O', name: '乙酰基自由基（·COCH₃）' },
  { formula: 'C2H5O', name: '乙氧基自由基（·OC₂H₅）' },
  { formula: 'C2H3O2', name: '乙酰氧基自由基（CH₃COO·）' },
  { formula: 'C2H5O2', name: '乙基过氧自由基（C₂H₅OO·）' },
]);

/** Formula to entry lookup, built once from the table above. */
const REACTIVE_INDEX = new Map(REACTIVE_SPECIES.map((entry) => [entry.formula, entry]));

/**
 * Check whether a composition is a named reactive species.
 *
 * @param {string} formula Element count notation, for example "CH3".
 * @returns {boolean} True when the table lists the composition.
 */
export function isReactiveSpecies(formula) {
  return REACTIVE_INDEX.has(formula);
}

/**
 * Read the name of a reactive species.
 *
 * @param {string} formula Element count notation.
 * @returns {string} Name, or an empty string when the composition is not listed.
 */
export function reactiveSpeciesName(formula) {
  return REACTIVE_INDEX.get(formula)?.name ?? '';
}
