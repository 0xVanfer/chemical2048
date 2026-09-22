/**
 * Settings index check: settings must be a page of their own.
 *
 * The interface was rewritten because settings used to be drawn on top of a running board. This pass
 * asserts the shape that replaced it: opening settings takes the board out of the layout entirely,
 * every section can be opened from the index, and going back restores a playable board.
 *
 * It returns whether settings could be opened at all, because the checks that follow it operate
 * inside settings and would only report knock-on failures if the entry point itself is broken.
 */

import { clickButton, clickSettingsCard, evaluate, screenshot } from '../actions.mjs';
import { MIN_CELL, SECTIONS } from '../config.mjs';

/**
 * Open settings and walk every section.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<boolean>} True when settings opened and the index was walked.
 */
export async function checkSettingsIndex(client, ctx) {
  const { problems, steps } = ctx;
  if (!await clickButton(client, '设置')) {
    problems.push('找不到「设置」入口');
    return false;
  }

  const settingsOpen = await evaluate(client, `
    (() => {
      const play = document.getElementById('view-play');
      const settings = document.getElementById('settings-root');
      return {
        playHidden: play.hidden,
        settingsHidden: settings.hidden,
        boardHeight: Math.round(document.querySelector('.board-shell').getBoundingClientRect().height),
        cards: [...settings.querySelectorAll('.settings-card')].map((node) => node.querySelector('.name').textContent),
        bodyScroll: document.documentElement.scrollHeight,
        viewportHeight: innerHeight,
      };
    })()
  `);
  if (!settingsOpen.playHidden) problems.push('进入设置后游戏视图仍然参与显示');
  if (settingsOpen.settingsHidden) problems.push('设置视图没有显示');
  if (settingsOpen.boardHeight !== 0) problems.push(`进入设置后棋盘仍然占据 ${settingsOpen.boardHeight}px`);
  if (settingsOpen.cards.length !== SECTIONS.length) {
    problems.push(`设置分区应当是 ${SECTIONS.length} 项，实际 ${settingsOpen.cards.length}`);
  }
  if (settingsOpen.bodyScroll > settingsOpen.viewportHeight + 1) {
    problems.push(`设置页把整页撑出滚动 ${settingsOpen.bodyScroll} > ${settingsOpen.viewportHeight}`);
  }
  steps.push(`设置页：分区 ${settingsOpen.cards.join('、')}`);
  await screenshot(client, 'settings-index');

  for (const [name, expected] of SECTIONS) {
    const opened = await clickSettingsCard(client, name);
    if (!opened) {
      problems.push(`设置索引里找不到「${name}」`);
      continue;
    }
    await new Promise((done) => setTimeout(done, 260));
    const section = await evaluate(client, `
      (() => {
        const settings = document.getElementById('settings-root');
        const board = document.querySelector('.board-shell').getBoundingClientRect().height;
        return {
          // The window is large enough to reach past the section's own introduction: a long hint
          // block in front of the content used to push the checked phrase out of a 600 character
          // slice, which made the check report a healthy section as broken.
          text: settings.innerText.slice(0, 4000),
          // The panel has to render a body of its own: a section whose description is shown but whose
          // content is missing would otherwise pass on the description alone.
          bodyText: (settings.querySelector('.section-body')?.innerText ?? '').replace(/\s+/g, ' ').trim().length,
          rows: settings.querySelectorAll('table.grid tbody tr').length,
          boardHeight: Math.round(board),
          playHidden: document.getElementById('view-play').hidden,
        };
      })()
    `);
    if (!section.text.includes(expected)) problems.push(`「${name}」分区内容异常，未包含「${expected}」`);
    if (section.bodyText < 40) problems.push(`「${name}」分区的正文为空（${section.bodyText} 字）`);
    if (section.boardHeight !== 0) problems.push(`「${name}」分区下棋盘仍然占据 ${section.boardHeight}px`);
    if (!section.playHidden) problems.push(`「${name}」分区下游戏视图仍然显示`);
    steps.push(`${name}：表格 ${section.rows} 行`);
    await screenshot(client, `settings-${name.replace(/[^\w]/g, '')}`);
    // Back to the index, ready to open the next one.
    await clickButton(client, '返回设置');
  }

  await clickButton(client, '进入对局');
  const backToGame = await evaluate(client, `
    (() => ({
      playHidden: document.getElementById('view-play').hidden,
      settingsHidden: document.getElementById('settings-root').hidden,
      tiles: document.querySelectorAll('.tile').length,
      cell: Number.parseFloat(getComputedStyle(document.querySelector('.board')).getPropertyValue('--cell')) || 0,
    }))()
  `);
  if (backToGame.playHidden || !backToGame.settingsHidden) problems.push('返回对局后视图切换不正确');
  if (backToGame.tiles < 1) problems.push('返回对局后棋盘上没有方块');
  if (backToGame.cell < MIN_CELL.mobile) problems.push(`返回对局后格子缩水到 ${backToGame.cell}px`);
  steps.push(`返回对局：棋盘重新渲染 ${backToGame.tiles} 个方块，格子 ${backToGame.cell}px`);
  await screenshot(client, 'phone-back-to-game');
  return true;
}
