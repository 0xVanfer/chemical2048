/**
 * Leaderboard client tests.
 *
 * The client is what stands between a round and a service that may not be there: it never throws, it
 * never makes the game wait, and every failure is a value the page can draw. Two of those failures
 * have to be told apart — "the service is unreachable" is one thing, and "the service does not know
 * this machine's token yet" is another, because the second has an answer the client can carry out on
 * its own. There is no sign-in to send a player to, so a refusal it can fix must not surface as an
 * error the player cannot act on.
 */

import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

import { installDomShim } from '../support/dom-shim.js';
import { createLeaderboardClient } from '../../src/ui/leaderboard-client.js';
import { readIdentity, readPending, STORAGE_KEYS, writeIdentity, writeLevelRecord } from '../../src/ui/storage.js';

let environment = null;

beforeEach(() => {
  environment?.restore();
  environment = installDomShim();
  // An identity that exists on this machine but has never been uploaded under: the state a browser is
  // in before its first result. The service has never seen it.
  writeIdentity({ token: 'a'.repeat(64), name: '玩家 0000', registeredAt: 0 });
});

after(() => {
  environment?.restore();
});

/**
 * Build a JSON response.
 *
 * @param {object} body Body.
 * @param {number} [status] Status code.
 * @returns {Response} Response.
 */
function answer(body, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

test('服务不认识本机身份时，先登记再问一次', async () => {
  const calls = [];
  const client = createLeaderboardClient({
    fetchImpl: async (url, init = {}) => {
      const target = String(url);
      calls.push(`${init.method ?? 'GET'} ${target.replace('/api', '')}`);
      if (target.endsWith('/progress/mine')) {
        // The first read is refused, because the token has never been registered; after the identity
        // call the same read answers.
        return calls.filter((call) => call.includes('/progress/mine')).length === 1
          ? answer({ error: '身份令牌无效，请重新登记' }, 401)
          : answer({ name: '玩家 0000', registered: true, levels: [], endless: [], overall: null });
      }
      return answer({ name: '玩家 0000', registered: true });
    },
  });

  const response = await client.fetchMine();
  assert.equal(response.ok, true, '登记之后必须能读到本机成绩');
  assert.equal(response.data.registered, true);
  assert.deepEqual(
    calls,
    ['GET /progress/mine', 'POST /identity', 'GET /progress/mine'],
    '一次拒绝之后必须先登记再问一次，而不是把拒绝交给页面',
  );
  assert.equal(readIdentity().registeredAt > 0, true, '登记成功必须记在本机身份上');
});

test('服务真的连不上时把原因交回页面，不做无用的登记', async () => {
  const calls = [];
  const client = createLeaderboardClient({
    fetchImpl: async (url, init = {}) => {
      calls.push(`${init.method ?? 'GET'} ${String(url).replace('/api', '')}`);
      throw new Error('网络不通');
    },
  });

  const response = await client.fetchMine();
  assert.equal(response.ok, false);
  assert.match(response.error, /连不上榜单服务/, '连不上要如实说明');
  assert.deepEqual(calls, ['GET /progress/mine'], '连不上不是身份问题，不得去登记');
});

test('本机还没有身份时，不问服务也能回答', async () => {
  // Nothing has been uploaded from this machine, so there is nothing to ask about and no token to
  // mint for the purpose. The page draws the empty state from this answer.
  environment.window.localStorage.removeItem(STORAGE_KEYS.IDENTITY_KEY);
  const calls = [];
  const client = createLeaderboardClient({
    fetchImpl: async (url, init = {}) => {
      calls.push(`${init.method ?? 'GET'} ${String(url)}`);
      return answer({});
    },
  });

  const response = await client.fetchMine();
  assert.equal(response.ok, true);
  assert.equal(response.data.registered, false, '没有身份时要说清还没登记过');
  assert.deepEqual(calls, [], '没有身份时不该发出任何请求');
});

test('服务接受连接却不返回时，请求按自己的期限放弃', async () => {
  // A service that never answers used to be the invisible failure: the page stayed on its loading
  // line for as long as the tab was open, because nothing ever came back to draw from.
  const client = createLeaderboardClient({
    timeoutMs: 20,
    fetchImpl: () => new Promise(() => {}),
  });

  const started = Date.now();
  const response = await client.fetchMine();
  assert.equal(response.ok, false);
  assert.match(response.error, /没有响应/, '超时要如实说明服务没有响应');
  assert.ok(Date.now() - started < 2000, '请求必须在自己的期限附近返回，而不是一直等下去');
});

test('上传超时会留下待重试标记，成绩不会静默丢失', async () => {
  writeLevelRecord('ethanolaldehyde-easy', {
    steps: 6,
    wasted: 2,
    total: 12,
    configId: 'CHO-5-abc-01234567',
  });
  const client = createLeaderboardClient({
    timeoutMs: 20,
    fetchImpl: () => new Promise(() => {}),
  });

  const response = await client.uploadProgress();
  assert.equal(response.ok, false);
  assert.match(response.error, /没有响应/);
  assert.ok(readPending(), '失败的上传必须留下标记，进入主页时的重试才有依据');
});

test('本地成绩超过一次上限时分批上传，并合并每批的结论', async () => {
  // The whole record set is re-sent on every upload, so a machine that has played a lot would
  // otherwise hand the service a batch it refuses outright — and then never upload anything at all.
  for (let index = 0; index < 120; index += 1) {
    writeLevelRecord(`level-${index}`, {
      steps: 3,
      wasted: 1,
      total: 9,
      configId: 'CHO-5-abc-01234567',
    });
  }
  const batches = [];
  const client = createLeaderboardClient({
    fetchImpl: async (url, init = {}) => {
      if (String(url).endsWith('/identity')) return answer({ name: '玩家 0000', registered: true });
      const body = JSON.parse(init.body);
      const count = body.levels.length + body.endless.length;
      batches.push(count);
      return answer({
        levels: body.levels.map((item) => ({ key: item.key, status: 'accepted' })),
        endless: [],
        summary: { accepted: count, ignored: 0, rejected: 0 },
      });
    },
  });

  const response = await client.uploadProgress();
  assert.equal(response.ok, true);
  assert.deepEqual(batches, [100, 20], '每批不超过服务端上限，且一条都不能落下');
  assert.equal(response.data.summary.accepted, 120, '两批的结论要合并成一次上传的结论');
  assert.equal(response.data.levels.length, 120);
  assert.equal(readPending(), null, '全部成功之后不该留下待重试标记');
});
