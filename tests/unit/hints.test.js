/**
 * Interaction hint tests.
 *
 * A hint is the one thing in this interface that speaks for itself rather than for the game, so what
 * matters is that it says something a player can act on, that it stays away once it has been switched
 * off, and that closing it without switching it off is not the same as refusing it. The last one is
 * the difference between a notice and an interruption, and it is the case that is easiest to get
 * wrong: a scrim click must not be read as "never show me this again".
 */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { dismissHint, hintDismissed, showHint, tileLessonHint, TILE_LESSON_HINT } from '../../src/ui/hints.js';
import { readPrefs, STORAGE_KEYS } from '../../src/ui/storage.js';
import { installDomShim } from '../support/dom-shim.js';

let environment = null;

/**
 * Read the open dialog.
 *
 * @returns {object|null} Dialog element.
 */
function openDialog() {
  return environment.byId.get('dialog-root').querySelectorAll('.dialog')[0] ?? null;
}

/**
 * Close the open dialog by clicking its confirm button.
 *
 * @param {object} dialog Dialog element.
 * @returns {void}
 */
function confirm(dialog) {
  const button = dialog.querySelectorAll('button')
    .find((node) => node.textContent.trim() === '知道了');
  assert.ok(button, '提示上应当有关闭按钮');
  button.click();
}

beforeEach(() => {
  environment?.restore();
  environment = installDomShim();
});

afterEach(() => {
  environment?.restore();
});

test('提示文案说明双击与能看到的物质信息', () => {
  const hint = tileLessonHint();
  assert.match(hint.title, /双击/);
  assert.match(hint.title, /物质/);
  assert.match(hint.message, /双击/);
  assert.match(hint.message, /化学|物质/, '提示必须说明能看到什么');
  assert.ok(hint.dismissLabel.length > 0, '提示必须提供不再提示的选项');
  for (const text of [hint.title, hint.message, hint.dismissLabel]) {
    assert.equal(/棋盘已满|配置|哈希/.test(text), false, `提示不得出现实现用语：${text}`);
  }
});

test('默认会给出提示，勾选不再提示之后永久关闭', async () => {
  assert.equal(hintDismissed(), false, '默认应当会给出提示');
  // Not awaited: the dialog has to be answered first, and waiting for it would wait forever
  const opened = showHint();
  const dialog = openDialog();
  assert.ok(dialog, '提示应当打开一个弹层');
  assert.match(dialog.collectText(), /双击/, '弹层里应当是双击提示');
  assert.equal(dialog.querySelectorAll('input').length, 1, '提示应当恰好有一个勾选框');

  const box = dialog.querySelectorAll('input')[0];
  box.checked = true;
  box.dispatch({ type: 'change', target: box });
  confirm(dialog);
  assert.equal(await opened, true, '提示应当被给出过');
  assert.equal(environment.byId.get('dialog-root').children.length, 0, '关闭后弹层必须清空');
  assert.equal(hintDismissed(), true, '勾选之后必须被记住');
  assert.equal(readPrefs()[TILE_LESSON_HINT], 'dismissed');

  // Asking again opens nothing
  assert.equal(await showHint(), false);
  assert.equal(openDialog(), null, '已经关掉的提示不得再次弹出');
});

test('不勾选直接关闭，提示下次仍然会出现', async () => {
  const opened = showHint();
  const dialog = openDialog();
  // Close it by clicking outside the dialog, on the scrim
  dialog.parentElement.click();
  assert.equal(await opened, true);
  assert.equal(environment.byId.get('dialog-root').children.length, 0);
  assert.equal(hintDismissed(), false, '只是关掉不等于不再提示');
  const again = showHint();
  assert.ok(openDialog(), '下次进入仍然应当给出提示');
  confirm(openDialog());
  assert.equal(await again, true);
});

test('关掉提示的偏好不写进配置，也不影响配置 ID', async () => {
  dismissHint();
  assert.equal(hintDismissed(), true);
  const stored = environment.window.localStorage.getItem(STORAGE_KEYS.PREFS_KEY);
  assert.match(stored, /tileLesson/, '偏好应当写在界面偏好键下');
  assert.equal(
    environment.window.localStorage.getItem(STORAGE_KEYS.CONFIG_KEY),
    null,
    '界面偏好不得写入配置存档',
  );
  // Switching it off a second time writes nothing
  assert.equal(dismissHint(), false);
});
