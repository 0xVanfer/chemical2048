/**
 * Menu and level check: the application starts on a menu, and a finite level is a different game.
 *
 * Two things are verified here that nothing else can. The menu is the entry point, so it has to be
 * usable on a phone — the modes explain themselves, every level card is readable and big enough to
 * hit — and a finite level has to show the two numbers the mode is played against: the sugar it asks
 * for and how much of the supply is left. Playing a finite round to its end is out of reach for a
 * check like this, so the supply is verified by spending a little of it and watching it drop.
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
 * Check the menu, then enter a finite level and spend some of its supply.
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
      const levels = [...home.querySelectorAll('.level-card')];
      return {
        visible: !home.hidden,
        modes: [...home.querySelectorAll('.mode-card')].length,
        levels: levels.length,
        small: levels
          .filter((node) => node.getBoundingClientRect().height < ${MIN_TAP})
          .map((node) => node.textContent.trim().slice(0, 12)),
        text: home.innerText.replace(/\\s+/g, ' ').trim().slice(0, 160),
      };
    })()
  `);
  if (!menu.visible) problems.push('打不开主页');
  if (menu.modes !== 2) problems.push(`主页应当列出 2 种玩法，实际 ${menu.modes}`);
  if (menu.levels < 3) problems.push(`主页应当列出至少 3 个有限关卡，实际 ${menu.levels}`);
  for (const label of menu.small) problems.push(`主页关卡卡片高度不足 ${MIN_TAP}px：${label}`);
  steps.push(`主页：玩法 ${menu.modes} 种，关卡 ${menu.levels} 个 → ${menu.text.slice(0, 80)}…`);
  await screenshot(client, 'phone-home');

  // Enter the first level. It is the lightest one, which is what the menu offers as a starting point.
  const entered = await evaluate(client, `
    (() => {
      const card = document.querySelector('#view-home .level-card');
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
      return { stats, tiles: document.querySelectorAll('.tile').length };
    })()
  `);
  const target = hud.stats.find((stat) => stat.label === '目标');
  const supply = hud.stats.find((stat) => stat.label.startsWith('原料'));
  if (!target) problems.push('有限关卡的信息区没有给出目标');
  else if (!/^C\d+H\d+O\d+$/.test(target.value)) problems.push(`目标不是糖类化学式：${target.value}`);
  if (!supply) problems.push('有限关卡的信息区没有给出原料');
  if (hud.tiles === 0) problems.push('有限关卡开局棋盘上没有方块');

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
      .find((node) => (node.querySelector('.label')?.textContent ?? '').startsWith('原料'))
      ?.querySelector('.value')?.textContent.trim() ?? ''
  `);
  if (spent === before) problems.push(`走了一步之后原料没有变化：${before}`);
  steps.push(`有限关卡：目标 ${target?.value ?? '?'}，原料 ${before} → ${spent}`);
  await screenshot(client, 'phone-level');
}
