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
import { readIdentity, STORAGE_KEYS, writeIdentity } from '../../src/ui/storage.js';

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
