/**
 * Page interactions.
 *
 * Every action goes through the real input domains rather than through a DOM shim, because the point
 * of this check is to exercise the same paths a player does: a real key event, a real touch swipe, a
 * real double click. The settle delays after each action are part of the contract — the interface
 * animates, and measuring before it has finished would report the previous state.
 */

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { outputDir } from './config.mjs';

/**
 * Evaluate an expression in the page and return its value.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @param {string} expression JavaScript expression.
 * @returns {Promise<unknown>} Evaluation result.
 */
export async function evaluate(client, expression) {
  const result = await client.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(`页面表达式异常：${result.exceptionDetails.exception?.description ?? '未知错误'}`);
  }
  return result.result.value;
}

/**
 * Press a key through the input domain.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @param {string} key Key name such as "ArrowLeft".
 * @param {number} [code] Virtual key code.
 * @returns {Promise<void>} Resolves after the key was pressed and released.
 */
export async function pressKey(client, key, code) {
  const common = { key, code: key, windowsVirtualKeyCode: code ?? 0, nativeVirtualKeyCode: code ?? 0 };
  await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...common });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', ...common });
  await new Promise((done) => setTimeout(done, 160));
}

/**
 * Click an element selected by text content.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @param {string} text Button text.
 * @returns {Promise<boolean>} True when a button was clicked.
 */
export async function clickButton(client, text) {
  const clicked = await evaluate(client, `
    (() => {
      const button = [...document.querySelectorAll('button')]
        .find((node) => node.textContent.trim() === ${JSON.stringify(text)});
      if (!button) return false;
      button.click();
      return true;
    })()
  `);
  await new Promise((done) => setTimeout(done, 320));
  return Boolean(clicked);
}

/**
 * Click a settings card by its title.
 *
 * A card contains a title and a summary, so its text content is never equal to the title; the
 * click has to look at the title element inside the card.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @param {string} name Card title.
 * @returns {Promise<boolean>} True when a card was clicked.
 */
export async function clickSettingsCard(client, name) {
  const clicked = await evaluate(client, `
    (() => {
      const card = [...document.querySelectorAll('.settings-card')]
        .find((node) => node.querySelector('.name')?.textContent.trim() === ${JSON.stringify(name)});
      if (!card) return false;
      card.click();
      return true;
    })()
  `);
  await new Promise((done) => setTimeout(done, 320));
  return Boolean(clicked);
}

/**
 * Drag from one point to another with real touch events.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @param {{x: number, y: number}} from Start point.
 * @param {{x: number, y: number}} to End point.
 * @returns {Promise<void>} Resolves after the gesture.
 */
export async function touchSwipe(client, from, to) {
  const point = (x, y) => [{ x, y, radiusX: 12, radiusY: 12, force: 1 }];
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from.x, from.y) });
  for (let step = 1; step <= 5; step += 1) {
    const ratio = step / 5;
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: point(
        Math.round(from.x + (to.x - from.x) * ratio),
        Math.round(from.y + (to.y - from.y) * ratio),
      ),
    });
    await new Promise((done) => setTimeout(done, 16));
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise((done) => setTimeout(done, 240));
}

/**
 * Send a real double click at a point.
 *
 * A touch swipe and a double tap are distinguished by pointer timing rather than by a separate API,
 * so the two presses have to arrive through the mouse input domain with ascending click counts.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @param {{x: number, y: number}} point Target point.
 * @returns {Promise<void>} Resolves after the gesture.
 */
export async function doubleClick(client, point) {
  for (const clickCount of [1, 2]) {
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount,
    });
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount,
    });
  }
  await new Promise((done) => setTimeout(done, 260));
}

/**
 * Capture a screenshot.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @param {string} name File name without extension.
 * @returns {Promise<string>} Written file path.
 */
export async function screenshot(client, name) {
  const result = await client.send('Page.captureScreenshot', { format: 'png' });
  const file = join(outputDir, `${name}.png`);
  await writeFile(file, Buffer.from(result.data, 'base64'));
  return file;
}

/**
 * Read the step counter from the page.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @returns {Promise<number>} Step count, or -1 when unavailable.
 */
export async function readStep(client) {
  return evaluate(client, `
    (() => {
      const stat = [...document.querySelectorAll('#hud .stat')]
        .find((node) => node.querySelector('.label')?.textContent === '步数');
      return stat ? Number.parseInt(stat.querySelector('.value').textContent.replace(/[^0-9]/g, ''), 10) : -1;
    })()
  `);
}
