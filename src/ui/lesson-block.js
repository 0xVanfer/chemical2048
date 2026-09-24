/**
 * Lesson rendering.
 *
 * One lesson produces one block of markup, and both entry points share it: the mini lesson section
 * in settings lists the lessons of the current configuration, and a double click on a tile opens the
 * same block in a dialog. Keeping the markup here means the two never drift apart, and it also keeps
 * the content honest: what is rendered is chemistry only, identical in both places. Anything the
 * round does with the substance - how it is built on the board, what it can become, whether it
 * expires - is played rather than read, so it has no place in a lesson.
 */

import { chip, el } from './dom.js?v=a514e99e58';

/** Chip label per lesson kind. */
const KIND_LABELS = Object.freeze({
  element: '元素',
  family: '糖类通式 (CH₂O)ₙ',
  structure: '已知稳定结构',
  absent: '不成立的组成',
});

/** Chip state per lesson kind. */
const KIND_STATES = Object.freeze({
  element: '',
  family: 'ok',
  structure: 'ok',
  absent: 'warn',
});

/**
 * Build a labelled paragraph, used for the fields that are a single sentence.
 *
 * @param {string} className Class of the paragraph.
 * @param {string} label Field label.
 * @param {string} text Field text.
 * @returns {HTMLElement} Paragraph element.
 */
function field(className, label, text) {
  return el(`p.${className}`, {
    children: [
      el('span.label', { text: label }),
      el('span.value', { text }),
    ],
  });
}

/**
 * Build a labelled list, used for the fields that are several short lines.
 *
 * @param {string} className Class of the list.
 * @param {string} label Field label.
 * @param {string[]} items Line texts.
 * @returns {HTMLElement} List wrapper.
 */
function fieldList(className, label, items) {
  return el(`div.${className}`, {
    children: [
      el('span.label', { text: label }),
      el('ul', { children: items.map((item) => el('li', { text: item })) }),
    ],
  });
}

/**
 * Build the block that explains one substance.
 *
 * @param {object} lesson Lesson from lessonFor.
 * @param {object} [options] Render options.
 * @param {string} [options.formula] Element count notation, shown above the name.
 * @param {boolean} [options.showName] False when the caller already prints the name as a heading.
 * @returns {HTMLElement} Block element.
 */
export function lessonBlock(lesson, options = {}) {
  const children = [
    el('div.lesson-head', {
      children: [
        options.formula
          ? el('span.formula.mono', { text: options.formula })
          : null,
        // A dialog prints the name as its heading, so the card only carries the name when it stands
        // alone. Printing it twice was the one duplication a reader noticed immediately.
        options.showName === false ? null : el('span.lesson-name', { text: lesson.name }),
        chip(KIND_LABELS[lesson.kind] ?? '讲解', KIND_STATES[lesson.kind] ?? ''),
      ].filter(Boolean),
    }),
  ];

  if (lesson.category) children.push(el('p.lesson-category', { text: lesson.category }));
  children.push(el('p.lesson-summary', { text: lesson.summary }));
  if (lesson.structure) children.push(field('lesson-structure', '结构要点', lesson.structure));
  children.push(el('p.lesson-detail', { text: lesson.detail }));
  if (lesson.pathways.length > 0) children.push(fieldList('lesson-pathways', '真实路径', lesson.pathways));
  if (lesson.facts.length > 0) children.push(fieldList('lesson-facts', '化学事实', lesson.facts));
  if (lesson.hazard) children.push(field('lesson-hazard', '危害', lesson.hazard));
  if (lesson.related.length > 0) {
    children.push(field('lesson-related', '相关物质', lesson.related.join('、')));
  }

  return el('div.lesson', { children });
}
