/**
 * Feedback check: a configuration notification has to stay out of the way.
 *
 * Notifications may appear while configuring, but they must stay inside the viewport and must not
 * intercept pointer events. Loading a preset is used to raise one because it always succeeds, so a
 * browser refusing clipboard access cannot leave console noise behind and mask the result.
 */

import { clickButton, clickSettingsCard, evaluate } from '../actions.mjs';

/**
 * Raise a configuration notification and assert where it lands.
 *
 * @param {import('../cdp.mjs').CdpClient} client Protocol client.
 * @param {{problems: string[], steps: string[]}} ctx Check context.
 * @returns {Promise<void>} Resolves when the notification was checked.
 */
export async function checkFeedback(client, ctx) {
  const { problems, steps } = ctx;
  await clickButton(client, '设置');
  if (!await clickSettingsCard(client, '默认配置与预设')) {
    problems.push('设置索引上打不开「默认配置与预设」');
    return;
  }

  const loaded = await evaluate(client, `
    (() => {
      const card = document.querySelector('.preset-card');
      if (!card) return false;
      card.click();
      return true;
    })()
  `);
  if (!loaded) problems.push('预设分区里没有可载入的预设卡片');
  await new Promise((done) => setTimeout(done, 320));
  const toast = await evaluate(client, `
    (() => {
      const node = document.querySelector('.toast');
      if (!node) return { present: false };
      const box = node.getBoundingClientRect();
      return {
        present: true,
        inside: box.left >= -1 && box.top >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1,
        pointerEvents: getComputedStyle(node).pointerEvents,
        box: { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) },
      };
    })()
  `);
  if (!toast.present) problems.push('配置反馈没有出现通知，无法确认反馈通道仍然可用');
  else {
    if (!toast.inside) problems.push(`通知越出视口：${JSON.stringify(toast.box)}`);
    if (toast.pointerEvents !== 'none') problems.push(`通知会拦截指针事件（pointer-events: ${toast.pointerEvents}）`);
    steps.push(`配置反馈通知：${JSON.stringify(toast.box)}，指针事件 ${toast.pointerEvents}`);
  }
  await clickButton(client, '进入对局');
}
