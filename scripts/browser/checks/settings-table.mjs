/**
 * Settings table check: the tables have to stay readable on a wide screen.
 *
 * Font size, row height and column width are measured rather than guessed: a table can look correct
 * in a screenshot while being unreadable, and the row height has an upper bound as well as a lower
 * one because a touch pointer needs taller controls than a mouse does.
 */

import { clickButton, clickSettingsCard, evaluate, screenshot } from '../actions.mjs';
import { DESKTOP_VIEWPORT } from '../config.mjs';
import { settleViewport } from '../layout.mjs';

/** Row height ceiling for a coarse pointer, where controls stay at their full touch size. */
const MAX_ROW_COARSE = 68;

/** Row height ceiling for a mouse pointer. */
const MAX_ROW_FINE = 56;

/**
 * Measure the substance library table at desktop width.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the table was measured.
 */
export async function checkSettingsTable(client, ctx) {
  const { problems, steps } = ctx;
  await settleViewport(client, DESKTOP_VIEWPORT);
  await clickButton(client, '设置');
  if (await clickSettingsCard(client, '物质库')) {
    const table = await evaluate(client, `
      (() => {
        const wrap = document.querySelector('.table-wrap');
        const grid = document.querySelector('table.grid');
        if (!wrap || !grid) return { present: false };
        const head = grid.querySelector('th');
        const cell = grid.querySelector('tbody td');
        const headStyle = getComputedStyle(head);
        const cellStyle = getComputedStyle(cell);
        const row = grid.querySelector('tbody tr');
        return {
          present: true,
          fontSize: Number.parseFloat(cellStyle.fontSize),
          lineHeight: Number.parseFloat(cellStyle.lineHeight),
          headFontSize: Number.parseFloat(headStyle.fontSize),
          rowHeight: Math.round(row.getBoundingClientRect().height),
          cellPadding: cellStyle.padding,
          numbersRight: [...grid.querySelectorAll('th.num, td.num')]
            .every((node) => getComputedStyle(node).textAlign === 'right'),
          bodyWidth: Math.round(document.getElementById('settings-root').getBoundingClientRect().width),
          gridWidth: Math.round(grid.getBoundingClientRect().width),
          scrollWidth: Math.round(wrap.scrollWidth),
          clientWidth: Math.round(wrap.clientWidth),
          pointerCoarse: matchMedia('(pointer: coarse)').matches,
        };
      })()
    `);
    if (!table.present) problems.push('桌面宽屏下物质库表格没有渲染');
    else {
      if (table.fontSize < 13) problems.push(`设置表格字号只有 ${table.fontSize}px`);
      if (table.rowHeight < 30) problems.push(`设置表格行高只有 ${table.rowHeight}px，行与行太挤`);
      // A touch pointer keeps controls at their full 44px height, so the row height ceiling depends
      // on the pointer type.
      const maxRow = table.pointerCoarse ? MAX_ROW_COARSE : MAX_ROW_FINE;
      if (table.rowHeight > maxRow) problems.push(`设置表格行高达到 ${table.rowHeight}px，超过 ${maxRow}px 的宽松上限`);
      if (!table.numbersRight) problems.push('设置表格的数值列没有右对齐');
      steps.push(`桌面设置表格：字号 ${table.fontSize}px／表头 ${table.headFontSize}px，行高 ${table.rowHeight}px，内边距 ${table.cellPadding}，表格宽 ${table.gridWidth}px／内容区 ${table.bodyWidth}px，横向溢出 ${Math.max(0, table.scrollWidth - table.clientWidth)}px`);
    }
    await screenshot(client, 'settings-desktop-substances');
  } else {
    problems.push('桌面宽屏下打不开物质库分区');
  }
  await clickButton(client, '回到对局');
}
