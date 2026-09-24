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

  // The round itself must stay quiet: sliding, merging, undoing and restarting raise no toast. The
  // restart asks for a confirmation first, because the board it discards cannot be recovered, so the
  // question is answered the way a player answers it and the round really is replaced.
  for (const [key, code] of [['ArrowLeft', 37], ['ArrowDown', 40], ['ArrowRight', 39], ['ArrowUp', 38]]) {
    await pressKey(client, key, code);
  }
  const stepBeforeRestart = await readStep(client);
  await clickButton(client, '撤销');
  await clickButton(client, '新的一局');
  if (!await clickButton(client, '开始新的一局')) {
    problems.push('走过步数之后点「新的一局」没有先问一次');
  } else {
    const stepAfterRestart = await readStep(client);
    if (stepAfterRestart !== 0) problems.push(`确认开始新的一局后步数没有归零，停在 ${stepAfterRestart}`);
    steps.push(`新的一局：步数 ${stepBeforeRestart} → ${stepAfterRestart}`);
  }
  const noisy = await evaluate(client, `document.querySelectorAll('.toast').length`);
  if (noisy !== 0) problems.push(`对局操作产生了 ${noisy} 条通知，对局过程中不得出现信息提示`);
  steps.push('对局操作后的通知数量：0');

  await checkLevelEntryFromRound(client, ctx);
  await checkEndlessEntry(client, ctx);
  await checkLessonOnDoubleTap(client, ctx);
  await checkRoundRules(client, ctx);
}

/**
 * Enter the level list from the round itself and come back.
 *
 * The board offers the level list directly, so a player who wants another level does not have to pass
 * through the menu. Looking at the list must not cost the round that is being played: the step count
 * is compared before and after, and the way back is the one a player would take.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the round was reached again.
 */
async function checkLevelEntryFromRound(client, ctx) {
  const { problems, steps } = ctx;
  const stepBefore = await readStep(client);
  if (!await clickButton(client, '选关')) {
    problems.push('对局底栏找不到「选关」入口');
    return;
  }
  const levels = await evaluate(client, `
    (() => ({
      shown: !document.getElementById('view-levels').hidden,
      playHidden: document.getElementById('view-play').hidden,
      cards: document.querySelectorAll('#view-levels .level-card').length,
    }))()
  `);
  if (!levels.shown) problems.push('点「选关」没有进入关卡目录');
  if (!levels.playHidden) problems.push('进入关卡目录后对局界面仍然显示');
  if (levels.cards < 3) problems.push(`关卡目录只列出 ${levels.cards} 关`);
  steps.push(`选关：直接进入关卡目录，列出 ${levels.cards} 关`);
  await screenshot(client, 'phone-levels-from-round');

  // Back the way a player would: the list came from the board, so its bar leads back to the board,
  // and choosing a level and changing your mind then costs one click and no detour through the menu.
  if (!await clickButton(client, '对局')) problems.push('从对局进入的关卡页，返回应指向对局');
  const returned = await evaluate(client, `!document.getElementById('view-play').hidden`);
  if (!returned) problems.push('从关卡目录回来没有回到对局');
  const stepAfter = await readStep(client);
  if (stepAfter !== stepBefore) problems.push(`看一眼关卡目录就改了步数：${stepBefore} → ${stepAfter}`);
}

/**
 * Check that the endless entry of the menu says what pressing it will do.
 *
 * Whether entering the endless mode starts a round or continues one is a fact about the round rather
 * than about the mode, and the menu used to read it from the mode: standing in a level with an
 * endless round stored, the card promised to start and the button continued. The wording is therefore
 * read in both states — while the endless round is the one being played, and from a level — and the
 * entry is finally taken to see that it lands on the round it said it would.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the endless round was reached again.
 */
async function checkEndlessEntry(client, ctx) {
  const { problems, steps } = ctx;
  // One move first: a round that has been played is a round the menu has something to continue.
  for (const [key, code] of [['ArrowLeft', 37], ['ArrowDown', 40]]) {
    await pressKey(client, key, code);
  }
  const stepBefore = await readStep(client);

  // How the menu words the endless entry right now.
  const wording = () => evaluate(client, `
    (() => {
      const card = [...document.querySelectorAll('#view-home .mode-card')]
        .find((node) => node.textContent.includes('无尽玩法'));
      if (!card) return null;
      return {
        label: card.querySelector('button')?.textContent.trim() ?? '',
        hint: card.querySelector('.hint-inline')?.textContent.trim() ?? '',
      };
    })()
  `);

  if (!await clickButton(client, '主页')) {
    problems.push('对局信息区找不到「主页」入口');
    return;
  }
  const onEndless = await wording();
  if (onEndless?.label !== '继续无尽') {
    problems.push(`棋盘上正在玩无尽玩法，入口却写着「${onEndless?.label ?? '（找不到入口）'}」`);
  }

  // Now the state the wording used to get wrong: standing in a level, with an endless round stored.
  const opened = await evaluate(client, `
    (() => {
      const button = [...document.querySelectorAll('#view-home button')]
        .find((node) => node.textContent.trim() === '选择关卡');
      if (!button) return false;
      button.click();
      return true;
    })()
  `);
  if (!opened) {
    problems.push('主页找不到「选择关卡」入口');
    return;
  }
  await new Promise((done) => setTimeout(done, 320));
  const picked = await evaluate(client, `
    (() => {
      const card = document.querySelector('#view-levels .level-card');
      if (!card) return false;
      card.click();
      return !document.getElementById('view-play').hidden;
    })()
  `);
  if (!picked) {
    problems.push('从主页进不了关卡，无法检查无尽入口的文案');
    return;
  }
  await clickButton(client, '主页');
  const fromLevel = await wording();
  if (fromLevel?.label !== '继续无尽') {
    problems.push(
      `从关卡回主页时，无尽入口写着「${fromLevel?.label ?? '（找不到入口）'}」；那一局还在，应当是继续`,
    );
  }
  if (!String(fromLevel?.hint ?? '').includes('标准预设')) {
    problems.push(`无尽入口没有说明会载入标准预设：${fromLevel?.hint || '（没有说明）'}`);
  }
  steps.push(`无尽入口：棋盘上「${onEndless?.label ?? '—'}」，从关卡回主页「${fromLevel?.label ?? '—'}」`);
  await screenshot(client, 'phone-endless-entry');

  // And it does what it said: the round that comes back is the one that was being played.
  const returned = await evaluate(client, `
    (() => {
      const button = [...document.querySelectorAll('#view-home button')]
        .find((node) => node.textContent.includes('无尽'));
      if (!button) return false;
      button.click();
      return !document.getElementById('view-play').hidden;
    })()
  `);
  if (!returned) {
    problems.push('从主页进不去无尽玩法');
    return;
  }
  const stepAfter = await readStep(client);
  if (stepAfter !== stepBefore) {
    problems.push(`入口说继续，却没有回到那一局：步数 ${stepBefore} → ${stepAfter}`);
  }
  steps.push(`无尽入口说的是继续，也确实回到了 ${stepAfter} 步的那一局`);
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
