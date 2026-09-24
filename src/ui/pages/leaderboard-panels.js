/**
 * Building blocks of the leaderboard page.
 *
 * Everything here is a pure function of what it is given: a table of rows, a strip saying where this
 * machine stands, the notes that explain what the board does and does not claim, and the panel that
 * lists this machine's own results. Splitting them out of the page keeps the page about state and
 * requests, and it makes each block readable on its own — the notes in particular are the place where
 * the board's honesty is stated, and they are worth being able to read in one screen.
 */

import { formatWasteRatio } from '../../core/leaderboard/index.js?v=397e164ad6';
import { el } from '../dom.js?v=a514e99e58';

/** Month names are not used: a date is shown in the year-month-day order the rest of the page uses. */
const MONTH_DAY_WIDTH = 2;

/**
 * Format a timestamp as a date.
 *
 * @param {number} stamp Timestamp in milliseconds.
 * @returns {string} Text such as "2026-09-23".
 */
export function formatDate(stamp) {
  const value = Number(stamp);
  if (!Number.isFinite(value) || value <= 0) return '—';
  const date = new Date(value);
  const month = String(date.getMonth() + 1).padStart(MONTH_DAY_WIDTH, '0');
  const day = String(date.getDate()).padStart(MONTH_DAY_WIDTH, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Describe a result as the two numbers behind its ratio.
 *
 * The ratio is what the board ranks, but a reader who wonders why two rows tie needs the counts, and
 * showing them is also the quickest way to see that the ratio is really a fraction of the whole round.
 * The two counts are passed on their own because the two places that show a detail read them off
 * differently shaped records: a wire row carries `wastedAtoms` and `totalAtoms`, while a record kept
 * on this machine carries `wasted` and `total`.
 *
 * @param {number} wasted Atoms that disappeared with a tile.
 * @param {number} total Atoms the round placed in total.
 * @returns {string} Text such as "4 / 72".
 */
function wasteDetail(wasted, total) {
  const left = Math.max(0, Math.trunc(Number(wasted) || 0));
  const right = Math.max(0, Math.trunc(Number(total) || 0));
  return `${left} / ${right}`;
}

/**
 * Build the header row of a board table.
 *
 * @param {string} board Board kind.
 * @returns {HTMLElement} Table row.
 */
function headerRow(board) {
  const labels = board === 'overall'
    ? ['名次', '玩家', '已通关', '平均浪费', '步数合计']
    : board === 'endless'
      ? ['名次', '玩家', '浪费率', '达标深度', '步数', '达成日期']
      : ['名次', '玩家', '浪费率', '步数', '达成日期'];
  return el('tr', { children: labels.map((label) => el('th', { text: label })) });
}

/**
 * Build one body row of a board table.
 *
 * @param {string} board Board kind.
 * @param {object} row Wire row.
 * @returns {HTMLElement} Table row.
 */
function bodyRow(board, row) {
  const rank = el('td.num', { text: String(row.rank ?? '') });
  const name = el('td.lb-name', { text: String(row.name ?? '') });
  if (board === 'overall') {
    return el('tr', {
      children: [
        rank,
        name,
        el('td.num', { text: String(row.cleared ?? 0) }),
        el('td.num', { text: formatWasteRatio(row.averageWastePpm) }),
        el('td.num', { text: String(row.steps ?? 0) }),
      ],
    });
  }
  const cells = [
    rank,
    name,
    el('td.num', {
      children: [
        el('strong', { text: formatWasteRatio(row.wastePpm) }),
        el('span.lb-detail', { text: wasteDetail(row.wastedAtoms, row.totalAtoms) }),
      ],
    }),
  ];
  if (board === 'endless') cells.push(el('td.num', { text: `第 ${row.familyX ?? 0} 级` }));
  cells.push(el('td.num', { text: String(row.steps ?? 0) }));
  cells.push(el('td.date', { text: formatDate(row.achievedAt) }));
  return el('tr', { children: cells });
}

/**
 * Build the table of one board.
 *
 * @param {object} input Input.
 * @param {string} input.board Board kind.
 * @param {object} input.data Board response.
 * @returns {HTMLElement} Table block.
 */
export function boardTable(input) {
  const rows = Array.isArray(input.data?.rows) ? input.data.rows : [];
  if (rows.length === 0) {
    return el('div.lb-empty', {
      text: input.data?.total === 0
        ? '这一榜还没有成绩。玩一局并上传，就会出现在这里。'
        : '这一页没有内容。',
    });
  }
  return el('div.lb-table-wrap', {
    children: [
      el('table.grid.lb-table', {
        children: [
          el('thead', { children: [headerRow(input.board)] }),
          el('tbody', { children: rows.map((row) => bodyRow(input.board, row)) }),
        ],
      }),
    ],
  });
}

/**
 * Build the strip that says where this machine stands.
 *
 * @param {object} input Input.
 * @param {string} input.board Board kind.
 * @param {object} input.data Board response.
 * @param {object|null} input.local Local result of this board, if any.
 * @returns {HTMLElement} Strip.
 */
export function ownStrip(input) {
  const own = input.data?.own ?? null;
  const children = [el('span.lb-own-label', { text: '我的名次' })];
  if (own) {
    children.push(el('strong', { text: `第 ${own.rank} 名` }));
    children.push(el('span.lb-own-meta', {
      text: input.board === 'overall'
        ? `已通关 ${own.cleared} 关 · 平均浪费 ${formatWasteRatio(own.averageWastePpm)} · 共 ${own.steps} 步`
        : `浪费 ${formatWasteRatio(own.wastePpm)} · ${own.steps} 步`,
    }));
  } else if (input.local) {
    children.push(el('strong', { text: '未上榜' }));
    children.push(el('span.lb-own-meta', { text: '本机有成绩但还没上传成功，或本机数据被清除后换了身份。' }));
  } else {
    children.push(el('strong', { text: '还没有成绩' }));
    children.push(el('span.lb-own-meta', { text: '玩一局并通关（无尽玩法要先达标），成绩就会写在本机并上传。' }));
  }
  const total = Number(input.data?.total ?? 0);
  children.push(el('span.lb-own-total', { text: `榜上共 ${total} 人` }));
  return el('div.lb-own', { children });
}

/**
 * Build the notes that explain what the board claims.
 *
 * These are not decoration. The board cannot prove that a result was played, it admits only built in
 * configurations, and the identity that uploads is a token in this browser. Every one of those is
 * something a reader would otherwise have to infer from a number that disagrees with their own.
 *
 * @param {object} input Input.
 * @param {string} input.board Board kind.
 * @param {object|null} input.spec Board entry from the whitelist.
 * @returns {HTMLElement} Notes block.
 */
export function boardNotes(input) {
  const notes = [
    '排名只看浪费：一局里消失的原子，占这一局出现过的全部原子的比例，越小越靠前；浪费率相同再看步数，两个数完全一样才并列。',
    '剩余原料不算浪费：没被取出来用掉的原子还在库存里，省着用是优点。',
    '只有内置关卡与内置预设的成绩能上榜：改过的配置、UGC 与导入的配置 ID 描述的是另一局游戏。',
    '榜单是社区榜：服务端只能校验成绩的形状与它声称的来源配置，无法证明这一局真的被玩过，也不作为仲裁。',
    '成绩以本机名义上传，没有账号也没有密码。清除本机数据、换浏览器或换设备都等于换一个身份，已经上传的成绩无法认领回来。',
  ];
  if (input.board === 'endless' && input.spec) {
    notes.unshift(
      `无尽榜只收录合成到第 ${input.spec.thresholdX} 级糖（${input.spec.thresholdFormula}）及以上的成绩：`
      + '达标的那一段（从开局到首次达标）才算一局的成绩，深度本身不参与排名，做多深都一样。',
    );
  }
  return el('section.lb-notes', {
    children: [
      el('span.label', { text: '这一榜怎么算' }),
      el('ul', { children: notes.map((note) => el('li', { text: note })) }),
    ],
  });
}

/**
 * Build one row of this machine's own results.
 *
 * @param {object} input Input.
 * @param {object} input.record Local record.
 * @param {object|null} input.entry Server side row for the same board, when it was uploaded.
 * @param {string} input.kind Board kind.
 * @param {string} input.name Board name.
 * @returns {HTMLElement} Table row.
 */
function mineRow(input) {
  const record = input.record;
  const standing = input.entry?.rank ? `第 ${input.entry.rank} 名 / ${input.entry.total} 人` : '未上传或未上榜';
  const depth = input.kind === 'endless' ? `第 ${record.familyX} 级 · ` : '';
  return el('tr', {
    children: [
      el('td.lb-name', { text: input.name }),
      el('td.num', { text: `${formatWasteRatio(record.wastePpm)}（${wasteDetail(record.wasted, record.total)}）` }),
      el('td.num', { text: `${depth}${record.steps} 步` }),
      el('td.date', { text: formatDate(Date.parse(record.clearedAt ?? record.achievedAt ?? '')) }),
      el('td.lb-state', { text: standing }),
    ],
  });
}

/**
 * Build the panel listing this machine's own results.
 *
 * @param {object} input Input.
 * @param {object} input.levels Local level records.
 * @param {object} input.endless Local endless records.
 * @param {Array<object>} input.levelBoards Level board entries.
 * @param {Array<object>} input.endlessBoards Endless board entries.
 * @param {object|null} input.mine Server response for this machine, when it could be read.
 * @returns {HTMLElement} Panel.
 */
export function minePanel(input) {
  const levelRows = input.levelBoards
    .filter((board) => input.levels[board.key])
    .map((board) => mineRow({
      record: input.levels[board.key],
      entry: input.mine?.levels?.find((row) => row.key === board.key) ?? null,
      kind: 'level',
      name: board.name,
    }));
  const endlessRows = input.endlessBoards
    .filter((board) => input.endless[board.key])
    .map((board) => mineRow({
      record: input.endless[board.key],
      entry: input.mine?.endless?.find((row) => row.key === board.key) ?? null,
      kind: 'endless',
      name: board.name,
    }));

  const blocks = [];
  blocks.push(el('span.label', { text: '本机成绩' }));
  if (levelRows.length === 0 && endlessRows.length === 0) {
    blocks.push(el('div.lb-empty', { text: '这一台机器上还没有成绩。通关一关，或让无尽的一局达标。' }));
  } else {
    blocks.push(el('div.lb-table-wrap', {
      children: [
        el('table.grid.lb-table', {
          children: [
            el('thead', {
              children: [el('tr', {
                // One label per cell the rows carry: the last column is where the result stands on
                // the board it belongs to, which is null for a result that was never uploaded.
                children: ['关卡 / 预设', '浪费率', '步数', '达成日期', '名次'].map((label) => el('th', { text: label })),
              })],
            }),
            el('tbody', { children: [...levelRows, ...endlessRows] }),
          ],
        }),
      ],
    }));
  }
  return blocks;
}
