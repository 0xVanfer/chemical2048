/**
 * The board of a cleared level, drawn inside the clear report.
 *
 * A finite level is the one place a round has an outcome, and an outcome invites a comparison: the
 * report says what the round cost, and the board says what that cost is worth against everyone else
 * who has built the same sugar. They belong on the same screen, because a player who has just cleared
 * a level is deciding whether to play it again, and "how far off the best time am I" is part of that
 * decision rather than a detour through the menu.
 *
 * The block is deliberately small: the five best results, this machine's own standing, and the
 * sentence that says how the two are ordered. The full board — its paging, its monthly window and the
 * notes about what it cannot prove — stays on the leaderboard page, because a dialog is a decision
 * and not a place to read a table to the end.
 *
 * Nothing here can break the round. The level may not be one of the built in boards, the service may
 * be unreachable, and the read may fail; each of those gets its own sentence rather than an empty box,
 * and the result is already recorded on this machine either way.
 */

import { boardOf } from '../core/leaderboard/index.js?v=397e164ad6';
import { el } from './dom.js?v=a514e99e58';
import { localResultOf } from './leaderboard-client.js?v=c53eb69a41';
import { boardTable, ownStrip } from './pages/leaderboard-panels.js?v=3f02be585a';

/** Best results the report shows before it says where the rest are. */
export const REPORT_ROWS = 5;

/**
 * Create the board block of a clear report.
 *
 * @param {object} input Block input.
 * @param {object|null} input.client Leaderboard client, or null when there is none.
 * @param {string} input.presetKey Preset key of the level that was cleared.
 * @returns {{ element: HTMLElement|null, load: () => Promise<void> }} Block; the element is null when
 *   the level has no board, and the caller then draws nothing.
 */
export function createClearBoard(input) {
  const board = boardOf('level', input.presetKey);
  const host = el('div.clear-board');
  if (!board) return { element: null, load: async () => {} };

  /**
   * Draw one state of the block.
   *
   * @param {object} state State to draw.
   * @param {'loading'|'ready'|'error'} state.kind Kind of state.
   * @param {object} [state.data] Board response.
   * @param {string} [state.error] Failure description.
   * @returns {void}
   */
  function draw(state) {
    const children = [el('div.clear-board-head', {
      children: [
        el('span.label', { text: '这一关的榜单' }),
        // The rule is stated where the numbers are, for the same reason the leaderboard page states
        // it: a ratio and a step count with no order attached are two numbers, not a ranking.
        el('span.clear-board-rule', { text: `${board.name}；浪费越少越靠前，浪费一样再比步数` }),
      ],
    })];

    if (state.kind === 'loading') {
      children.push(el('div.lb-loading', { text: '正在读取榜单……' }));
    } else if (state.kind === 'error') {
      children.push(el('div.lb-error', {
        children: [
          el('strong', { text: '读不到榜单' }),
          el('span', { text: state.error ?? '榜单读取失败' }),
          el('span.lb-error-note', { text: '这一局的成绩已经记在本机，下次进入主页时会再试一次上传。' }),
        ],
      }));
    } else {
      const rows = Array.isArray(state.data?.rows) ? state.data.rows : [];
      const shown = rows.slice(0, REPORT_ROWS);
      // An empty board inside a clear report is not the leaderboard page's "play a round and upload":
      // the round was just played. What it means here is that nothing has landed on this board yet,
      // and the strip below says what happened to this machine's own result.
      if (rows.length === 0) {
        children.push(el('div.lb-empty', { text: '这一关的榜单上还没有成绩。' }));
      } else {
        children.push(boardTable({ board: 'level', data: { ...state.data, rows: shown } }));
      }
      if (rows.length > REPORT_ROWS) {
        children.push(el('p.hint', { text: `榜上共 ${state.data.total} 人，这里显示前 ${REPORT_ROWS} 名。` }));
      }
      children.push(ownStrip({ board: 'level', data: state.data, local: localResultOf(board) }));
    }
    host.replaceChildren(...children);
  }

  /**
   * Read the board and draw it.
   *
   * The upload is what makes this machine's own row exist on the board, so the caller runs the upload
   * first and this read after it. A read that happens before the upload answers a board this player is
   * not on yet, which reads as "your result was not accepted".
   *
   * @returns {Promise<void>} Resolves when the block was drawn.
   */
  async function load() {
    if (!input.client) {
      draw({ kind: 'error', error: '这一份构建没有接上榜单服务' });
      return;
    }
    draw({ kind: 'loading' });
    const response = await input.client.fetchBoard({ board: 'level', key: board.key });
    if (!response?.ok) {
      draw({ kind: 'error', error: response?.error });
      return;
    }
    draw({ kind: 'ready', data: response.data });
  }

  draw({ kind: 'loading' });
  return { element: host, load };
}
