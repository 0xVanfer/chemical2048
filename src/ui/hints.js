/**
 * Interaction hints.
 *
 * Some of what this interface can do is not visible on the surface: nothing about a tile says that a
 * double click opens the chemistry of the substance it holds, which is the whole reason the lessons
 * are in the game. The hint for that is therefore shown as a notice rather than left to be found.
 *
 * A notice is not an interruption: it carries its own switch-off box, so a player who already knows
 * can put it away for good, and it is offered at most once per visit. Opening a lesson also puts it
 * away, because being told about something you are already doing is noise.
 *
 * What was switched off is an interface preference, kept apart from the configuration: it is not a
 * rule of the game, it must not change the configuration ID, and it says nothing about which
 * substance exists.
 */

import { noticeDialog } from './dialog.js?v=f46bcb6a7b';
import { el } from './dom.js?v=a514e99e58';
import { readPrefs, writePref } from './storage.js?v=40a6865ed7';

/** Preference key of the hint about the tile lessons. */
export const TILE_LESSON_HINT = 'tileLesson';

/** Value a hint is set to once the player has switched it off. */
const DISMISSED = 'dismissed';

/**
 * Content of the hint about the tile lessons.
 *
 * @returns {{title: string, message: string, dismissLabel: string}} Hint text.
 */
export function tileLessonHint() {
  return {
    title: '双击方块，查看物质信息',
    message: '双击棋盘上的方块（手机上是连续轻点两下），就能查看这个物质的化学信息：'
      + '它是什么、结构要点，以及真实世界里怎么得到它。',
    dismissLabel: '不再提示',
  };
}

/**
 * Whether a hint has been switched off on this machine.
 *
 * @param {string} [key] Hint key.
 * @returns {boolean} True when the player asked not to see it again.
 */
export function hintDismissed(key = TILE_LESSON_HINT) {
  return readPrefs()[key] === DISMISSED;
}

/**
 * Switch a hint off for good.
 *
 * @param {string} [key] Hint key.
 * @returns {boolean} True when the preference was written.
 */
export function dismissHint(key = TILE_LESSON_HINT) {
  if (hintDismissed(key)) return false;
  return writePref(key, DISMISSED);
}

/**
 * Offer the hint about the tile lessons, unless it has been switched off.
 *
 * The caller decides when to offer it — once per visit, at the moment a round is entered — so the
 * function itself only asks whether the player still wants it.
 *
 * @param {string} [key] Hint key.
 * @returns {Promise<boolean>} True when the notice was shown.
 */
export async function showHint(key = TILE_LESSON_HINT) {
  if (hintDismissed(key)) return false;
  const hint = tileLessonHint();
  const answer = await noticeDialog({
    title: hint.title,
    body: [el('p.hint', { text: hint.message })],
    dismissLabel: hint.dismissLabel,
  });
  if (answer.dismissed) dismissHint(key);
  return true;
}
