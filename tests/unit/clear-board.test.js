/**
 * Clear report board tests.
 *
 * The block that shows a level's board inside the clear report is the one place a result is compared
 * the moment it is made. What it must never do is pretend: an unreachable service, an empty board and
 * a level that is not one of the built in boards are three different answers, and each of them has to
 * say what it is. These cases drive the block with a stub client, which is the only way to reach the
 * failing states deterministically.
 */

import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

import { installDomShim } from '../support/dom-shim.js';
import { writeLevelRecord } from '../../src/ui/storage.js';
import { createClearBoard, REPORT_ROWS } from '../../src/ui/clear-board.js';

let environment = null;

beforeEach(() => {
  environment?.restore();
  environment = installDomShim();
  // A clear report is drawn after the round has been recorded, so this machine always has a result for
  // the level by the time the block is built. Storing one here is what makes the cases below read the
  // same state the game does.
  writeLevelRecord('finite01', {
    steps: 12,
    wasted: 1,
    total: 72,
    configId: 'CHO-5-clear-board',
    clearedAt: '2026-09-24T00:00:00.000Z',
  });
});

after(() => {
  environment?.restore();
});

/**
 * Build a board response with a given number of rows.
 *
 * @param {number} count Row count.
 * @returns {object} Board response.
 */
function boardWith(count) {
  const rows = Array.from({ length: count }, (_, position) => ({
    rank: position + 1,
    name: `玩家${position + 1}`,
    wastePpm: 1000 * (position + 1),
    wastedAtoms: position + 1,
    totalAtoms: 72,
    steps: 10 + position,
    achievedAt: Date.UTC(2026, 8, 24),
  }));
  return { board: 'level', key: 'finite01', name: '有限·二碳·五步全合', version: '0001', rows, total: count, page: 1, pageCount: 1, pageSize: 50, own: rows[1] ?? null };
}

/**
 * Build a stub leaderboard client.
 *
 * @param {object} answer Response to answer with.
 * @param {object[]} [queries] Collector of the queries asked.
 * @returns {object} Client.
 */
function stubClient(answer, queries = []) {
  return {
    async fetchBoard(query) {
      queries.push(query);
      return answer;
    },
  };
}

test('关卡不在榜单白名单里时不出这一块', async () => {
  // A hand written configuration has no board to compare against, so the report must not promise one.
  const block = createClearBoard({ client: stubClient({ ok: true, data: boardWith(1) }), presetKey: 'custom' });
  assert.equal(block.element, null, '没有榜单的关卡不得画出空的榜单块');
  await block.load();
});

test('读到的榜单只画前几名，并说明其余在哪里', async () => {
  const queries = [];
  const block = createClearBoard({
    client: stubClient({ ok: true, data: boardWith(REPORT_ROWS + 2) }, queries),
    presetKey: 'finite01',
  });
  assert.match(block.element.collectText(), /正在读取榜单/, '读取期间要说明正在读');
  await block.load();
  await block.load();

  const text = block.element.collectText();
  assert.match(text, /这一关的榜单/, '要说明这一块是什么');
  assert.match(text, /浪费越少越靠前，浪费一样再比步数/, '要说明排名依据');
  assert.match(text, /有限·二碳·五步全合/, '要说明是哪一关的榜单');
  assert.match(text, /玩家1/, '榜上的成绩要画出来');
  assert.match(text, new RegExp(`玩家${REPORT_ROWS}`), '前几名都要在');
  assert.equal(
    new RegExp(`玩家${REPORT_ROWS + 1}`).test(text),
    false,
    `只画前 ${REPORT_ROWS} 名，更靠后的不在结算里`,
  );
  assert.match(text, new RegExp(`榜上共 ${REPORT_ROWS + 2} 人`), '要说明榜上一共多少人');
  assert.match(text, /我的名次/, '要给出自己的名次');
  assert.match(text, /第 2 名/, '自己的名次要读出来');
  assert.deepEqual(queries.at(-1), { board: 'level', key: 'finite01' }, '必须读这一关的榜');
});

test('空榜与服务读不到时各自说明', async () => {
  const empty = createClearBoard({ client: stubClient({ ok: true, data: boardWith(0) }), presetKey: 'finite01' });
  await empty.load();
  const emptyText = empty.element.collectText();
  assert.match(emptyText, /这一关的榜单上还没有成绩/, '空榜要说清还没有成绩');
  // This machine's own result exists and was not accepted by the board, and saying so is the whole
  // point of the strip: "not on the board" and "no result" are different states.
  assert.match(emptyText, /未上榜/, '自己的成绩没法上榜时要说清');

  const failed = createClearBoard({
    client: stubClient({ ok: false, error: '连不上榜单服务：网络错误' }),
    presetKey: 'finite01',
  });
  await failed.load();
  const text = failed.element.collectText();
  assert.match(text, /读不到榜单/, '读不到时要说明');
  assert.match(text, /连不上榜单服务/, '要带上失败的原因');
  // The result is not lost: it is recorded locally and the next visit to the menu retries the upload.
  assert.match(text, /已经记在本机/, '要说清成绩没有丢');
});

test('没有接上榜单服务时说明这一点，而不是一直转圈', async () => {
  const block = createClearBoard({ client: null, presetKey: 'finite01' });
  await block.load();
  assert.match(block.element.collectText(), /没有接上榜单服务/, '没有服务时要说清');
});
