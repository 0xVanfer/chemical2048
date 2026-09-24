/**
 * Mini lesson panel.
 *
 * Lists the explanation of every substance the current configuration actually holds: the elements,
 * the sugar ladder and the known stable structures, plus the compositions chemistry does not accept
 * as molecules. It reads the assembled library rather than a fixed list, so a configuration that
 * disables a substance or shrinks the element limits simply shows fewer lessons - the panel always
 * describes the game being played.
 *
 * The content itself is chemistry and does not depend on the configuration: every configuration
 * shows the same text for the same substance. Only the selection changes.
 */

import { hasAbsentLesson, lessonFor } from '../../core/lessons/index.js?v=5eadcc2de9';
import { isWhitelisted } from '../../core/status.js?v=2c87e4a3bc';
import { el } from '../dom.js?v=a514e99e58';
import { lessonBlock } from '../lesson-block.js?v=8984725830';
import { actionButton, summaryBlock } from './shared.js?v=16e6181fed';

/** Order in which lesson kinds are listed, with the heading shown above each group. */
const GROUPS = Object.freeze([
  { kind: 'element', title: '元素单质' },
  { kind: 'family', title: '糖类家族 (CH2O)x' },
  { kind: 'structure', title: '已知稳定结构' },
  { kind: 'absent', title: '不成立的组成' },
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
   * Stable groups list what the configuration keeps: a disabled substance never appears on the
   * board, so its lesson would describe nothing. The "not a molecule" group is the exception and
   * lists only the compositions with an authored entry, because those are never stable by design
   * and a generic paragraph repeated hundreds of times would teach nothing.
   *
   * @returns {Array<{ kind: string, substance: object, lesson: object }>} Lessons in group order.
   */
  const collect = () => {
    const output = [];
    for (const substance of app.assets.library.substances) {
      const lesson = lessonFor(substance.key, substance.familyX);
      if (!lesson) continue;
      if (lesson.kind === 'absent') {
        if (!hasAbsentLesson(substance.key)) continue;
      } else if (!isWhitelisted(substance.status)) {
        continue;
      }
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
            // No status chip here: the panel is chemistry, and what this round does with the
            // substance belongs to the dialog, not to a page about what the substance is.
            children: items.map((entry) => lessonBlock(entry.lesson, {
              formula: entry.substance.key,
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
        text: '这里写的是化学：这个物质在现实里是什么、为什么是这样，以及真实的合成路径与用途。'
          + '判断一段文字该不该放进来只有一个标准——它是否脱离本作依然成立。',
      }),
      el('p.hint', {
        text: '同一个组成有两种写法：条目左侧的 C6H12O6 是元素计数式，正文里的 C₆H₁₂O₆ 是化学式的下标写法，'
          + '两者说的是同一个物质。同一个组成往往对应好几个真实分子，'
          + '「组成相同、结构不同」这件事贯穿在每一篇讲解里。',
      }),
      el('p.hint', {
        text: '化学上有明确身份的物质在下面四个分组里：元素单质、糖类通式 (CH₂O)ₙ 的成员、'
          + '有名字的分子，以及写得出式子却没有稳定对应物的组成。最后一组会说明它属于哪种情况——'
          + '价键排不满、只是若干小分子的缔合体，还是确有其物但反应性太强。',
      }),
      ...blocks,
    );
  };

  render();
  return {
    title: '小课堂',
    subtitle: '每个物质的化学身份、真实路径与化学事实',
    body: [container],
    actions: [actionButton('返回设置', () => context.close())],
    render,
  };
}
