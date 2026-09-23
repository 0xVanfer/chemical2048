/**
 * Menu check: the menu has to be one screen.
 *
 * The menu exists to offer a choice, so a player who has to scroll it is being made to work for the
 * thing the page is for. It is also the surface with the least room on the smallest phone, so the
 * assertion is made at every viewport rather than at the one the developer happens to use: the
 * content of `#view-home` must fit the height the surface is given, and every control on it must
 * still be big enough to hit.
 *
 * The menu also has no board to measure, so this pass waits for its own surface to stop changing
 * rather than reusing the board settle from the playing surface.
 */

import { evaluate, screenshot } from '../actions.mjs';
import { MIN_TAP, VIEWPORTS } from '../config.mjs';

/** How long a viewport change is given to settle the menu, in milliseconds. */
const SETTLE_TIMEOUT_MS = 4000;

/** Delay between two readings while waiting for the menu to settle, in milliseconds. */
const SETTLE_INTERVAL_MS = 120;

/**
 * Read the state of the menu.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @returns {Promise<object>} Reading.
 */
function readMenu(client) {
  return evaluate(client, `
    (() => {
      const home = document.getElementById('view-home');
      const rect = home.getBoundingClientRect();
      const buttons = [...home.querySelectorAll('button')]
        .filter((node) => node.offsetParent !== null)
        .map((node) => {
          const box = node.getBoundingClientRect();
          return { text: node.textContent.trim().slice(0, 8), w: Math.round(box.width), h: Math.round(box.height) };
        });
      const resume = home.querySelector('[data-home="play"]');
      return {
        hidden: home.hidden,
        viewport: { w: innerWidth, h: innerHeight },
        scrollHeight: home.scrollHeight,
        clientHeight: home.clientHeight,
        scrollWidth: home.scrollWidth,
        clientWidth: home.clientWidth,
        pageScroll: document.documentElement.scrollHeight,
        boardHeight: Math.round(document.querySelector('.board-shell').getBoundingClientRect().height),
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        modes: home.querySelectorAll('.mode-card').length,
        levels: home.querySelectorAll('.level-card').length,
        resumeHeight: resume ? Math.round(resume.getBoundingClientRect().height) : 0,
        text: home.innerText.replace(/\\s+/g, ' ').trim().slice(0, 120),
        buttons,
      };
    })()
  `);
}

/**
 * Wait until the menu has stopped changing size for the current viewport.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @returns {Promise<object|null>} The settled reading, or null on timeout.
 */
async function settleMenu(client) {
  let previous = null;
  const started = Date.now();
  while (Date.now() - started < SETTLE_TIMEOUT_MS) {
    const now = await readMenu(client);
    if (previous && previous.scrollHeight === now.scrollHeight && previous.clientHeight === now.clientHeight
      && previous.bottom === now.bottom) {
      return now;
    }
    previous = now;
    await new Promise((done) => setTimeout(done, SETTLE_INTERVAL_MS));
  }
  return previous;
}

/**
 * Check that the menu fits one screen at every viewport.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when every viewport was checked.
 */
export async function checkHome(client, ctx) {
  const { problems, steps } = ctx;
  for (const viewport of VIEWPORTS) {
    const label = `${viewport.name} ${viewport.width}×${viewport.height}`;
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: viewport.mobile ? 3 : 1,
      mobile: viewport.mobile,
    });
    const menu = await settleMenu(client);
    if (!menu) {
      problems.push(`${label}：主页在 4 秒内没有完成布局`);
      continue;
    }
    if (menu.hidden) problems.push(`${label}：主页没有显示`);
    // The hard requirement: the menu is reachable without scrolling. One pixel of tolerance absorbs
    // the sub-pixel rounding of a scroll height.
    if (menu.scrollHeight > menu.clientHeight + 1) {
      problems.push(`${label}：主页需要滚动才能看全，内容 ${menu.scrollHeight}px > 可视 ${menu.clientHeight}px`);
    }
    if (menu.scrollWidth > menu.clientWidth + 1) {
      problems.push(`${label}：主页出现横向滚动 ${menu.scrollWidth}px > ${menu.clientWidth}px`);
    }
    if (menu.pageScroll > viewport.height + 1) {
      problems.push(`${label}：整页出现纵向滚动 ${menu.pageScroll}px > ${viewport.height}px`);
    }
    if (menu.boardHeight !== 0) problems.push(`${label}：主页上棋盘仍然占据 ${menu.boardHeight}px`);
    if (menu.modes !== 2) problems.push(`${label}：主页应当列出 2 种玩法，实际 ${menu.modes}`);
    if (menu.levels !== 0) problems.push(`${label}：关卡列表不属于主页，实际 ${menu.levels} 个`);
    if (menu.resumeHeight < MIN_TAP) problems.push(`${label}：继续对局按钮只有 ${menu.resumeHeight}px 高`);
    if (viewport.mobile) {
      const small = menu.buttons.filter((node) => node.w < MIN_TAP || node.h < MIN_TAP);
      if (small.length > 0) {
        problems.push(`${label}：主页触控目标小于 ${MIN_TAP}px → ${small.map((node) => `${node.text} ${node.w}×${node.h}`).join('、')}`);
      }
    }
    steps.push(`${label}：主页内容 ${menu.scrollHeight}/${menu.clientHeight}px，玩法 ${menu.modes} 种 → ${menu.text.slice(0, 60)}…`);
    await screenshot(client, `home-${viewport.name}`);
  }
}
