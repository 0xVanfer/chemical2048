/**
 * Dialog tests.
 *
 * A dialog is the only interruption the interface has, and it is modal: the reader has to answer it
 * before anything else. Three things make that true for a keyboard as well, and none of them is
 * visible on screen — the dialog announces itself and the title it is asking about, focus moves
 * inside it when it opens, and focus goes back where it came from when it closes. A missing one is
 * only ever noticed by the people who rely on it, which is why they are asserted here.
 *
 * The shim has no document level keyboard dispatch of its own, so the two hooks the dialog subscribes
 * to are provided by this file rather than by the shared shim: what is being tested is the dialog, and
 * widening the shim for one caller would make every other test carry the difference.
 */

import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';

import { StubElement, installDomShim } from '../support/dom-shim.js';
import { confirmDialog } from '../../src/ui/dialog.js';

let environment = null;
let active = null;

/** Focus tracking, which the dialog moves around when it opens and closes. */
const originalFocus = StubElement.prototype.focus;

beforeEach(() => {
  environment = installDomShim();
  active = null;
  StubElement.prototype.focus = function focus() {
    originalFocus.call(this);
    active = this;
  };
  const listeners = new Map();
  environment.document.addEventListener = (type, handler) => {
    listeners.set(type, [...(listeners.get(type) ?? []), handler]);
  };
  environment.document.removeEventListener = (type, handler) => {
    listeners.set(type, (listeners.get(type) ?? []).filter((entry) => entry !== handler));
  };
  environment.document.dispatch = (type, event) => {
    for (const handler of listeners.get(type) ?? []) {
      handler({ preventDefault() {}, stopPropagation() {}, ...event, type });
    }
  };
  Object.defineProperty(environment.document, 'activeElement', {
    get: () => active,
    configurable: true,
  });
});

afterEach(() => {
  StubElement.prototype.focus = originalFocus;
});

after(() => {
  environment?.restore();
});

test('对话框声明自己是对话框，并由标题标识', () => {
  const pending = confirmDialog({ title: '删除这一条？', message: '删了就没了' });
  pending.then(() => {});
  const dialog = document.getElementById('dialog-root').querySelectorAll('.dialog')[0];
  assert.ok(dialog, '对话框必须挂到 dialog-root 上');
  assert.equal(dialog.getAttribute('role'), 'dialog', '必须声明是对话框');
  assert.equal(dialog.getAttribute('aria-modal'), 'true', '必须声明是模态的');

  const title = dialog.querySelectorAll('h2')[0];
  assert.ok(title.getAttribute('id'), '标题必须有 id 供引用');
  assert.equal(dialog.getAttribute('aria-labelledby'), title.getAttribute('id'), '必须由标题标识');
});

test('打开时焦点进入对话框，关闭后回到打开它的控件', () => {
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  assert.equal(document.activeElement, opener, '前提：焦点先落在打开对话框的控件上');

  const pending = confirmDialog({ title: '确认？', message: '说明' });
  pending.then(() => {});
  const dialog = document.getElementById('dialog-root').querySelectorAll('.dialog')[0];
  const focused = document.activeElement;
  assert.notEqual(focused, opener, '打开时必须把焦点移进对话框');
  assert.ok(
    focused === dialog || dialog.contains(focused),
    '焦点必须在对话框自身或其控件上，不能留在背景内容里',
  );

  dialog.querySelectorAll('button')[0].click();
  assert.equal(document.activeElement, opener, '关闭后焦点必须回到打开它的控件上');
});

test('Escape 关闭对话框，并按取消来回答', async () => {
  const pending = confirmDialog({ title: '确认？', message: '说明' });
  assert.ok(document.getElementById('dialog-root').querySelectorAll('.dialog')[0], '前提：对话框已打开');

  document.dispatch('keydown', { key: 'Escape' });
  assert.equal(document.getElementById('dialog-root').querySelectorAll('.dialog').length, 0, 'Escape 必须关掉对话框');
  assert.equal(await pending, false, '被关掉的对话框等于取消');
});
