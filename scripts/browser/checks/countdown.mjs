/**
 * Countdown check: an unstable tile has to show its remaining steps.
 *
 * The end-to-end version of that rule: the three single atoms are switched to "unstable for 3 steps"
 * in the substance library, so whatever the opening draw happens to be, every tile on the board must
 * immediately show three remaining steps and drop to two after one move. The statuses are put back
 * afterwards so the later checks see the default library.
 *
 * The three single atoms are also forbidden from reacting for the move. Combining would replace the
 * tiles with their products, each carrying a status of its own, so "a tile that was already there
 * lost one step" only holds when the draw happens not to combine: with a real browser that failed
 * roughly one run in ten, leaving one tile at full steps next to an empty second line — the survivor
 * is the tile this move spawned and the empty row is the stable product it produced. With the three
 * atoms unable to react the board only slides, which removes the variable instead of weakening the
 * assertion.
 */

import { clickButton, clickSettingsCard, evaluate, pressKey, readStep, screenshot } from '../actions.mjs';
import { MIN_TAP } from '../config.mjs';

/** Status code of "unstable for 3 steps" in the substance library editor. */
const UNSTABLE_3 = '3';

/** Status code of the stable status used to restore the library. */
const STABLE = '1';

/** Position of the "may react" switch inside a substance row. */
const REACT_SWITCH = 1;

/** The three single atoms whose status this check edits. */
const ATOMS = Object.freeze(['C', 'H', 'O']);

/** Every direction, in the order they are tried. */
const DIRECTIONS = Object.freeze([
  ['ArrowLeft', 37],
  ['ArrowUp', 38],
  ['ArrowRight', 39],
  ['ArrowDown', 40],
]);

/**
 * Switch the single atoms to unstable, walk one step, then restore everything.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the check finished.
 */
export async function checkCountdown(client, ctx) {
  const { problems, steps } = ctx;
  await clickButton(client, '设置');
  if (!await clickSettingsCard(client, '物质库')) {
    problems.push('设置索引上打不开「物质库」');
    return;
  }
  await setAtomStatuses(client, ATOMS, UNSTABLE_3, problems);
  await setAtomReactions(client, false, problems);
  // A select inside the table is a control a phone player has to hit, and it also has to keep showing
  // the value it holds: the column may not collapse to the arrow alone.
  if (!await checkStatusControls(client, problems)) problems.push('物质库表格里没有找到状态下拉框');
  await clickButton(client, '返回设置');

  await clickButton(client, '回到对局');
  await new Promise((done) => setTimeout(done, 260));

  const before = await metas(client);
  if (before.length === 0) problems.push('把单原子改为不稳定后棋盘上没有方块');
  for (const text of before) {
    if (text !== '剩 3 步') problems.push(`不稳定方块没有显示完整剩余步数，实际「${text}」`);
  }

  // Opening tiles land in random positions, so a given direction may not move anything at all; every
  // direction is tried until the move counter really advances.
  let moved = false;
  for (const [key, code] of DIRECTIONS) {
    const stepBefore = await readStep(client);
    await pressKey(client, key, code);
    if (await readStep(client) > stepBefore) {
      moved = true;
      break;
    }
  }
  if (!moved) problems.push('四个方向都没有推进步数，无法验证倒计时');

  const after = await metas(client);
  if (!after.includes('剩 2 步')) {
    problems.push(`走一步之后剩余步数没有减少，实际 ${JSON.stringify(after)}`);
  }
  for (const text of after) {
    if (!/^剩 [123] 步$/.test(String(text))) problems.push(`不稳定方块的次行异常：「${text}」`);
  }
  // A direct signal that forbidding the single atoms from reacting really took effect: a tile that
  // cannot react can never be consumed, so the board cannot lose one.
  if (after.length < before.length) {
    problems.push(`单原子被禁止反应后棋盘方块数减少，方块仍被合成：${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  }
  steps.push(`不稳定方块：改状态后 ${JSON.stringify(before)}，走一步后 ${JSON.stringify(after)}`);
  await screenshot(client, 'phone-countdown');

  await restoreDefaults(client, problems);
}

/**
 * Read the second line of every live tile.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @returns {Promise<string[]>} One entry per live tile; empty string when the tile has no countdown.
 */
async function metas(client) {
  return evaluate(client, `
    [...document.querySelectorAll('.tile')]
      .filter((node) => !node.classList.contains('leave'))
      .map((node) => node.querySelector('.meta')?.textContent.trim() ?? '')
  `);
}

/**
 * Set the status of the given substances in the library editor.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {string[]} formulas Substance formulas.
 * @param {string} status Status code.
 * @param {string[]} problems Problem list to append to.
 * @returns {Promise<void>} Resolves when every row was edited.
 */
async function setAtomStatuses(client, formulas, status, problems) {
  for (const formula of formulas) {
    const changed = await evaluate(client, `
      (() => {
        const rows = [...document.querySelectorAll('#settings-root table.grid tbody tr')];
        const row = rows.find((item) => item.cells[0].textContent.trim() === '${formula}');
        if (!row) return '找不到单原子 ${formula} 这一行';
        const select = row.querySelector('select');
        if (!select) return '${formula} 这一行没有状态下拉框';
        select.value = '${status}';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return 'ok';
      })()
    `);
    if (changed !== 'ok') problems.push(`改物质状态失败：${changed}`);
  }
}

/**
 * Measure the status selects of the substance library table.
 *
 * The caller has to be inside the library section on a touch viewport.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {string[]} problems Problem list to append to.
 * @returns {Promise<boolean>} True when at least one select was measured.
 */
async function checkStatusControls(client, problems) {
  const measured = await evaluate(client, `
    (() => {
      const selects = [...document.querySelectorAll('#settings-root table.grid select')];
      return selects.map((node) => ({
        width: Math.round(node.getBoundingClientRect().width),
        value: node.options[node.selectedIndex]?.text ?? '',
      }));
    })()
  `);
  if (!Array.isArray(measured) || measured.length === 0) return false;
  const tooSmall = measured.filter((item) => item.width < MIN_TAP);
  for (const item of tooSmall.slice(0, 3)) {
    problems.push(`物质库状态下拉框只有 ${item.width}px 宽，当前值「${item.value}」看不见`);
  }
  return true;
}

/**
 * Switch the three single atoms between reacting and not reacting.
 *
 * The caller has to be inside the substance library section. Each row carries three permission
 * switches in a fixed order — spawn, react, product — so the wanted one is addressed by position.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {boolean} value Wanted state of the "may react" switch.
 * @param {string[]} problems Problem list to append to.
 * @returns {Promise<void>} Resolves when every row was edited.
 */
async function setAtomReactions(client, value, problems) {
  for (const formula of ATOMS) {
    const changed = await evaluate(client, `
      (() => {
        const rows = [...document.querySelectorAll('#settings-root table.grid tbody tr')];
        const row = rows.find((item) => item.cells[0].textContent.trim() === '${formula}');
        if (!row) return '找不到单原子 ${formula} 这一行';
        const boxes = [...row.querySelectorAll('input[type="checkbox"]')];
        if (boxes.length <= ${REACT_SWITCH}) return '${formula} 这一行没有可反应开关';
        const box = boxes[${REACT_SWITCH}];
        box.checked = ${value ? 'true' : 'false'};
        box.dispatchEvent(new Event('change', { bubbles: true }));
        return box.checked === ${value ? 'true' : 'false'} ? 'ok' : '开关没有落到想要的状态';
      })()
    `);
    if (changed !== 'ok') problems.push(`改物质反应权限失败：${changed}`);
  }
}

/**
 * Put the single atoms back to stable and back to reacting.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {string[]} problems Problem list to append to.
 * @returns {Promise<void>} Resolves when the defaults were restored.
 */
async function restoreDefaults(client, problems) {
  await clickButton(client, '设置');
  if (!await clickSettingsCard(client, '物质库')) {
    problems.push('恢复默认状态时打不开「物质库」');
    return;
  }
  await setAtomStatuses(client, ATOMS, STABLE, problems);
  await setAtomReactions(client, true, problems);
  await clickButton(client, '返回设置');
  await clickButton(client, '回到对局');
}
