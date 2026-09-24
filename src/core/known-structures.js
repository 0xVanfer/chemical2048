/**
 * Known stable structures.
 *
 * The library enumerates every formula the configured element limits allow, so most of what it
 * holds never exists as a real substance: HO3, H8O4, C2H8O2 and the rest of the combinatorial
 * spill-over. A substance does not become stable because it has a certain number of atoms;
 * it is stable because a real structure with that composition exists and has a name. This
 * module is that naming: the compositions that are commonly known, isolable and named.
 *
 * Three groups are stable for structural reasons and are deliberately NOT repeated here:
 * - the elements themselves (single atoms), covered by the single atom policy;
 * - the (CH2O)x target family, covered by the target family policy;
 * - every composition above `KNOWN_STRUCTURE_LIMIT_ATOMS`, where only the target family stays
 *   stable.
 *
 * What is left, and what this table holds, is the small set of known molecular structures.
 * Reactive species are left out on purpose - radicals, carbenes and ketenes do not sit on a
 * board as a stable tile - so CH2, CHO, HO2 and C2H2O are absent while CH4, C2H4 and C2H4O are
 * present.
 *
 * The table is chemistry, not configuration: it is identical for every configuration and takes
 * no part in the configuration hash. A player who disagrees with an entry can override that
 * substance's status in the substance library editor, and everything that reads the substance — the
 * generation pool, the combination judgement, the countdown — follows the status it finds.
 */

/**
 * Largest structure the table covers: C6H12O6, the sixth member of the target family, which is
 * 24 atoms. Nothing above this is a known structure, so above it only (CH2O)x stays stable.
 */
export const KNOWN_STRUCTURE_LIMIT_ATOMS = 24;

/**
 * Known stable structures, keyed by element count notation in the canonical element order.
 *
 * Every entry is a molecular structure that exists as a named substance. The name is shown in
 * the substance library editor so the reason a tile is stable is visible while playing.
 */
export const KNOWN_STRUCTURES = Object.freeze([
  // Inorganic species without carbon
  { formula: 'H2', name: '氢气' },
  { formula: 'O2', name: '氧气' },
  { formula: 'O3', name: '臭氧' },
  { formula: 'H2O', name: '水' },
  { formula: 'H2O2', name: '过氧化氢' },

  // C1 species
  { formula: 'CO', name: '一氧化碳' },
  { formula: 'CO2', name: '二氧化碳' },
  { formula: 'CH4', name: '甲烷' },
  { formula: 'CH2O2', name: '甲酸' },
  { formula: 'CH4O', name: '甲醇' },

  // C2 species
  { formula: 'C2H2', name: '乙炔' },
  { formula: 'C2H4', name: '乙烯' },
  { formula: 'C2H6', name: '乙烷' },
  { formula: 'C2H4O', name: '乙醛' },
  { formula: 'C2H6O', name: '乙醇' },
  { formula: 'C2H6O2', name: '乙二醇' },
  { formula: 'C2H4O3', name: '乙醇酸' },
  { formula: 'C2H2O4', name: '草酸' },

  // C3 species
  { formula: 'C3H4', name: '丙炔' },
  { formula: 'C3H6', name: '丙烯' },
  { formula: 'C3H8', name: '丙烷' },
  { formula: 'C3H4O', name: '丙烯醛' },
  { formula: 'C3H6O', name: '丙酮' },
  { formula: 'C3H8O', name: '丙醇' },
  { formula: 'C3H4O2', name: '丙烯酸' },
  { formula: 'C3H6O2', name: '丙酸' },
  { formula: 'C3H8O2', name: '丙二醇' },
  { formula: 'C3H8O3', name: '甘油' },
  { formula: 'C3H4O3', name: '丙酮酸' },
  { formula: 'C3H4O4', name: '丙二酸' },

  // C4 species
  { formula: 'C4H2', name: '丁二炔' },
  { formula: 'C4H4', name: '乙烯基乙炔' },
  { formula: 'C4H6', name: '丁二烯' },
  { formula: 'C4H8', name: '丁烯' },
  { formula: 'C4H10', name: '丁烷' },
  { formula: 'C4H4O', name: '呋喃' },
  { formula: 'C4H6O', name: '巴豆醛' },
  { formula: 'C4H8O', name: '丁醛' },
  { formula: 'C4H10O', name: '丁醇' },
  { formula: 'C4H6O2', name: '丁二酮' },
  { formula: 'C4H8O2', name: '丁酸' },
  { formula: 'C4H4O4', name: '马来酸' },
  { formula: 'C4H6O4', name: '琥珀酸' },

  // C5 species
  { formula: 'C5H4O2', name: '糠醛' },
  { formula: 'C5H8', name: '异戊二烯' },
  { formula: 'C5H10', name: '环戊烷' },
  { formula: 'C5H10O', name: '戊醛' },
  { formula: 'C5H12', name: '戊烷' },

  // C6 species
  { formula: 'C6H6', name: '苯' },
  { formula: 'C6H6O', name: '苯酚' },
  { formula: 'C6H6O2', name: '邻苯二酚' },
  { formula: 'C6H10O', name: '环己酮' },
  { formula: 'C6H12', name: '环己烷' },
  { formula: 'C6H12O', name: '环己醇' },
  { formula: 'C6H12O2', name: '己酸' },
  { formula: 'C6H14', name: '己烷' },
  { formula: 'C6H8O7', name: '柠檬酸' },
]);

/** Formula to entry lookup, built once from the table above. */
const STRUCTURE_INDEX = new Map(KNOWN_STRUCTURES.map((entry) => [entry.formula, entry]));

/**
 * Check whether a composition is a known stable structure.
 *
 * @param {string} formula Element count notation, for example "C6H6".
 * @returns {boolean} True when the table lists the composition.
 */
export function isKnownStructure(formula) {
  return STRUCTURE_INDEX.has(formula);
}

/**
 * Read the name of a known stable structure.
 *
 * @param {string} formula Element count notation.
 * @returns {string} Name, or an empty string when the composition is not listed.
 */
export function knownStructureName(formula) {
  return STRUCTURE_INDEX.get(formula)?.name ?? '';
}
