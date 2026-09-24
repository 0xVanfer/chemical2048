/**
 * Level page check: the menu leads to the level catalogue, and a finite level is a different game.
 *
 * Three surfaces are involved and each has one job. The menu is the entry point: it has to be usable
 * on a phone — the two modes explain themselves, the resume action is big enough to hit — and it must
 * not carry the level list any more, because choosing a level is a page of its own. That page is
 * checked as a page: every level card is readable, big enough to hit, and the progress of this machine
 * is stated. Finally a finite level has to show the two numbers the mode is played against: the sugar
 * it asks for and how much of the supply is left. Playing a finite round to its end is out of reach
 * for a check like this, so the supply is verified by spending a little of it and watching it drop.
 */

import { clickButton, evaluate, pressKey, readStep, screenshot } from '../actions.mjs';
import { MIN_TAP, PHONE_VIEWPORT } from '../config.mjs';
import { settleViewport } from '../layout.mjs';

/** Every direction, in the order they are tried. */
const DIRECTIONS = Object.freeze([
  ['ArrowLeft', 37],
  ['ArrowUp', 38],
  ['ArrowRight', 39],
  ['ArrowDown', 40],
]);

/**
 * Check the menu, then the level page, then a finite level and its supply.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the check finished.
 */
export async function checkLevels(client, ctx) {
  const { problems, steps } = ctx;
  await settleViewport(client, PHONE_VIEWPORT);
  await clickButton(client, '主页');

  const menu = await evaluate(client, `
    (() => {
      const home = document.getElementById('view-home');
      const bar = document.getElementById('app-bar');
      const cta = home.querySelector('[data-home="play"]');
      return {
        visible: !home.hidden,
        modes: [...home.querySelectorAll('.mode-card')].length,
        levels: home.querySelectorAll('.level-card').length,
        ctaHeight: cta ? Math.round(cta.getBoundingClientRect().height) : 0,
        barButtons: [...bar.querySelectorAll('button')].map((node) => node.textContent.trim()),
        text: home.innerText.replace(/\\s+/g, ' ').trim().slice(0, 160),
      };
    })()
  `);
  if (!menu.visible) problems.push('打不开主页');
  if (menu.modes !== 2) problems.push(`主页应当列出 2 种玩法，实际 ${menu.modes}`);
  if (menu.levels !== 0) problems.push(`主页不应再列出关卡，实际 ${menu.levels} 个`);
  if (menu.ctaHeight < MIN_TAP) problems.push(`主页的继续对局按钮只有 ${menu.ctaHeight}px 高`);
  for (const label of ['设置']) {
    if (!menu.barButtons.includes(label)) problems.push(`主页的应用栏缺少「${label}」`);
  }
  steps.push(`主页：玩法 ${menu.modes} 种，继续对局按钮 ${menu.ctaHeight}px → ${menu.text.slice(0, 80)}…`);
  await screenshot(client, 'phone-home');

  // The menu leads to the level catalogue rather than starting level one itself.
  const opened = await evaluate(client, `
    (() => {
      const entry = document.querySelector('#view-home [data-mode="finite"]');
      if (!entry) return 'missing';
      entry.click();
      return document.getElementById('view-levels').hidden ? 'stayed' : 'ok';
    })()
  `);
  if (opened !== 'ok') {
    problems.push(`打不开关卡页：${opened}`);
    return;
  }
  await new Promise((done) => setTimeout(done, 260));

  const page = await evaluate(client, `
    (() => {
      const levels = [...document.querySelectorAll('#view-levels .level-card')];
      const bar = document.getElementById('app-bar');
      return {
        visible: !document.getElementById('view-levels').hidden,
        homeHidden: document.getElementById('view-home').hidden,
        count: levels.length,
        small: levels
          .filter((node) => node.getBoundingClientRect().height < ${MIN_TAP})
          .map((node) => node.textContent.trim().slice(0, 12)),
        barButtons: [...bar.querySelectorAll('button')].map((node) => node.textContent.trim()),
        text: document.getElementById('view-levels').innerText.replace(/\\s+/g, ' ').trim().slice(0, 200),
        // A card states four things and the first card alone is longer than the sample that goes into
        // the report, so the assertions below read a wider window than the log line.
        cardText: levels
          .slice(0, 4)
          .map((node) => node.textContent.replace(/\\s+/g, ' ').trim())
          .join(' | '),
      };
    })()
  `);
  if (!page.visible) problems.push('关卡页没有显示');
  if (!page.homeHidden) problems.push('进入关卡页后主页仍然参与显示');
  if (page.count < 3) problems.push(`关卡页应当列出至少 3 个有限关卡，实际 ${page.count}`);
  // A level is four parameters, and the page has to state all four in a player's words: what to make,
  // what the supply holds, how many atoms the goal costs, and what happens to a combination that adds
  // up to nothing real.
  for (const phrase of ['原料', '目标：做出', '凑不成分子的']) {
    if (!page.cardText.includes(phrase)) problems.push(`关卡卡片没有写出「${phrase}」`);
  }
  if (!/共 \d+ 个原子；做出目标要用 \d+ 个/.test(page.cardText)) {
    problems.push('关卡卡片没有写出原料与目标各要多少原子');
  }
  for (const label of page.small) problems.push(`关卡卡片高度不足 ${MIN_TAP}px：${label}`);
  for (const label of ['主页', '设置']) {
    if (!page.barButtons.includes(label)) problems.push(`关卡页的应用栏缺少「${label}」`);
  }
  steps.push(`关卡页：关卡 ${page.count} 个，应用栏 ${page.barButtons.join('、')} → ${page.text.slice(0, 90)}…`);
  await screenshot(client, 'phone-levels');

  // Enter the first level. It is the lightest one, which is what the page offers as a starting point.
  const entered = await evaluate(client, `
    (() => {
      const card = document.querySelector('#view-levels .level-card');
      if (!card) return 'missing';
      card.click();
      return document.getElementById('view-play').hidden ? 'stayed' : 'ok';
    })()
  `);
  if (entered !== 'ok') {
    problems.push(`打不开第一个有限关卡：${entered}`);
    return;
  }
  await new Promise((done) => setTimeout(done, 240));

  const hud = await evaluate(client, `
    (() => {
      const stats = [...document.querySelectorAll('.hud .stat')]
        .filter((node) => node.offsetParent !== null)
        .map((node) => ({
          label: node.querySelector('.label')?.textContent.trim() ?? '',
          value: node.querySelector('.value')?.textContent.trim() ?? '',
        }));
      const bar = document.getElementById('app-bar');
      return {
        stats,
        tiles: document.querySelectorAll('.tile').length,
        barChildren: bar.children.length,
      };
    })()
  `);
  const target = hud.stats.find((stat) => stat.label === '目标');
  const supply = hud.stats.find((stat) => stat.label.includes('原料'));
  if (!target) problems.push('有限关卡的信息区没有给出目标');
  else if (!/^C\d+H\d+O\d+$/.test(target.value)) problems.push(`目标不是糖类化学式：${target.value}`);
  if (!supply) problems.push('有限关卡的信息区没有给出原料');
  if (hud.tiles === 0) problems.push('有限关卡开局棋盘上没有方块');
  if (hud.barChildren !== 0) problems.push('对局进行中应用栏应当为空');

  const before = supply?.value ?? '';
  let moved = false;
  for (const [key, code] of DIRECTIONS) {
    const stepBefore = await readStep(client);
    await pressKey(client, key, code);
    if (await readStep(client) > stepBefore) {
      moved = true;
      break;
    }
  }
  if (!moved) problems.push('有限关卡里四个方向都没有推进步数');

  const spent = await evaluate(client, `
    [...document.querySelectorAll('.hud .stat')]
      .find((node) => (node.querySelector('.label')?.textContent ?? '').includes('原料'))
      ?.querySelector('.value')?.textContent.trim() ?? ''
  `);
  if (spent === before) problems.push(`走了一步之后原料没有变化：${before}`);
  steps.push(`有限关卡：目标 ${target?.value ?? '?'}，原料 ${before} → ${spent}`);
  await screenshot(client, 'phone-level');
}
