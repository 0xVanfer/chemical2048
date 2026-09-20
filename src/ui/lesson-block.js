/**
 * Lesson rendering.
 *
 * One lesson produces one block of markup, and both entry points share it: the mini lesson
 * settings section lists the lessons of the current configuration, and a double click on a tile
 * opens the same block in a dialog. Keeping the markup here means the two never drift apart.
 */

import { chip, el } from './dom.js';

/** Chip label per lesson kind. */
const KIND_LABELS = Object.freeze({
  element: '元素',
  family: '糖类家族',
  structure: '已知稳定结构',
  unknown: '未命名组合',
});

/** Chip state per lesson kind. */
const KIND_STATES = Object.freeze({
  element: '',
  family: 'ok',
  structure: 'ok',
  unknown: 'warn',
});

/**
 * Build the block that explains one substance.
 *
 * @param {object} lesson Lesson from lessonFor or unknownLesson.
 * @param {object} [options] Render options.
 * @param {string} [options.formula] Element count notation, shown above the name.
 * @param {string} [options.statusLabel] Current status label of the substance.
 * @param {Array<{text: string, kind?: string}>} [options.paths] How the substance is built.
 * @param {Array<{text: string, kind?: string}>} [options.uses] What it can be turned into.
 * @returns {HTMLElement} Block element.
 */
export function lessonBlock(lesson, options = {}) {
  const children = [
    el('div.lesson-head', {
      children: [
        options.formula
          ? el('span.formula.mono', { text: options.formula })
          : null,
        el('span.lesson-name', { text: lesson.name }),
        chip(KIND_LABELS[lesson.kind] ?? '讲解', KIND_STATES[lesson.kind] ?? ''),
        options.statusLabel ? chip(options.statusLabel, '') : null,
      ].filter(Boolean),
    }),
    el('p.lesson-summary', { text: lesson.summary }),
    el('p.lesson-detail', { text: lesson.detail }),
  ];

  if (lesson.tips.length > 0) {
    children.push(el('ul.lesson-tips', {
      children: lesson.tips.map((tip) => el('li', { text: tip })),
    }));
  }

  if (options.paths?.length) {
    children.push(el('div.lesson-lines', {
      children: [
        el('span.label', { text: '怎么合成' }),
        ...options.paths.map((entry) => el('span.line.mono', { text: entry.text })),
      ],
    }));
  }

  if (options.uses?.length) {
    children.push(el('div.lesson-lines', {
      children: [
        el('span.label', { text: '还能变成' }),
        ...options.uses.map((entry) => el('span.line.mono', { text: entry.text })),
      ],
    }));
  }

  return el('div.lesson', { children });
}
