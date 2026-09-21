/**
 * Viewport check: what every build has to survive at every size.
 *
 * These are the hard requirements the frontend guidelines state, so they are asserted at each
 * viewport from the smallest phone to a wide desktop rather than only at the size the developer
 * happens to use.
 */

import { screenshot } from '../actions.mjs';
import { MIN_CELL, MIN_TAP, VIEWPORTS } from '../config.mjs';
import { probeLayout, settleViewport } from '../layout.mjs';

/**
 * Walk every viewport and assert the board stays visible, readable and quiet.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when every viewport was checked.
 */
export async function checkViewports(client, ctx) {
  const { problems, steps } = ctx;
  for (const viewport of VIEWPORTS) {
    const settled = await settleViewport(client, viewport);
    const label = `${viewport.name} ${viewport.width}×${viewport.height}`;
    if (!settled) problems.push(`${label}：棋盘在 6 秒内没有按新视口重新计算尺寸`);
    const layout = await probeLayout(client);

    if (layout.playHidden) problems.push(`${label}：游戏视图没有显示`);
    if (layout.cells < 16) problems.push(`${label}：棋盘格子只有 ${layout.cells} 个`);
    if (layout.overlays !== 0) problems.push(`${label}：棋盘点上存在 ${layout.overlays} 个覆盖层`);
    if (layout.covered) problems.push(`${label}：棋盘中心被「${layout.topAtCentre}」遮住`);
    if (layout.tiles < 1) problems.push(`${label}：棋盘上没有方块`);
    if (!layout.tileVisible) problems.push(`${label}：方块被遮挡或没有渲染（命中 ${layout.tileHit ?? '无'}）`);
    if (layout.tileOpacity === '0') problems.push(`${label}：方块完全透明`);

    const minCell = viewport.mobile ? MIN_CELL.mobile : MIN_CELL.desktop;
    if (layout.cell < minCell) problems.push(`${label}：格子仅 ${layout.cell}px，小于要求的 ${minCell}px`);

    if (layout.board.w > layout.shell.w || layout.board.h > layout.shell.h) {
      problems.push(`${label}：棋盘溢出容器，棋盘 ${layout.board.w}×${layout.board.h}，容器 ${layout.shell.w}×${layout.shell.h}`);
    }
    if (layout.board.x < 0 || layout.board.y < 0
      || layout.board.right > viewport.width || layout.board.bottom > viewport.height) {
      problems.push(`${label}：棋盘超出可视区域 ${JSON.stringify(layout.board)}`);
    }
    if (layout.document.scrollHeight > viewport.height + 1) {
      problems.push(`${label}：页面自身出现纵向滚动 ${layout.document.scrollHeight} > ${viewport.height}`);
    }
    if (layout.document.scrollWidth > viewport.width + 1) {
      problems.push(`${label}：页面出现横向滚动 ${layout.document.scrollWidth} > ${viewport.width}`);
    }
    if (layout.bannerPresent) problems.push(`${label}：页面上仍然存在对局结果提示元素`);
    if (layout.toasts !== 0) problems.push(`${label}：对局界面出现了 ${layout.toasts} 条通知`);
    for (const text of layout.tileText) {
      if (/原子/.test(text)) problems.push(`${label}：方块显示了原子数量「${text}」`);
    }
    for (const meta of layout.tileMeta) {
      if (meta === null) problems.push(`${label}：方块缺少次行元素`);
      else if (!/^(?:|剩 \d+ 步)$/.test(meta)) problems.push(`${label}：方块次行只能是「剩 N 步」或留空，实际「${meta}」`);
    }
    // Exactly the two statistics a player can act on must be present at every viewport. The board
    // occupancy and the depth of the target family are deliberately not among them, and this is the
    // place that keeps them from creeping back in.
    const expectedStats = ['步数', '最高产物'];
    if (layout.statLabels.join('|') !== expectedStats.join('|')) {
      problems.push(`${label}：信息区统计不符合预期，实际 ${JSON.stringify(layout.statLabels)}`);
    }
    if (viewport.mobile && layout.smallButtons.length > 0) {
      problems.push(`${label}：触控目标小于 ${MIN_TAP}px → ${layout.smallButtons.join('、')}`);
    }

    steps.push(`${label}：格子 ${layout.cell}px，棋盘 ${layout.board.w}×${layout.board.h}，方块 ${layout.tiles} 个，页内滚动 ${layout.document.scrollHeight}/${viewport.height}${layout.pointerCoarse ? '（触摸指针）' : ''}`);
    await screenshot(client, `viewport-${viewport.name}`);
  }
}
