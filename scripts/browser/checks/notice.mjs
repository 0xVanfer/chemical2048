/**
 * Round notice check: the one thing the board cannot say about itself.
 *
 * A tile has no way of announcing that a double click opens the chemistry of the substance it holds,
 * so the first round of a visit says it. That notice has to be readable, to be answerable, and to
 * stay away afterwards: a hint that comes back on every visit is not a hint, it is a nuisance. The
 * last of the three is only true if the answer was written down, so the preference is read back from
 * storage and then the page is reloaded to prove it survives — within one page load the notice would
 * stay quiet anyway, which is what the second half of this pass is careful not to accept as proof.
 */

import { clickButton, evaluate, screenshot } from '../actions.mjs';
import { PHONE_VIEWPORT, waitFor } from '../config.mjs';
import { settleViewport } from '../layout.mjs';

/** Storage key of the interface preferences, mirroring `src/ui/storage.js`. */
const PREFS_KEY = 'cho2048.ui.prefs';

/**
 * Read the notice that is currently open.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @returns {Promise<object>} Reading.
 */
function readNotice(client) {
  return evaluate(client, `
    (() => {
      const dialog = document.querySelector('#dialog-root .dialog');
      if (!dialog) return { open: false };
      return {
        open: true,
        title: dialog.querySelector('h2')?.textContent ?? '',
        text: dialog.innerText.replace(/\\s+/g, ' ').trim().slice(0, 200),
        boxes: dialog.querySelectorAll('input[type="checkbox"]').length,
        buttons: [...dialog.querySelectorAll('footer button')].map((node) => node.textContent.trim()),
      };
    })()
  `);
}

/**
 * Check the notice a round opens with.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the notice was checked and answered.
 */
export async function checkRoundNotice(client, ctx) {
  const { problems, steps } = ctx;
  const notice = await readNotice(client);
  if (!notice.open) {
    problems.push('进入对局时没有给出双击方块查看物质信息的提示');
    return;
  }
  if (!/双击/.test(notice.text)) problems.push(`提示没有说明双击：${notice.text}`);
  if (!/物质/.test(notice.text)) problems.push(`提示没有说明能查到什么：${notice.text}`);
  if (notice.boxes !== 1) problems.push(`提示应当恰好有一个「不再提示」勾选框，实际 ${notice.boxes}`);
  if (notice.buttons.length !== 1 || notice.buttons[0] !== '知道了') {
    problems.push(`提示应当只有一个关闭按钮，实际 ${JSON.stringify(notice.buttons)}`);
  }
  steps.push(`进入对局提示：${notice.title} → ${notice.text.slice(0, 60)}…`);
  await screenshot(client, 'phone-round-notice');

  const answered = await evaluate(client, `
    (() => {
      const dialog = document.querySelector('#dialog-root .dialog');
      if (!dialog) return false;
      const box = dialog.querySelector('input[type="checkbox"]');
      if (box) {
        box.checked = true;
        box.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const button = [...dialog.querySelectorAll('footer button')]
        .find((node) => node.textContent.trim() === '知道了');
      if (!button) return false;
      button.click();
      return true;
    })()
  `);
  if (!answered) {
    problems.push('提示上的关闭按钮点不动');
    return;
  }
  await new Promise((done) => setTimeout(done, 260));
  const leftover = await evaluate(client, `document.getElementById('dialog-root').children.length`);
  if (leftover !== 0) problems.push(`关闭提示后弹层没有清空（${leftover} 个子节点）`);

  const stored = await evaluate(client, `
    (() => JSON.parse(localStorage.getItem(${JSON.stringify(PREFS_KEY)}) ?? '{}').tileLesson ?? '')()
  `);
  if (stored !== 'dismissed') problems.push(`勾选「不再提示」之后偏好没有写入，实际「${stored}」`);
  else steps.push('提示：勾选不再提示后偏好已写入');
}

/**
 * Reload the page and check that the hint stays away.
 *
 * The hint is offered once per visit, so only a reload can tell whether the answer was remembered;
 * without it a passing check would only mean the session gate works. The page is sent back to the
 * menu first, so the round it enters afterwards is entered the way a player would.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the reload was checked.
 */
export async function checkNoticeStaysAway(client, ctx) {
  const { problems, steps } = ctx;
  await evaluate(client, `location.hash = '#/home'; null`);
  await client.send('Page.reload', { ignoreCache: false });
  await waitFor(
    async () => (await evaluate(client, 'document.querySelectorAll("#view-home .mode-card").length')) >= 2,
    15000,
    '刷新后主页渲染',
  );
  const entered = await evaluate(client, `
    (() => {
      const button = [...document.querySelectorAll('#view-home button')]
        .find((node) => node.textContent.includes('无尽'));
      if (!button) return 'missing';
      button.click();
      return document.getElementById('view-play').hidden ? 'stayed' : 'ok';
    })()
  `);
  if (entered !== 'ok') {
    problems.push(`刷新后打不开无尽玩法：${entered}`);
    return;
  }
  await settleViewport(client, PHONE_VIEWPORT);
  const notice = await readNotice(client);
  if (notice.open) problems.push(`刷新之后「不再提示」没有生效，再次弹出了：${notice.text.slice(0, 60)}`);
  else steps.push('刷新后重新进入对局：提示不再出现');
  const tiles = await evaluate(client, `document.querySelectorAll('.tile').length`);
  if (tiles < 1) problems.push('刷新后重新进入对局时棋盘上没有方块');
}
