/**
 * Notification tests.
 *
 * The bubble is the only place a failure is explained to a player, and the value it is handed can be
 * anything: an Error, a rejected promise carrying a plain object, a string, a number. What must never
 * happen is the explanation saying nothing useful — a toast reading "[object Object]" is a failure
 * nobody can act on — so the readable form of a thrown value is pinned here.
 */

import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';

import { installDomShim } from '../support/dom-shim.js';
import { notifyError } from '../../src/ui/notifications.js';

let environment = null;
let originalError = null;

beforeEach(() => {
  environment = installDomShim();
  // The full error is printed for the console on purpose; the tests only care about the bubble.
  originalError = console.error;
  console.error = () => {};
});

afterEach(() => {
  console.error = originalError;
});

after(() => {
  environment?.restore();
});

/**
 * Read the explanation line of the newest notification.
 *
 * @returns {string} Text.
 */
function newestDetail() {
  const toasts = document.getElementById('toast-stack').querySelectorAll('.toast');
  const toast = toasts[toasts.length - 1];
  return toast?.querySelectorAll('.detail')[0]?.textContent ?? '';
}

test('Error 的 message 直接显示', () => {
  notifyError('运行时错误', new Error('配置无法装配'));
  assert.equal(newestDetail(), '配置无法装配');
});

test('普通对象的原因不会退化成 [object Object]', () => {
  notifyError('未处理的异步错误', { code: 'E_BROKEN', detail: '服务拒绝' });
  const text = newestDetail();
  assert.match(text, /E_BROKEN/, '要能看出是什么失败');
  assert.equal(text.includes('[object Object]'), false, '不得退化成类型的名字');
});

test('带 message 字段的普通对象用它的 message', () => {
  notifyError('未处理的异步错误', { message: '服务返回 503' });
  assert.equal(newestDetail(), '服务返回 503');
});

test('原始值照常显示', () => {
  notifyError('运行时错误', '未知错误');
  assert.equal(newestDetail(), '未知错误');
});
