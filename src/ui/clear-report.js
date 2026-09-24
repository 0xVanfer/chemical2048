/**
 * Result of a cleared finite level.
 *
 * A finite level is the one place a round has an outcome, and the outcome is a decision rather than
 * a statement: the player has just proved the level can be built, and what they do next is theirs to
 * choose. The wording and the buttons of that moment are therefore built here rather than inline in
 * the controller, which keeps the sentences and the choices testable without playing a level to its
 * end — the controller only maps a chosen key onto an action.
 *
 * Everything a report says is read from the finished round: the depth it was cleared at, what it
 * cost in steps, and what the supply had left. The goal of a level is a minimum depth, so a round
 * that cleared it with a deeper sugar is described with the sugar it actually built, not with the
 * one the level asked for.
 */

import { nextLevelOf } from './level-catalog.js?v=a9c8109c5f';

/**
 * Describe a cleared level.
 *
 * @param {object} input Result of the finished round.
 * @param {string} input.presetKey Preset key of the level that was played.
 * @param {number} input.steps Steps the level took.
 * @param {string} input.clearedKey Element count notation of the sugar that cleared it.
 * @param {string} input.targetKey Element count notation the level asked for.
 * @param {number} input.remaining Atoms of the supply left over.
 * @param {number} input.wasted Atoms that disappeared with a tile.
 * @param {number} input.best Fewest steps this machine has cleared the level in.
 * @returns {{ title: string, message: string, note: string, choices: Array<object>,
 *   nextLevelKey: string|null }} Report for the dialog.
 */
export function clearReport(input) {
  const next = nextLevelOf(input.presetKey);
  // Saying both the sugar that was built and the one the level asked for is what keeps the result
  // readable next to a header that names the requirement.
  const deeper = input.clearedKey === input.targetKey
    ? ''
    : `这一关只要求不低于 ${input.targetKey}，做得更深也一样算过关。`;
  const message = `用 ${input.steps} 步做出了 ${input.clearedKey}。${deeper}`
    + `剩下的原料 ${input.remaining} 个原子，方块到点消失带走了 ${input.wasted} 个，本机最好成绩是 ${input.best} 步。`;
  const note = next ? `下一关是第 ${next.index + 1} 关「${next.name}」。` : '';
  // Staying on the board is a real answer — the round is not over — so it is always offered, and the
  // way onwards is only offered when the catalogue really has one.
  const choices = [{ key: 'stay', label: '继续玩' }];
  if (next) {
    choices.push({ key: 'again', label: '再来一局' }, { key: 'next', label: '下一关', variant: 'primary' });
  } else {
    choices.push({ key: 'again', label: '再来一局', variant: 'primary' });
  }
  return { title: '通关', message, note, choices, nextLevelKey: next?.key ?? null };
}
