/**
 * Leaderboard check: the fifth surface is reachable, reads the service, and states its own terms.
 *
 * Two things are being checked here, and they are different in kind. The first is a page: reached from
 * the menu, drawn as its own surface with nothing else on screen, tappable on a phone, and readable
 * without scrolling sideways. The second is a contract: a result uploaded from elsewhere appears on
 * the board, and the page says out loud how the board ranks, what it admits, and what it cannot prove.
 * A board whose rules are only in the code is a board nobody can trust, so the sentences are part of
 * the check.
 *
 * The result is uploaded through the service rather than by playing a level to its end: a real clear
 * in a headless browser would take minutes and would test the engine, which other passes already
 * cover. What is exercised here is the whole path around it — request, storing, ranking, rendering.
 */

import { clickButton, evaluate, screenshot } from '../actions.mjs';
import { MIN_TAP, PHONE_VIEWPORT, waitFor } from '../config.mjs';
import { settleViewport } from '../layout.mjs';

/** Token of the stand-in machine that uploads a result during the check. */
const TOKEN = 'f'.repeat(64);

/**
 * Wait until one of the page's two views has been read.
 *
 * Both views ask the service when they are drawn, so opening one is not the same as having its data. A
 * fixed delay is not enough: a page that is still saying it is reading has no table, no rows and no
 * empty-state sentence either, and a check that measured it there would report a missing sentence the
 * page does show a moment later — a race that reads as a page defect.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @returns {Promise<void>} Resolves once the page is no longer reading.
 */
async function waitForRead(client) {
  await waitFor(
    async () => (await evaluate(client, `!document.getElementById('view-leaderboard').innerText.includes('正在读取')`)),
    5000,
    '榜单页读完榜单',
  );
}

/**
 * Check the leaderboard surface.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the check finished.
 */
export async function checkLeaderboard(client, ctx) {
  const { problems, steps } = ctx;
  await settleViewport(client, PHONE_VIEWPORT);
  await clickButton(client, '主页');

  const opened = await evaluate(client, `
    (() => {
      const entry = document.querySelector('#view-home [data-home="leaderboard"]');
      if (!entry) return 'missing';
      entry.click();
      return document.getElementById('view-leaderboard').hidden ? 'stayed' : 'ok';
    })()
  `);
  if (opened !== 'ok') {
    problems.push(`主页打不开榜单页：${opened}`);
    return;
  }
  await new Promise((done) => setTimeout(done, 360));
  await waitForRead(client);

  const page = await evaluate(client, `
    (() => {
      const view = document.getElementById('view-leaderboard');
      const bar = document.getElementById('app-bar');
      const chips = [...view.querySelectorAll('.lb-chip')];
      return {
        visible: !view.hidden,
        othersHidden: ['view-home', 'view-levels', 'view-play', 'settings-root']
          .every((id) => document.getElementById(id).hidden),
        chips: chips.map((node) => node.textContent.trim()),
        small: chips
          .filter((node) => node.getBoundingClientRect().height < ${MIN_TAP})
          .map((node) => node.textContent.trim()),
        barButtons: [...bar.querySelectorAll('button')].map((node) => node.textContent.trim()),
        rows: view.querySelectorAll('.lb-table tbody tr').length,
        text: view.innerText.replace(/\\s+/g, ' ').trim(),
        scrollX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    })()
  `);
  if (!page.visible) problems.push('榜单页没有显示');
  if (!page.othersHidden) problems.push('榜单页显示时还有别的表面参与布局');
  for (const label of ['排行榜', '我的成绩', '关卡榜', '无尽榜', '总榜']) {
    if (!page.chips.includes(label)) problems.push(`榜单页缺少「${label}」`);
  }
  for (const label of page.small) problems.push(`榜单页的切换按钮高度不足 ${MIN_TAP}px：${label}`);
  if (!page.barButtons.includes('主页')) problems.push(`榜单页的应用栏缺少返回「主页」：${page.barButtons.join('、')}`);
  if (page.scrollX > 1) problems.push(`榜单页出现了横向滚动：${page.scrollX}px`);
  // What the board claims and what it refuses to claim both have to be on the page.
  for (const phrase of ['浪费', '社区榜', '没有账号也没有密码']) {
    if (!page.text.includes(phrase)) problems.push(`榜单页没有说明「${phrase}」`);
  }

  const reachable = !page.text.includes('读不到榜单');
  steps.push(`榜单页：切换 ${page.chips.join('、')}，应用栏 ${page.barButtons.join('、')}`);
  await screenshot(client, 'phone-leaderboard');

  if (!reachable) {
    // Without a service there is nothing to rank, and the pass says so instead of failing for a
    // reason the deployment does not have.
    steps.push('榜单服务不可用：跳过上传与排名检查（对着已发布站点运行时属正常）');
    return;
  }
  // A board with nothing on it says so rather than drawing an empty table. On a second run against
  // the same service there are already rows, which is why this is conditional. The text is quoted in
  // the report: a check that only says "the sentence is missing" cannot be told apart from a page that
  // said something else entirely.
  if (page.rows === 0 && !page.text.includes('这一榜还没有成绩')) {
    problems.push(`本地榜单服务在线，但空榜没有说明「这一榜还没有成绩」：${page.text.slice(0, 120)}`);
  }

  // A result uploaded from another machine has to show up on the board.
  const uploaded = await evaluate(client, `
    (async () => {
      const headers = { 'content-type': 'application/json', authorization: 'Bearer ${TOKEN}' };
      const board = await (await fetch('/api/leaderboard?board=level&key=finite01')).json();
      await fetch('/api/identity', {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: '机械测试' }),
      });
      const response = await fetch('/api/progress', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          levels: [{
            key: 'finite01',
            configId: board.configId,
            wasted: 2,
            total: 72,
            steps: 9,
            achievedAt: Date.now(),
          }],
        }),
      });
      return { status: response.status, body: await response.json() };
    })()
  `);
  // Re-running the check against the same service uploads the same result again, and the service
  // answers `ignored` — uploading is idempotent, so that is success rather than a failure.
  const summary = uploaded?.body?.summary;
  if (uploaded?.status !== 200 || !summary || summary.rejected !== 0) {
    problems.push(`通过榜单服务上传成绩失败：${JSON.stringify(uploaded).slice(0, 120)}`);
    return;
  }

  await clickButton(client, '刷新');
  await waitForRead(client);
  const refreshed = await evaluate(client, `
    (() => {
      const view = document.getElementById('view-leaderboard');
      const rows = [...view.querySelectorAll('.lb-table tbody tr')];
      return {
        rows: rows.length,
        first: rows[0] ? rows[0].innerText.replace(/\\s+/g, ' ').trim() : '',
        text: view.innerText.replace(/\\s+/g, ' ').trim(),
      };
    })()
  `);
  if (refreshed.rows !== 1) problems.push(`刷新后榜单应当有一行，实际 ${refreshed.rows} 行`);
  if (!refreshed.first.includes('机械测试')) problems.push(`榜首不是刚上传的账号：${refreshed.first}`);
  if (!refreshed.first.includes('2.78%')) problems.push(`榜首没有显示浪费率：${refreshed.first}`);
  if (!refreshed.text.includes('榜上共 1 人')) problems.push('榜单没有给出人数');
  if (!refreshed.text.includes('还没有成绩')) problems.push('本机没有成绩时，自己的名次要说明情况');
  steps.push(`榜单读到一行：${refreshed.first.slice(0, 60)}`);
  await screenshot(client, 'phone-leaderboard-filled');

  // The other half of the page: what this machine has done, and the one action that leaves it.
  await clickButton(client, '我的成绩');
  await waitForRead(client);
  const mine = await evaluate(client, `
    (() => {
      const view = document.getElementById('view-leaderboard');
      const controls = [...view.querySelectorAll('button')].map((node) => node.textContent.trim());
      const field = view.querySelector('[data-lb="name"]');
      return {
        controls,
        hasName: Boolean(field),
        name: field?.value ?? '',
        text: view.innerText.replace(/\\s+/g, ' ').trim(),
      };
    })()
  `);
  for (const label of ['保存名字', '立即上传']) {
    if (!mine.controls.includes(label)) problems.push(`「我的成绩」缺少「${label}」`);
  }
  if (!mine.hasName) problems.push('「我的成绩」没有名字输入框');
  else if (mine.name.length === 0) problems.push('名字输入框是空的，本机身份应当有一个默认名字');
  if (!mine.text.includes('本机记录是权威')) problems.push('「我的成绩」没有说明本机记录与上传的关系');
  // A browser whose identity the service has never seen — every browser, before its first upload —
  // must not be shown a refusal it cannot act on: there is no sign-in on this page and never will be.
  // The client registers the identity by itself and asks again.
  if (/身份令牌无效|请重新登记/.test(mine.text)) {
    problems.push(`「我的成绩」把身份问题当成错误交给了玩家：${mine.text.slice(0, 120)}`);
  }
  steps.push(`我的成绩：默认名字「${mine.name}」，操作 ${mine.controls.join('、')}`);
  await screenshot(client, 'phone-leaderboard-mine');

  // Leaving the board returns to the menu it was entered from.
  await clickButton(client, '主页');
  const back = await evaluate(client, `
    (() => ({
      home: !document.getElementById('view-home').hidden,
      board: !document.getElementById('view-leaderboard').hidden,
    }))()
  `);
  if (!back.home || back.board) problems.push('从榜单页返回后没有回到主页');
}
