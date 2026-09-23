/**
 * Menu check: the menu has to be one screen, and it has to look like a menu.
 *
 * The menu exists to offer a choice, so a player who has to scroll it is being made to work for the
 * thing the page is for. It is also the surface with the least room on the smallest phone, so the
 * assertion is made at every viewport rather than at the one the developer happens to use.
 *
 * Fitting is the first half of the contract and the second half is what fitting cost. A menu can be
 * made to fit by squeezing everything into a column of tight rows, which is a menu nobody wants to
 * read; the stylesheet therefore has two layouts, and this pass checks that each viewport gets the
 * one its size calls for:
 *
 * - the comfortable layout is the default, and it owes the reader real gaps, cards tall enough to
 *   hold a description and a full width control, and the identity of the game drawn at full size;
 * - the compact layout is for screens without the height for that, and there it only owes the
 *   reader the requirement: everything on one screen, nothing clipped, every control still hittable.
 *
 * The thresholds below are the ones the stylesheet states. They are repeated here on purpose: the
 * check has to know which layout a viewport should get before it can say the rendering is wrong.
 */

import { evaluate, screenshot } from '../actions.mjs';
import { MIN_TAP, VIEWPORTS } from '../config.mjs';

/** How long a viewport change is given to settle the menu, in milliseconds. */
const SETTLE_TIMEOUT_MS = 4000;

/** Delay between two readings while waiting for the menu to settle, in milliseconds. */
const SETTLE_INTERVAL_MS = 120;

/** Height below which the menu is compact whatever its width. */
const SHORT_MAX_HEIGHT = 669;

/** Width below which a stacked pair of mode cards costs more height than the menu can spare. */
const NARROW_MAX_WIDTH = 679;

/** Height below which a narrow menu is compact even though a wide one would not be. */
const NARROW_MAX_HEIGHT = 819;

/** Width from which the two mode cards sit side by side. */
const TWO_COLUMN_MIN_WIDTH = 680;

/** Smallest gap the comfortable layout may leave between two blocks, in pixels. */
const MIN_GAP = 12;

/** Smallest mode card the comfortable layout may draw, in pixels. */
const MIN_CARD_HEIGHT = 120;

/** Smallest hero artwork the comfortable layout may draw, in pixels. */
const MIN_ART = 56;

/** Areas a mode card is drawn with by the comfortable layout: title, summary, note, control. */
const ROOMY_CARD_AREAS = 4;

/**
 * Decide which layout a viewport should get.
 *
 * @param {{width: number, height: number}} viewport Viewport.
 * @returns {'compact'|'comfortable'} Expected layout.
 */
function expectedTier(viewport) {
  const short = viewport.height <= SHORT_MAX_HEIGHT;
  const narrow = viewport.width <= NARROW_MAX_WIDTH && viewport.height <= NARROW_MAX_HEIGHT;
  return short || narrow ? 'compact' : 'comfortable';
}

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
      const box = (node) => (node ? node.getBoundingClientRect() : null);
      const buttons = [...home.querySelectorAll('button')]
        .filter((node) => node.offsetParent !== null)
        .map((node) => {
          const r = node.getBoundingClientRect();
          return { text: node.textContent.trim().slice(0, 8), w: Math.round(r.width), h: Math.round(r.height) };
        });
      const resume = home.querySelector('[data-home="play"]');
      const blocks = [...home.children].map((node) => node.getBoundingClientRect());
      const gaps = [];
      for (let index = 1; index < blocks.length; index += 1) {
        gaps.push(Math.round(blocks[index].top - blocks[index - 1].bottom));
      }
      const cards = [...home.querySelectorAll('.mode-card')].map((card) => {
        const title = box(card.querySelector('.mode-title'));
        const action = box(card.querySelector('button'));
        return {
          height: Math.round(card.getBoundingClientRect().height),
          folded: Boolean(title && action) && Math.abs(title.top - action.top) < 8,
          // The two layouts put a different number of areas in the card, which is the one reading that
          // says which layout was drawn without measuring what it produced.
          areas: (getComputedStyle(card).gridTemplateAreas.match(/"/g) ?? []).length / 2,
        };
      });
      const art = home.querySelector('.hero-art');
      const artBox = art && art.offsetParent !== null ? art.getBoundingClientRect() : null;
      // Any leaf whose text is wider than its own box is a line the layout did not have room for.
      const clipped = [...home.querySelectorAll('*')]
        .filter((node) => node.children.length === 0 && node.offsetParent !== null)
        .filter((node) => node.scrollWidth > node.clientWidth + 1)
        .map((node) => node.textContent.trim().slice(0, 12));
      const badge = home.querySelector('.hero-badge');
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
        cards,
        gaps,
        contentBottom: blocks.length > 0 ? Math.round(blocks[blocks.length - 1].bottom) : 0,
        artWidth: artBox ? Math.round(artBox.width) : 0,
        badgeShown: Boolean(badge) && badge.offsetParent !== null,
        resumeHeight: resume ? Math.round(resume.getBoundingClientRect().height) : 0,
        clipped,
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
 * Check that the menu fits one screen and is laid out as its size allows, at every viewport.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when every viewport was checked.
 */
export async function checkHome(client, ctx) {
  const { problems, steps } = ctx;
  const tiers = new Set();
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
    if (menu.contentBottom > menu.bottom + 1) {
      problems.push(`${label}：主页内容底部 ${menu.contentBottom}px 超出可视区 ${menu.bottom}px`);
    }
    if (menu.boardHeight !== 0) problems.push(`${label}：主页上棋盘仍然占据 ${menu.boardHeight}px`);
    if (menu.modes !== 2) problems.push(`${label}：主页应当列出 2 种玩法，实际 ${menu.modes}`);
    if (menu.levels !== 0) problems.push(`${label}：关卡列表不属于主页，实际 ${menu.levels} 个`);
    if (menu.resumeHeight < MIN_TAP) problems.push(`${label}：继续对局按钮只有 ${menu.resumeHeight}px 高`);
    if (menu.clipped.length > 0) {
      problems.push(`${label}：主页有文字被截断 → ${menu.clipped.join('、')}`);
    }
    if (viewport.mobile) {
      const small = menu.buttons.filter((node) => node.w < MIN_TAP || node.h < MIN_TAP);
      if (small.length > 0) {
        problems.push(`${label}：主页触控目标小于 ${MIN_TAP}px → ${small.map((node) => `${node.text} ${node.w}×${node.h}`).join('、')}`);
      }
    }

    // Which layout was drawn, and does it match the size of the screen it was drawn for. A card drawn
    // with four areas is the roomy one; three areas is the card that shares its rows.
    const drawn = menu.cards.length > 0
      && menu.cards.every((card) => card.areas === ROOMY_CARD_AREAS) ? 'comfortable' : 'compact';
    const expected = expectedTier(viewport);
    tiers.add(drawn);
    if (drawn !== expected) {
      problems.push(`${label}：这一尺寸应当用${expected === 'compact' ? '紧凑' : '宽松'}排版，实际是${drawn === 'compact' ? '紧凑' : '宽松'}`);
    }
    if (drawn === 'comfortable') {
      // A menu that fits by crowding the rows is not the layout this tier promises.
      for (const card of menu.cards) {
        if (card.height < MIN_CARD_HEIGHT) {
          problems.push(`${label}：宽松排版下玩法卡只有 ${card.height}px 高（应 ≥ ${MIN_CARD_HEIGHT}px）`);
        }
      }
      const tight = menu.gaps.filter((gap) => gap < MIN_GAP);
      if (tight.length > 0) {
        problems.push(`${label}：宽松排版下块间距过小 ${menu.gaps.join('/')}（应 ≥ ${MIN_GAP}px）`);
      }
      if (menu.artWidth < MIN_ART) {
        problems.push(`${label}：宽松排版下 hero 图形只有 ${menu.artWidth}px（应 ≥ ${MIN_ART}px）`);
      }
    }
    const wide = viewport.width >= TWO_COLUMN_MIN_WIDTH && viewport.height > SHORT_MAX_HEIGHT;
    const stacked = menu.cards.length === 2
      && Math.abs(menu.cards[0].height - menu.cards[1].height) <= 2;
    if (wide && drawn === 'comfortable' && !stacked) {
      problems.push(`${label}：这一尺寸下两种玩法应当并排，实际高度 ${menu.cards.map((card) => card.height).join('/')}`);
    }
    steps.push(`${label}：${drawn === 'compact' ? '紧凑' : '宽松'}排版，内容 ${menu.scrollHeight}/${menu.clientHeight}px，块间距 ${menu.gaps.join('/')}，玩法卡 ${menu.cards.map((card) => card.height).join('/')}px`);
    await screenshot(client, `home-${viewport.name}`);
  }
  if (tiers.size < 2) {
    problems.push(`主页在所有尺寸上都用了同一种排版（${[...tiers].join('、')}），两档排版至少各应出现在一个尺寸上`);
  }
}
