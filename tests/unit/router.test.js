/**
 * Router tests.
 *
 * The router is what keeps the game and the settings page from ever being on screen together, so
 * its parsing has to be total: anything that is not a settings route must land on the game, and a
 * section key must survive the round trip through the address bar.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createRouter, parseRoute, routeHash } from '../../src/ui/router.js';

test('空地址与未知地址都落到游戏页', () => {
  for (const hash of ['', '#', '#/', undefined, null, '#/play', '#/nonsense', '#/settings/a/b', '#play']) {
    const route = parseRoute(hash);
    assert.equal(route.name, 'play', `「${hash}」应当落到游戏页`);
    assert.equal(route.section, null);
  }
});

test('设置页与设置分区可以解析', () => {
  assert.deepEqual(parseRoute('#/settings'), { name: 'settings', section: null });
  assert.deepEqual(parseRoute('#/settings/'), { name: 'settings', section: null });
  assert.deepEqual(parseRoute('#/settings/substances'), { name: 'settings', section: 'substances' });
});

test('分区键经过地址编码后可以还原', () => {
  const route = { name: 'settings', section: '物质库 / UGC 内容' };
  const hash = routeHash(route);
  assert.equal(hash.includes(' '), false, `地址中不应出现空格：${hash}`);
  assert.deepEqual(parseRoute(hash), route);
});

test('地址与路由可以互相转换', () => {
  assert.equal(routeHash({ name: 'play' }), '#/play');
  assert.equal(routeHash({ name: 'settings', section: null }), '#/settings');
  assert.equal(routeHash({ name: 'settings', section: 'ugc' }), '#/settings/ugc');
});

test('路由每个地址只派发一次', () => {
  const emitted = [];
  let hash = '#/play';
  const router = createRouter({
    onRoute: (route) => emitted.push(route),
    readHash: () => hash,
    writeHash: (next) => {
      hash = next;
    },
  });
  router.start();
  assert.deepEqual(emitted, [{ name: 'play', section: null }]);

  router.go({ name: 'settings', section: 'substances' });
  router.go({ name: 'settings', section: 'substances' });
  assert.deepEqual(emitted, [
    { name: 'play', section: null },
    { name: 'settings', section: 'substances' },
  ]);

  router.go({ name: 'settings', section: null });
  assert.equal(emitted.length, 3);
  assert.equal(emitted[2].section, null);
});

test('可以直接按分区键跳转', () => {
  const emitted = [];
  const router = createRouter({
    onRoute: (route) => emitted.push(route),
    readHash: () => '',
    writeHash: () => {},
  });
  router.start();
  router.go('debug');
  assert.deepEqual(emitted.at(-1), { name: 'settings', section: 'debug' });
});
