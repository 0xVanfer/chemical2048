/**
 * Mini lesson panel.
 *
 * Lists the explanation of every structure the current configuration actually keeps: the
 * elements, the sugar ladder and the known stable structures. It reads the assembled library
 * rather than a fixed list, so a configuration that disables a substance or shrinks the element
 * limits simply shows fewer lessons - the panel always describes the game being played.
 *
 * The same text appears when a tile is double clicked on the board, which is the entry a player
 * finds on their own.
 */

import { lessonFor } from '../../core/lesson.js';
import { isWhitelisted, STATUS_TABLE } from '../../core/status.js';
import { el } from '../dom.js';
import { lessonBlock } from '../lesson-block.js';
import { actionButton, summaryBlock } from './shared.js';

/** Order in which lesson kinds are listed, with the heading shown above each group. */
const GROUPS = Object.freeze([
  { kind: 'element', title: '元素单质' },
  { kind: 'family', title: '糖类家族 (CH2O)x' },
  { kind: 'structure', title: '已知稳定结构' },
]);

/**
 * Build the mini lesson section.
 *
 * @param {object} app Application controller.
 * @param {{ close: () => void }} context Section context.
 * @returns {{ title: string, subtitle: string, body: HTMLElement[], actions: HTMLElement[] }} Section.
 */
export function createLessonPanel(app, context) {
  const container = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '14px' } });

  /**
   * Collect the lessons of the current configuration.
   *
   * @returns {Array<{ kind: string, substance: object, lesson: object }>} Lessons in group order.
   */
  const collect = () => {
    const output = [];
    for (const substance of app.assets.library.substances) {
      if (!isWhitelisted(substance.status)) continue;
      const lesson = lessonFor(substance.key, substance.familyX);
      if (!lesson) continue;
      output.push({ kind: lesson.kind, substance, lesson });
    }
    const order = new Map(GROUPS.map((group, index) => [group.kind, index]));
    return output.sort((left, right) => {
      const groupDelta = (order.get(left.kind) ?? 99) - (order.get(right.kind) ?? 99);
      if (groupDelta !== 0) return groupDelta;
      if (left.substance.atoms !== right.substance.atoms) return left.substance.atoms - right.substance.atoms;
      return left.substance.key.localeCompare(right.substance.key);
    });
  };

  const render = () => {
    const lessons = collect();
    const stableCount = app.assets.library.substances.filter((item) => isWhitelisted(item.status)).length;
    const familyLevels = lessons.filter((entry) => entry.kind === 'family').length;

    const blocks = [];
    for (const group of GROUPS) {
      const items = lessons.filter((entry) => entry.kind === group.kind);
      if (items.length === 0) continue;
      blocks.push(el('div.field', {
        children: [
          el('span.label', { text: `${group.title}（${items.length} 篇）` }),
          el('div.lesson-list', {
            children: items.map((entry) => lessonBlock(entry.lesson, {
              formula: entry.substance.key,
              statusLabel: STATUS_TABLE[entry.substance.status]?.label ?? '',
            })),
          }),
        ],
      }));
    }
    if (blocks.length === 0) {
      blocks.push(el('p.hint', { text: '当前配置没有任何稳定结构，请先检查状态策略。' }));
    }

    container.replaceChildren(
      summaryBlock([
        { label: '稳定结构', value: String(stableCount) },
        { label: '有讲解', value: String(lessons.length) },
        { label: '糖类级数', value: String(familyLevels) },
      ]),
      el('p.hint', {
        text: '稳定意味着这个结构真实存在：元素单质、糖类家族 (CH2O)x，以及化学上有名字的分子。'
          + '其余组合会带倒计时，过期就消失，不会永久占住棋盘。',
      }),
      ...blocks,
      el('p.hint', {
        text: '在对局中双击（手机上连续轻触两下）棋盘上的方块，可以直接打开那个方块的讲解，'
          + '并看到它由什么合成、还能变成什么。',
      }),
    );
  };

  render();
  return {
    title: '小课堂',
    subtitle: '每个稳定结构是什么、为什么稳定、怎么合成',
    body: [container],
    actions: [actionButton('返回设置', () => context.close())],
    render,
  };
}
