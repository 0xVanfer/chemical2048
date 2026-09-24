/**
 * Mini lesson lookup.
 *
 * A lesson is chemistry, not a game manual: every sentence has to remain true after the board, the
 * configuration and the win condition are deleted. That is the rule the content modules follow, and
 * it is what makes the panel worth reading for its own sake instead of being a restatement of the
 * rules the player is already playing by.
 *
 * The content is split by group so no single file grows unreasonable:
 * - `elements.js` covers the elements on their own;
 * - `family.js` covers the (CH2O)x sugar series;
 * - `structures/*.js` covers the known stable structures, split by carbon count;
 * - `absent.js` covers the compositions chemistry does not recognise as molecules.
 *
 * Names come from `known-structures.js` for the structure group, so a name is never written twice.
 * A test asserts that every listed structure has a lesson, that no lesson describes a composition
 * the table does not hold, and that the prose stays free of game vocabulary.
 *
 * The content takes no part in the configuration hash: it is identical for every configuration.
 */

import { ABSENT_LESSONS, absentLesson } from './absent.js?v=94eb9cdd94';
import { ELEMENT_LESSONS } from './elements.js?v=098b55d144';
import { FAMILY_LESSONS, familyLessonFallback } from './family.js?v=bfdae7696b';
import { C1_LESSONS } from './structures/c1.js?v=6c6f968d81';
import { C2_LESSONS } from './structures/c2.js?v=f24d0302b7';
import { C3_LESSONS } from './structures/c3.js?v=7f6290eae0';
import { C4_LESSONS } from './structures/c4.js?v=67bbea6f23';
import { C5_LESSONS } from './structures/c5.js?v=bd4b9ccb1f';
import { C6_LESSONS } from './structures/c6.js?v=95be3a7dc4';
import { INORGANIC_LESSONS } from './structures/inorganic.js?v=77941a3d29';

export { ABSENT_LESSONS, absentLesson, ELEMENT_LESSONS, FAMILY_LESSONS };

/**
 * Lessons for every known stable structure, keyed by element count notation.
 *
 * The groups are merged here rather than nested, because a lookup by formula must not care how many
 * carbons the composition has. Keys are unique across the files, which the tests check.
 */
export const STRUCTURE_LESSONS = Object.freeze({
  ...INORGANIC_LESSONS,
  ...C1_LESSONS,
  ...C2_LESSONS,
  ...C3_LESSONS,
  ...C4_LESSONS,
  ...C5_LESSONS,
  ...C6_LESSONS,
});

/** Element count notation: element symbols each followed by an optional count. */
const FORMULA_PATTERN = /^(?:[A-Z][a-z]?\d*)+$/;

/** A single element symbol, which is how a lone atom is written. */
const ELEMENT_PATTERN = /^[A-Z][a-z]?$/;

/**
 * Check whether a composition has an authored entry in the "not a molecule" table.
 *
 * Only the authored entries are worth listing in the panel. Every other spill-over composition gets
 * the generic explanation, and listing hundreds of those would be a wall of the same paragraph.
 *
 * @param {string} formula Element count notation.
 * @returns {boolean} True when `ABSENT_LESSONS` holds an entry for the composition.
 */
export function hasAbsentLesson(formula) {
  return Object.hasOwn(ABSENT_LESSONS, formula);
}

/**
 * Turn an authored table entry into a lesson.
 *
 * The tables carry only the text; the shape of a lesson is added here, so every entry has the same
 * fields whether the text mentions a hazard or not.
 *
 * @param {object} entry Authored entry.
 * @param {string} name Displayed name.
 * @param {string} kind Lesson kind.
 * @returns {object} Lesson.
 */
function toLesson(entry, name, kind) {
  return {
    name,
    category: entry.category,
    summary: entry.summary,
    structure: entry.structure,
    detail: entry.detail,
    pathways: entry.pathways ?? [],
    facts: entry.facts ?? [],
    hazard: entry.hazard ?? null,
    related: entry.related ?? [],
    kind,
  };
}

/**
 * Look up the lesson of a composition.
 *
 * The order matters and follows the three ways a substance can be interesting: a ladder member is
 * named by the series, a known structure by its own name, an element by its symbol, and everything
 * else by the reason it is not a molecule.
 *
 * @param {string} formula Element count notation, for example "C6H12O6".
 * @param {number} [familyX] Target family index, 0 when the substance is not a ladder member.
 * @returns {object|null} Lesson, or null when the text is not a composition at all.
 */
export function lessonFor(formula, familyX = 0) {
  if (familyX > 0) {
    const authored = FAMILY_LESSONS.find((entry) => entry.x === familyX);
    if (authored) return toLesson(authored, authored.name, 'family');
    // The ladder continues past the authored levels. The name deliberately does not repeat the
    // composition: the lesson block already prints it next to the name.
    const fallback = familyLessonFallback();
    return toLesson(fallback, fallback.name, 'family');
  }

  if (Object.hasOwn(STRUCTURE_LESSONS, formula)) {
    const entry = STRUCTURE_LESSONS[formula];
    return toLesson(entry, entry.name, 'structure');
  }

  if (ELEMENT_PATTERN.test(formula)) {
    const entry = ELEMENT_LESSONS[formula];
    if (entry) return toLesson(entry, entry.name, 'element');
    // An element a configuration or UGC added: there is no authored entry, but the statement that
    // one atom of an element is not a molecule holds for every element.
    return toLesson({
      category: '元素 / 单原子',
      summary: '单个原子在自然界中通常不单独存在，会立刻与其他原子成键。',
      structure: '原子通过价电子成键：得到一个稳定的电子构型，能量才会明显下降。因此除了稀有气体，自由原子在常温下都存在时间极短。',
      detail: '元素在自然界以自己的单质或化合物形式存在，而不是以游离原子的形式存在。要判断一个元素的单质是什么，看它在周期表里的位置：非金属多为双原子分子或巨型共价结构，金属多为金属晶体。',
      pathways: [
        '单质由该元素的原子直接构成：金属靠金属键，非金属靠共价键或分子间作用力',
        '化合物中该元素以离子或共价键的形式与其他元素结合',
      ],
      facts: [
        '自由原子不稳定，会成键、聚集成单质或与别的原子结合。',
        '元素的化学性质主要由最外层电子数决定。',
      ],
      related: [],
    }, `元素 ${formula}`, 'element');
  }

  if (FORMULA_PATTERN.test(formula)) {
    const entry = ABSENT_LESSONS[formula] ?? absentLesson();
    return toLesson(entry, entry.name, 'absent');
  }

  return null;
}
