/**
 * Leaderboard service tests.
 *
 * The service is exercised through its real entry point — the Worker's `fetch` — against the
 * in-memory store, so what runs here is the routing, the authentication, the rules and the reading,
 * missing only the database driver. The store is injected rather than created per request, which is
 * what makes a sequence of calls describe one player's history.
 */

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import worker from '../../worker/index.js';
import { createMemoryStore } from '../../worker/store/memory.js';
import { boardOf } from '../../src/core/leaderboard/index.js';

const TOKEN_A = 'a'.repeat(64);
const TOKEN_B = 'b'.repeat(64);
const NOW = 1790000000000;

let store = null;

beforeEach(() => {
  store = createMemoryStore();
});

/**
 * Send one request to the service.
 *
 * @param {string} path Path under /api.
 * @param {object} [options] Request options.
 * @param {string} [options.method] Method.
 * @param {object} [options.body] JSON body.
 * @param {string|null} [options.token] Identity token.
 * @param {object} [options.settings] Store settings used for this call.
 * @param {object} [options.env] Environment override.
 * @returns {Promise<{status: number, body: object}>} Response.
 */
async function call(path, options = {}) {
  const headers = {};
  if (options.token !== null) headers.authorization = `Bearer ${options.token ?? TOKEN_A}`;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const request = new Request(`https://example.com/api${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const env = options.env ?? { LEADERBOARD_STORE: options.store ?? store };
  const response = await worker.fetch(request, env);
  return { status: response.status, body: await response.json() };
}

/**
 * Register one player.
 *
 * @param {string} name Display name.
 * @param {string} token Identity token.
 * @returns {Promise<object>} Response.
 */
async function register(name, token = TOKEN_A) {
  return call('/identity', { method: 'POST', body: { name }, token });
}

/**
 * Build a level result.
 *
 * @param {string} key Level key.
 * @param {object} [patch] Overrides.
 * @returns {object} Result.
 */
function levelResult(key, patch = {}) {
  return {
    key,
    configId: boardOf('level', key)?.configId ?? 'CHO-5-unknown',
    wasted: 4,
    total: 72,
    steps: 14,
    achievedAt: NOW,
    ...patch,
  };
}

test('登记建立身份，再次登记改名', async () => {
  const created = await register('甲甲');
  assert.equal(created.status, 201);
  assert.equal(created.body.name, '甲甲');
  assert.equal(created.body.registered, true);

  const renamed = await register('乙乙');
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.name, '乙乙');

  // The same token is the same player: no second subject is created.
  assert.equal(store.countSubjects(), 1);
});

test('名字不合法时用与令牌绑定的兜底名字', async () => {
  const created = await register('x');
  assert.equal(created.status, 201);
  assert.match(created.body.name, /^玩家 [0-9a-f]{4}$/);
  const again = await register('x');
  assert.equal(again.body.name, created.body.name, '兜底名字必须稳定');
});

test('登记必须带令牌', async () => {
  const response = await call('/identity', { method: 'POST', body: { name: '甲甲' }, token: null });
  assert.equal(response.status, 401);
});

test('上传接受更好的成绩，忽略更差的，不改动摇摆的成绩', async () => {
  await register('甲甲');
  const first = await call('/progress', { method: 'POST', body: { levels: [levelResult('finite03')] } });
  assert.equal(first.body.levels[0].status, 'accepted');
  assert.deepEqual(first.body.summary, { accepted: 1, ignored: 0, rejected: 0 });

  const worse = await call('/progress', {
    method: 'POST',
    body: { levels: [levelResult('finite03', { wasted: 9, steps: 12 })] },
  });
  assert.equal(worse.body.levels[0].status, 'ignored');

  const better = await call('/progress', {
    method: 'POST',
    body: { levels: [levelResult('finite03', { wasted: 1, steps: 30 })] },
  });
  assert.equal(better.body.levels[0].status, 'accepted');

  // Re-sending the batch changes nothing: uploading is idempotent.
  const again = await call('/progress', {
    method: 'POST',
    body: { levels: [levelResult('finite03', { wasted: 1, steps: 30 })] },
  });
  assert.equal(again.body.levels[0].status, 'ignored');
});

test('上传逐条给结果，一条不行不影响其它条目', async () => {
  await register('甲甲');
  const response = await call('/progress', {
    method: 'POST',
    body: {
      levels: [
        levelResult('finite03'),
        levelResult('finite03', { configId: 'CHO-5-something-else' }),
        levelResult('nope'),
        levelResult('finite04', { achievedAt: Date.now() + 7200000 }),
      ],
    },
  });
  assert.deepEqual(response.body.levels.map((row) => row.status), ['accepted', 'rejected', 'rejected', 'rejected']);
  assert.deepEqual(response.body.levels.map((row) => row.code), [null, 'config-mismatch', 'unknown-level', 'implausible']);
  assert.deepEqual(response.body.summary, { accepted: 1, ignored: 0, rejected: 3 });
  // The rejected rows say why, in words a player can read.
  assert.match(response.body.levels[1].reason, /配置 ID/);
});

test('无尽成绩要够深才收', async () => {
  await register('甲甲');
  const endless = boardOf('endless', 'standard');
  const shallow = await call('/progress', {
    method: 'POST',
    body: {
      endless: [{ key: 'standard', configId: endless.configId, familyX: 12, wasted: 9, total: 210, steps: 96, achievedAt: NOW }],
    },
  });
  assert.equal(shallow.body.endless[0].status, 'rejected');
  assert.equal(shallow.body.endless[0].code, 'below-threshold');
  assert.match(shallow.body.endless[0].reason, /48/);

  const deep = await call('/progress', {
    method: 'POST',
    body: {
      endless: [{ key: 'standard', configId: endless.configId, familyX: 48, wasted: 9, total: 210, steps: 96, achievedAt: NOW }],
    },
  });
  assert.equal(deep.body.endless[0].status, 'accepted');
});

test('一次上传的条数与空批次都有上限和默认行为', async () => {
  await register('甲甲');
  const empty = await call('/progress', { method: 'POST', body: {} });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.summary, { accepted: 0, ignored: 0, rejected: 0 });

  const many = await call('/progress', {
    method: 'POST',
    body: { levels: Array.from({ length: 101 }, () => levelResult('finite03')) },
  });
  assert.equal(many.status, 400);
  assert.match(many.body.error, /100/);
});

test('上传与我的成绩都需要令牌', async () => {
  const upload = await call('/progress', { method: 'POST', body: { levels: [] }, token: null });
  assert.equal(upload.status, 401);
  const mine = await call('/progress/mine', { token: null });
  assert.equal(mine.status, 401);
  const unknown = await call('/progress/mine', { token: 'c'.repeat(64) });
  assert.equal(unknown.status, 401, '没有登记过的令牌不是身份');
});

test('关卡榜按浪费率排名，并列共享名次', async () => {
  await register('甲甲', TOKEN_A);
  await register('乙乙', TOKEN_B);
  await call('/progress', { method: 'POST', body: { levels: [levelResult('finite03', { wasted: 2, steps: 20 })] } });
  await call('/progress', {
    method: 'POST',
    body: { levels: [levelResult('finite03', { wasted: 2, steps: 20 })] },
    token: TOKEN_B,
  });
  await call('/progress', {
    method: 'POST',
    body: { levels: [levelResult('finite03', { wasted: 0, steps: 40 })] },
    token: TOKEN_B,
  });

  const board = await call('/leaderboard?board=level&key=finite03', { token: TOKEN_A });
  assert.equal(board.status, 200);
  assert.equal(board.body.total, 2, '一名玩家一行');
  assert.deepEqual(board.body.rows.map((row) => row.rank), [1, 2]);
  assert.equal(board.body.rows[0].wastedAtoms, 0);
  assert.equal(board.body.own.rank, 2, '自己不在榜首也要看到名次');
  assert.equal(board.body.rows[0].name, '乙乙');
});

test('榜单分页稳定且认得出自己', async () => {
  const small = createMemoryStore({ settings: { pageSize: '2' } });
  const players = [
    { token: TOKEN_A, name: '甲甲', wasted: 3 },
    { token: TOKEN_B, name: '乙乙', wasted: 2 },
    { token: 'c'.repeat(64), name: '丙丙', wasted: 1 },
  ];
  for (const player of players) {
    await call('/identity', { method: 'POST', body: { name: player.name }, token: player.token, store: small });
    await call('/progress', {
      method: 'POST',
      body: { levels: [levelResult('finite03', { wasted: player.wasted, steps: 10 })] },
      token: player.token,
      store: small,
    });
  }

  const firstPage = await call('/leaderboard?board=level&key=finite03&page=1', { store: small });
  assert.equal(firstPage.body.pageSize, 2);
  assert.equal(firstPage.body.pageCount, 2);
  assert.equal(firstPage.body.rows.length, 2);
  const secondPage = await call('/leaderboard?board=level&key=finite03&page=2', { store: small });
  assert.equal(secondPage.body.rows.length, 1);
  const seen = new Set([...firstPage.body.rows, ...secondPage.body.rows].map((row) => row.name));
  assert.equal(seen.size, 3, '翻页不得重复或漏掉任何一行');
  assert.equal(firstPage.body.rows[0].name, '丙丙', '浪费最少者在第一页');

  const beyond = await call('/leaderboard?board=level&key=finite03&page=99', { store: small });
  assert.equal(beyond.body.page, 2, '超出范围的页码落在最后一页');
  // A player who is not on the page that was read is still told where they stand.
  assert.equal(firstPage.body.own.rank, 3);
});

test('榜期按达成时间过滤', async () => {
  await register('甲甲');
  await call('/progress', {
    method: 'POST',
    body: { levels: [levelResult('finite03', { achievedAt: Date.UTC(2026, 8, 10) })] },
  });
  const september = await call('/leaderboard?board=level&key=finite03&window=2026-09');
  assert.equal(september.body.total, 1);
  const august = await call('/leaderboard?board=level&key=finite03&window=2026-08');
  assert.equal(august.body.total, 0);
  const all = await call('/leaderboard?board=level&key=finite03&window=all');
  assert.equal(all.body.total, 1);

  const broken = await call('/leaderboard?board=level&key=finite03&window=2026-13');
  assert.equal(broken.status, 400);
  const nonsense = await call('/leaderboard?board=level&key=finite03&window=yesterday');
  assert.equal(nonsense.status, 400);
});

test('总榜把已通关数与平均浪费放在一起', async () => {
  await register('甲甲', TOKEN_A);
  await register('乙乙', TOKEN_B);
  await call('/progress', {
    method: 'POST',
    body: { levels: [levelResult('finite03', { wasted: 0, total: 72 }), levelResult('finite04', { wasted: 0, total: 72 })] },
  });
  await call('/progress', {
    method: 'POST',
    body: { levels: [levelResult('finite03', { wasted: 36, total: 72 })] },
    token: TOKEN_B,
  });

  const board = await call('/leaderboard?board=overall', { token: null });
  assert.equal(board.body.total, 2);
  assert.equal(board.body.rows[0].name, '甲甲', '通关更多者靠前');
  assert.equal(board.body.rows[0].cleared, 2);
  assert.equal(board.body.rows[0].averageWastePpm, 0);
  assert.equal(board.body.rows[1].cleared, 1);
  assert.equal(board.body.rows[1].averageWastePpm, 500000);
  assert.equal(board.body.own, null, '没带令牌看不到自己的名次');
  const withToken = await call('/leaderboard?board=overall', { token: TOKEN_B });
  assert.equal(withToken.body.own.rank, 2);
});

test('内部错误只回一句说明，不把数据库细节交给页面', async () => {
  // A missing migration reaches this point as `D1_ERROR: no such table: …`, and the leaderboard page
  // draws the error string it is handed — so that sentence would be published to every player.
  const broken = {
    readSetting: () => {
      throw new Error('D1_ERROR: no such table: settings');
    },
  };
  const original = console.error;
  console.error = () => {};
  try {
    const response = await call('/leaderboard?board=level', { token: null, env: { LEADERBOARD_STORE: broken } });
    assert.equal(response.status, 500);
    assert.equal(response.body.error, '榜单服务内部错误', '对外只给一句说明');
    assert.equal(
      /D1_ERROR|no such table/.test(JSON.stringify(response.body)),
      false,
      '数据库与语句细节不得回给页面',
    );
  } finally {
    console.error = original;
  }
});

test('身份数量达上限时不再登记新身份，已有身份不受影响', async () => {
  // Registering is the only call that creates a row out of nothing and the only one an anonymous
  // caller can repeat without limit, so it is the one call with a ceiling.
  const limited = createMemoryStore();
  await limited.writeSetting('maxSubjects', '1');
  const env = { LEADERBOARD_STORE: limited };

  const first = await call('/identity', { method: 'POST', body: { name: '甲甲' }, token: TOKEN_A, env });
  assert.equal(first.status, 201, '上限之内正常登记');
  const second = await call('/identity', { method: 'POST', body: { name: '乙乙' }, token: TOKEN_B, env });
  assert.equal(second.status, 503, '到达上限后拒绝新的身份');
  assert.match(second.body.error, /上限/, '要说明原因，而不是给一个看不懂的失败');

  // A machine that already has an identity is not affected: renaming touches a row that exists.
  const renamed = await call('/identity', { method: 'POST', body: { name: '甲二' }, token: TOKEN_A, env });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.name, '甲二');
});

test('无令牌读榜单复用缓存，带令牌的请求不共享缓存', async () => {
  const entries = new Map();
  const cache = {
    match: async (key) => entries.get(key.url)?.clone(),
    put: async (key, response) => {
      entries.set(key.url, response.clone());
    },
  };
  const counting = createMemoryStore();
  let reads = 0;
  const selectOverallRows = counting.selectOverallRows.bind(counting);
  counting.selectOverallRows = (...args) => {
    reads += 1;
    return selectOverallRows(...args);
  };
  const env = { LEADERBOARD_STORE: counting, BOARD_CACHE: cache };
  await call('/identity', { method: 'POST', body: { name: '甲甲' }, token: TOKEN_A, env });

  const first = await call('/leaderboard?board=overall&window=all', { token: null, env });
  const second = await call('/leaderboard?board=overall&window=all', { token: null, env });
  assert.equal(first.status, 200);
  assert.equal(reads, 1, '第二次无令牌读取应当命中缓存，不再打数据库');
  assert.deepEqual(second.body.rows, first.body.rows, '命中缓存时答案必须与第一次相同');

  const withToken = await call('/leaderboard?board=overall&window=all', { env });
  assert.equal(reads, 2, '带令牌的请求带着自己的名次，不能复用别人的缓存');
  assert.ok('own' in withToken.body, '带令牌的应答里必须有自己名次的字段');
});

test('我的成绩带上名次与版本是否还成立', async () => {
  await register('甲甲');
  await call('/progress', { method: 'POST', body: { levels: [levelResult('finite03')] } });
  const mine = await call('/progress/mine');
  assert.equal(mine.status, 200);
  assert.equal(mine.body.name, '甲甲');
  assert.equal(mine.body.levelCount, 20);
  const row = mine.body.levels[0];
  assert.equal(row.key, 'finite03');
  assert.equal(row.current, true);
  assert.equal(row.rank, 1);
  assert.equal(row.total, 1);
  // A stored result of a version that is no longer the current one is still returned, but it is not
  // ranked: it belongs to another board.
  const board = boardOf('level', 'finite04');
  await store.writeLevelResult({
    subjectId: 1,
    levelKey: 'finite04',
    configId: 'CHO-5-old',
    wastePpm: 0,
    wastedAtoms: 0,
    totalAtoms: 72,
    bestSteps: 5,
    achievedAt: NOW,
    updatedAt: NOW,
  });
  const again = await call('/progress/mine');
  const stale = again.body.levels.find((entry) => entry.key === 'finite04');
  assert.equal(stale.current, false);
  assert.equal(stale.rank, null);
  assert.equal(stale.wastedAtoms, 0, '旧版本的成绩仍然可读');
  assert.ok(board.configId.length > 0);
});

test('读榜不需要身份，写才需要', async () => {
  const board = await call('/leaderboard?board=overall', { token: null });
  assert.equal(board.status, 200);
  const mine = await call('/me', { token: null });
  assert.equal(mine.status, 401);
  await register('甲甲');
  const me = await call('/me');
  assert.equal(me.body.name, '甲甲');
});

test('榜单可以整体关闭，未知接口与未知榜都有明确回应', async () => {
  const closed = createMemoryStore({ settings: { boardOpen: 'false' } });
  const blocked = await call('/leaderboard?board=overall', { store: closed });
  assert.equal(blocked.status, 403);
  assert.match(blocked.body.error, /未开放/);

  const unknownBoard = await call('/leaderboard?board=level&key=nope');
  assert.equal(unknownBoard.status, 404);
  const unknownKind = await call('/leaderboard?board=nonsense');
  assert.equal(unknownKind.status, 400);
  const unknownRoute = await call('/nope');
  assert.equal(unknownRoute.status, 404);
});

test('没有数据库绑定时返回 503，而不是假装成功', async () => {
  const response = await call('/leaderboard?board=overall', { env: {} });
  assert.equal(response.status, 503);
  assert.match(response.body.error, /数据库绑定/);
});
