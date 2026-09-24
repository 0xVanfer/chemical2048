/**
 * Countdown check: an unstable tile has to show its remaining steps.
 *
 * The end-to-end version of that rule: the three single atoms are switched to "unstable for 3 steps"
 * in the substance library, so whatever the opening draw happens to be, every tile on the board must
 * immediately show three remaining steps, and the tiles that survive the following moves must lose
 * one step each time. The statuses are put back afterwards so the later checks see the default
 * library.
 *
 * A tile is followed by the identity the board gives it rather than by counting the tiles on the
 * board. Forbidding the raw material from reacting keeps the board from combining at all, and that is
 * what makes one tile losing one step visible; the identity rule is what keeps the assertion honest
 * when a move does combine anyway — a merged tile is gone and its product is a new tile with a status
 * of its own, which is not the tile this rule is about. Counting tiles reads such a move as "the
 * countdown did not run" and fails roughly one run in ten.
 */

import { clickButton, clickSettingsCard, evaluate, pressKey, readStep, screenshot } from '../actions.mjs';
import { MIN_TAP } from '../config.mjs';

/** Status code of "unstable for 3 steps" in the substance library editor. */
const UNSTABLE_3 = '3';

/** Status code of the stable status used to restore the library. */
const STABLE = '1';

/** How many moves the check is willing to make to observe one tile losing a step. */
const ATTEMPTS = 4;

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
 * Switch the single atoms to unstable, walk a few steps, then restore everything.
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

  await clickButton(client, '进入对局');
  await new Promise((done) => setTimeout(done, 260));

  const opening = await tiles(client);
  if (opening.length === 0) problems.push('把单原子改为不稳定后棋盘上没有方块');
  // Only the substances this check edited are read here. An edit of the substance library remaps the
  // board instead of restarting the round, so the board may still carry what earlier checks built,
  // and a product is a substance of its own with a status of its own.
  const atoms = opening.filter((tile) => ATOMS.includes(tile.formula));
  if (atoms.length === 0) problems.push('把单原子改为不稳定后棋盘上没有单原子方块');
  for (const tile of atoms) {
    if (tile.text !== '剩 3 步') problems.push(`不稳定方块没有显示完整剩余步数，实际「${tile.text}」`);
  }

  // Opening tiles land in random positions, so a given direction may not move anything at all; every
  // direction is tried until the move counter really advances. A move that happens to merge the two
  // tiles on the board leaves no surviving tile to read, so the check keeps moving until it has seen
  // one tile lose a step.
  let moved = 0;
  let decremented = 0;
  let last = opening;
  while (moved < ATTEMPTS && decremented === 0) {
    const before = await tiles(client);
    if (!await moveOnce(client)) break;
    moved += 1;
    last = await tiles(client);
    decremented += countDecrements(before, last, problems);
  }
  if (moved === 0) problems.push('四个方向都没有推进步数，无法验证倒计时');
  if (moved > 0 && decremented === 0) problems.push(`连续 ${moved} 步都没有观察到方块剩余步数减少`);
  // A stable tile keeps its second line empty, which is the whole point of the line: a tile that does
  // carry a countdown has to spell it out.
  for (const tile of last) {
    if (tile.text !== '' && !/^剩 [123] 步$/.test(String(tile.text))) {
      problems.push(`不稳定方块的次行异常：「${tile.text}」`);
    }
  }
  steps.push(
    `不稳定方块：开局 ${JSON.stringify(opening.map((tile) => tile.text))}，`
    + `走 ${moved} 步后 ${JSON.stringify(last.map((tile) => tile.text))}，${decremented} 个方块按步减少`,
  );
  await screenshot(client, 'phone-countdown');

  await restoreDefaults(client, problems);
}

/**
 * Read every live tile with the identity, the formula and the countdown line it currently shows.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @returns {Promise<Array<{id: string, formula: string, text: string}>>} One entry per live tile, in
 *   board order.
 */
async function tiles(client) {
  return evaluate(client, `
    [...document.querySelectorAll('.tile')]
      .filter((node) => !node.classList.contains('leave'))
      .map((node) => ({
        id: node.getAttribute('data-tile-id') ?? '',
        formula: node.querySelector('.formula')?.textContent.trim() ?? '',
        text: node.querySelector('.meta')?.textContent.trim() ?? '',
      }))
  `);
}

/**
 * Count the tiles that lost one step, reporting every tile that did not.
 *
 * A tile that is absent from `after` was consumed by a merge or expired, and neither is a countdown
 * failure. A tile that is still there has to show one step less than it did.
 *
 * @param {Array<{id: string, text: string}>} before Tiles read before the move.
 * @param {Array<{id: string, text: string}>} after Tiles read after the move.
 * @param {string[]} problems Problem list to append to.
 * @returns {number} Number of tiles that were observed losing a step.
 */
function countDecrements(before, after, problems) {
  const current = new Map(after.map((tile) => [tile.id, tile.text]));
  let decremented = 0;
  for (const tile of before) {
    const shown = current.get(tile.id);
    if (shown === undefined) continue;
    // A stable tile has no countdown line and nothing to run out, so it is read nowhere.
    if (tile.text === '') continue;
    const match = /^剩 (\d+) 步$/.exec(tile.text);
    if (!match) {
      problems.push(`不稳定方块的次行在移动前就是异常值：「${tile.text}」`);
      continue;
    }
    const remaining = Number(match[1]);
    if (remaining === 1) {
      problems.push('只剩 1 步的方块走过一步之后仍然留在棋盘上');
      continue;
    }
    if (shown === `剩 ${remaining - 1} 步`) decremented += 1;
    else problems.push(`方块剩余步数没有按步减少：移动前「${tile.text}」，移动后「${shown}」`);
  }
  return decremented;
}

/**
 * Make one move in the first direction that advances the step counter.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @returns {Promise<boolean>} True when a move was made.
 */
async function moveOnce(client) {
  for (const [key, code] of DIRECTIONS) {
    const stepBefore = await readStep(client);
    await pressKey(client, key, code);
    if (await readStep(client) > stepBefore) return true;
  }
  return false;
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
        if (boxes.length < 2) return '${formula} 这一行没有可反应开关';
        const box = boxes[1];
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
  await clickButton(client, '进入对局');
}
