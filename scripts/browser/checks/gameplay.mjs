/**
 * Gameplay check: a round has to be playable and quiet on a phone.
 *
 * A phone player has no keyboard, so the round is played with a real touch swipe. The same pass also
 * asserts the two rules that came out of the interface rewrite: nothing is announced while playing,
 * and a double tap on a tile opens its lesson.
 */

import { clickButton, doubleClick, evaluate, pressKey, readStep, screenshot, touchSwipe } from '../actions.mjs';
import { PHONE_VIEWPORT } from '../config.mjs';
import { probeLayout, settleViewport } from '../layout.mjs';

/**
 * Play a round and assert the interaction rules.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the round was played.
 */
export async function checkGameplay(client, ctx) {
  const { problems, steps } = ctx;
  await settleViewport(client, PHONE_VIEWPORT);

  const stepBefore = await readStep(client);
  for (const [key, code] of [['ArrowLeft', 37], ['ArrowDown', 40], ['ArrowRight', 39], ['ArrowUp', 38]]) {
    await pressKey(client, key, code);
  }
  const stepAfterKeys = await readStep(client);
  if (stepAfterKeys <= stepBefore) problems.push(`方向键没有推进步数：${stepBefore} → ${stepAfterKeys}`);
  steps.push(`方向键：步数 ${stepBefore} → ${stepAfterKeys}`);

  await clickButton(client, '撤销');
  const stepUndo = await readStep(client);
  if (stepUndo >= stepAfterKeys) problems.push(`撤销没有回退步数：${stepAfterKeys} → ${stepUndo}`);
  steps.push(`撤销：步数 ${stepAfterKeys} → ${stepUndo}`);

  // A touch swipe: a phone player has no keyboard, so at least one of the four directions has to work.
  const board = (await probeLayout(client)).board;
  let swiped = false;
  let stepAfterSwipe = stepUndo;
  for (const [dx, dy] of [[-1, 0], [0, -1], [1, 0], [0, 1]]) {
    const origin = { x: Math.round(board.x + board.w / 2), y: Math.round(board.y + board.h / 2) };
    await touchSwipe(client, origin, {
      x: origin.x + dx * Math.round(board.w * 0.3),
      y: origin.y + dy * Math.round(board.h * 0.3),
    });
    stepAfterSwipe = await readStep(client);
    if (stepAfterSwipe > stepUndo) {
      swiped = true;
      break;
    }
  }
  if (!swiped) problems.push(`触摸滑动没有推进步数，停在 ${stepUndo}`);
  steps.push(`触摸滑动：步数 ${stepUndo} → ${stepAfterSwipe}`);
  await screenshot(client, 'phone-after-swipe');

  // The round itself must stay quiet: sliding, merging, undoing and restarting raise no toast.
  for (const [key, code] of [['ArrowLeft', 37], ['ArrowDown', 40], ['ArrowRight', 39], ['ArrowUp', 38]]) {
    await pressKey(client, key, code);
  }
  for (const label of ['撤销', '重开', '新的一局']) {
    await clickButton(client, label);
  }
  const noisy = await evaluate(client, `document.querySelectorAll('.toast').length`);
  if (noisy !== 0) problems.push(`对局操作产生了 ${noisy} 条通知，对局过程中不得出现信息提示`);
  steps.push('对局操作后的通知数量：0');

  await checkLessonOnDoubleTap(client, ctx);
  await checkRoundRules(client, ctx);
}

/**
 * Open the rules of the running round and assert the panel.
 *
 * A round is played rather than read, so the only place its rules are stated is this panel. It has
 * to be reachable from the round itself, to describe the round from its own configuration (which is
 * why the groups are checked and not the wording), and to close cleanly afterwards.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the panel was checked.
 */
async function checkRoundRules(client, ctx) {
  const { problems, steps } = ctx;
  if (!await clickButton(client, '本局规则')) {
    problems.push('对局信息区找不到「本局规则」入口');
    return;
  }
  await new Promise((done) => setTimeout(done, 260));

  const dialog = await evaluate(client, `
    (() => {
      const node = document.querySelector('#dialog-root .dialog');
      if (!node) return { open: false };
      const texts = [...node.querySelectorAll('.rules-rows dd')].map((item) => item.textContent.trim());
      return {
        open: true,
        groups: [...node.querySelectorAll('.rules-group .name')].map((item) => item.textContent.trim()),
        labels: [...node.querySelectorAll('.rules-rows dt')].map((item) => item.textContent.trim()),
        empty: texts.filter((text) => text.length < 8).length,
        height: Math.round(node.getBoundingClientRect().height),
        viewportHeight: innerHeight,
        text: node.innerText.replace(/\\s+/g, ' ').trim().slice(0, 140),
      };
    })()
  `);
  if (!dialog.open) {
    problems.push('点开「本局规则」没有弹出说明弹层');
    return;
  }
  if (dialog.groups.length !== 3) problems.push(`本局规则应当有 3 个分组，实际 ${dialog.groups.length}`);
  for (const name of ['合成', '物质与稳定']) {
    if (!dialog.groups.includes(name)) problems.push(`本局规则缺少「${name}」分组`);
  }
  if (dialog.labels.length < 6) problems.push(`本局规则的条目过少：${dialog.labels.join('、')}`);
  if (dialog.empty > 0) problems.push(`本局规则有 ${dialog.empty} 条说明是空的`);
  if (dialog.height > dialog.viewportHeight) {
    problems.push(`本局规则弹层高过屏幕：${dialog.height} > ${dialog.viewportHeight}`);
  }
  steps.push(`本局规则：分组 ${dialog.groups.join('、')}；条目 ${dialog.labels.join('、')} → ${dialog.text.slice(0, 60)}…`);
  await screenshot(client, 'phone-rules');
  if (!await clickButton(client, '知道了')) problems.push('本局规则弹层上没有关闭按钮');
  const leftover = await evaluate(client, `document.getElementById('dialog-root').children.length`);
  if (leftover !== 0) problems.push(`关闭本局规则后弹层没有清空（${leftover} 个子节点）`);
}

/**
 * Double tap a tile and assert the lesson overlay.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the overlay was checked.
 */
async function checkLessonOnDoubleTap(client, ctx) {
  const { problems, steps } = ctx;
  const tilePoint = await evaluate(client, `
    (() => {
      const tiles = [...document.querySelectorAll('.tile')].filter((node) => !node.classList.contains('leave'));
      if (tiles.length === 0) return null;
      const rect = tiles[0].getBoundingClientRect();
      return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
    })()
  `);
  if (!tilePoint) {
    problems.push('棋盘上没有可双击的方块');
    return;
  }

  await doubleClick(client, tilePoint);
  const lesson = await evaluate(client, `
    (() => {
      const dialog = document.querySelector('#dialog-root .dialog');
      if (!dialog) return { open: false };
      return {
        open: true,
        lessons: dialog.querySelectorAll('.lesson').length,
        text: dialog.innerText.replace(/\\s+/g, ' ').trim().slice(0, 160),
        title: dialog.querySelector('h2')?.textContent ?? '',
      };
    })()
  `);
  if (!lesson.open) problems.push('双击方块没有打开小课堂讲解');
  else {
    if (lesson.lessons !== 1) problems.push(`讲解弹层里应当恰好有一篇讲解，实际 ${lesson.lessons}`);
    if (lesson.text.length < 40) problems.push(`讲解内容过短：${lesson.text}`);
    // Counting the atoms of the substance used to be part of the subtitle. Lesson prose may well
    // mention atoms in prose, so the pattern looks for a number followed by that unit.
    if (/\d+\s*个原子/.test(lesson.text)) problems.push(`讲解不该统计原子数：${lesson.text}`);
    steps.push(`双击方块：${lesson.title} → ${lesson.text.slice(0, 60)}…`);
    await screenshot(client, 'phone-lesson');
  }
  if (!await clickButton(client, '知道了')) problems.push('讲解弹层上没有「知道了」按钮');
  const leftover = await evaluate(client, `document.getElementById('dialog-root').children.length`);
  if (leftover !== 0) problems.push(`关闭讲解后弹层没有清空（${leftover} 个子节点）`);
}
