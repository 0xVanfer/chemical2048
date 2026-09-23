/**
 * Router tests.
 *
 * The router is what keeps the four surfaces from ever being on screen together, so its parsing has
 * to be total: a level route, a play route and a settings route each land where they belong, anything
 * else lands on the menu, and a section key must survive the round trip through the address bar.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createRouter, parseRoute, routeHash } from '../../src/ui/router.js';

test('空地址与未知地址都落到主页', () => {
  for (const hash of ['', '#', '#/', undefined, null, '#/home', '#/nonsense', '#/settings/a/b', '#home']) {
    const route = parseRoute(hash);
    assert.equal(route.name, 'home', `「${hash}」应当落到主页`);
    assert.equal(route.section, null);
  }
});

test('对局地址可以解析', () => {
  for (const hash of ['#/play', '#/play/']) {
    assert.deepEqual(parseRoute(hash), { name: 'play', section: null });
  }
});

test('关卡目录地址可以解析', () => {
  for (const hash of ['#/levels', '#/levels/']) {
    assert.deepEqual(parseRoute(hash), { name: 'levels', section: null });
  }
  // The level page takes no section, so anything trailing it still lands on the level page rather than
  // being folded back into the menu.
  assert.equal(parseRoute('#/levels/extra').name, 'levels');
});

test('榜单地址可以解析', () => {
  for (const hash of ['#/leaderboard', '#/leaderboard/']) {
    assert.deepEqual(parseRoute(hash), { name: 'leaderboard', section: null });
  }
  // The board page takes no section, so anything trailing it still lands on the board page rather
  // than being folded back into the menu.
  assert.equal(parseRoute('#/leaderboard/extra').name, 'leaderboard');
  assert.equal(routeHash({ name: 'leaderboard' }), '#/leaderboard');
  assert.deepEqual(parseRoute(routeHash({ name: 'leaderboard' })), { name: 'leaderboard', section: null });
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
  assert.equal(routeHash({ name: 'home' }), '#/home');
  assert.equal(routeHash({ name: 'levels' }), '#/levels');
  assert.equal(routeHash({ name: 'play' }), '#/play');
  assert.equal(routeHash({ name: 'settings', section: null }), '#/settings');
  assert.equal(routeHash({ name: 'settings', section: 'ugc' }), '#/settings/ugc');
  for (const route of [{ name: 'home' }, { name: 'levels' }, { name: 'play' }, { name: 'settings', section: 'io' }]) {
    assert.deepEqual(parseRoute(routeHash(route)), { section: null, ...route }, '路由必须能往返');
  }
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
  router.go({ name: 'home', section: null });
  assert.equal(emitted.at(-1).name, 'home');
  router.go({ name: 'home', section: null });
  assert.equal(emitted.filter((route) => route.name === 'home').length, 1, '同一个路由只派发一次');

  router.go({ name: 'settings', section: null });
  assert.equal(emitted.length, 4);
  assert.equal(emitted[3].section, null);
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
