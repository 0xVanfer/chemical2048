/**
 * Rotation check: turning the phone has to re-fit the board.
 *
 * The board recomputes itself from the stage box, so a rotation is the case where a stale
 * measurement is most visible. Checking only that the board still fits would miss a board that shrank
 * into a corner, so the board also has to fill the stage along at least one axis.
 */

import { evaluate } from '../actions.mjs';
import { PHONE_LANDSCAPE, PHONE_VIEWPORT } from '../config.mjs';
import { settleViewport } from '../layout.mjs';

/**
 * Rotate between portrait and landscape and assert the board follows.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the rotation sequence finished.
 */
export async function checkRotation(client, ctx) {
  const { problems, steps } = ctx;
  const rotation = [];
  for (const viewport of [PHONE_LANDSCAPE, PHONE_VIEWPORT, PHONE_LANDSCAPE]) {
    const ok = await settleViewport(client, viewport);
    const now = await evaluate(client, `
      (() => {
        const board = document.querySelector('.board').getBoundingClientRect();
        const shell = document.querySelector('.board-shell');
        const stage = document.querySelector('.stage').getBoundingClientRect();
        const padding = Number.parseFloat(getComputedStyle(shell).paddingLeft) || 0;
        return {
          cell: Number.parseFloat(getComputedStyle(document.querySelector('.board')).getPropertyValue('--cell')) || 0,
          gap: Number.parseFloat(getComputedStyle(document.querySelector('.board')).getPropertyValue('--gap')) || 0,
          w: Math.round(board.width),
          h: Math.round(board.height),
          vh: innerHeight,
          stage: { w: Math.round(stage.width), h: Math.round(stage.height) },
          padding,
        };
      })()
    `);
    // The board has to be recomputed for the new space: shell and board together fill the stage, and
    // at least one axis must reach its limit. Only checking "it fits" would miss a board that shrank
    // into a corner after the rotation.
    const usedW = now.w + now.padding * 2;
    const usedH = now.h + now.padding * 2;
    const slackW = now.stage.w - usedW;
    const slackH = now.stage.h - usedH;
    const slack = Math.min(slackW, slackH);
    const stepSize = now.cell + now.gap;
    rotation.push(`${viewport.width}×${viewport.height} → 格子 ${now.cell}px，棋盘 ${now.w}×${now.h}，舞台 ${now.stage.w}×${now.stage.h}，剩余 ${slackW}×${slackH}`);
    if (!ok) problems.push(`旋转到 ${viewport.width}×${viewport.height} 后棋盘没有重新贴合可用空间`);
    if (now.h > now.vh + 1) problems.push(`旋转到 ${viewport.width}×${viewport.height} 后棋盘高度 ${now.h} 超出视口 ${now.vh}`);
    if (slack < -1) problems.push(`旋转到 ${viewport.width}×${viewport.height} 后棋盘溢出舞台：舞台 ${now.stage.w}×${now.stage.h}，占用 ${usedW}×${usedH}`);
    else if (slack >= stepSize + 1) problems.push(`旋转到 ${viewport.width}×${viewport.height} 后棋盘没有贴合舞台：剩余 ${slack}px，一个格子加间距才 ${stepSize}px`);
  }
  await settleViewport(client, PHONE_VIEWPORT);
  steps.push(`旋转手机：${rotation.join('；')}`);
}
