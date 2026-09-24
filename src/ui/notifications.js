/**
 * Notification stack.
 *
 * Notifications appear in the bottom right corner, at most four at a time, stacked
 * vertically without overlapping. Each carries a countdown bar and can be closed by hand.
 * Durations follow the frontend guidelines: success 3s, info 4s, warning 5s, error 6s.
 *
 * The stack sits above the game controls rather than over them, and a notification itself never
 * accepts pointer input: it can hang over the board, and a swipe that starts there still has to
 * reach the board. Only the close button is clickable, so dismissal is always deliberate and the
 * auto dismiss timer never needs to be paused.
 *
 * The full technical detail of a failure is always printed to the console; the bubble only
 * shows a short title and a single line of explanation.
 */

import { clear, el } from './dom.js?v=a514e99e58';

/** Maximum number of notifications kept on screen. */
const MAX_VISIBLE = 4;

/** Auto dismiss duration per kind, in milliseconds. */
const DURATIONS = Object.freeze({
  success: 3000,
  info: 4000,
  warn: 5000,
  error: 6000,
});

let stack = null;

/**
 * Resolve the toast container, creating it when the document has none.
 *
 * @returns {HTMLElement} Toast container.
 */
function container() {
  if (stack && document.body.contains(stack)) return stack;
  stack = document.getElementById('toast-stack');
  if (!stack) {
    stack = el('div.toast-stack', { attrs: { 'aria-live': 'polite' } });
    document.body.append(stack);
  }
  return stack;
}

/**
 * Show one notification.
 *
 * @param {'success'|'info'|'warn'|'error'} kind Notification kind.
 * @param {string} title Short title.
 * @param {string} [detail] One line explanation.
 * @returns {HTMLElement} The created notification.
 */
export function notify(kind, title, detail = '') {
  const host = container();
  while (host.children.length >= MAX_VISIBLE) host.firstElementChild.remove();
  const duration = DURATIONS[kind] ?? DURATIONS.info;

  const progress = el('div.bar', { style: { animationDuration: `${duration}ms` } });
  const toast = el('div.toast', {
    class: kind,
    children: [
      el('div.title', { text: title }),
      detail ? el('div.detail', { text: detail }) : null,
      progress,
      el('button.close', {
        text: '×',
        attrs: { type: 'button', 'aria-label': '关闭通知' },
        on: { click: () => dismiss(toast) },
      }),
    ],
  });

  host.append(toast);
  window.setTimeout(() => dismiss(toast), duration);
  return toast;
}

/**
 * Close a notification.
 *
 * @param {HTMLElement} toast Notification element.
 * @returns {void}
 */
function dismiss(toast) {
  if (!toast.isConnected) return;
  toast.style.transition = 'opacity 140ms ease, transform 140ms ease';
  toast.style.opacity = '0';
  toast.style.transform = 'translateY(6px)';
  window.setTimeout(() => toast.remove(), 150);
}

/**
 * Turn any thrown value into a sentence.
 *
 * An event handler or a rejected promise can carry anything, and `String(value)` turns the
 * interesting ones into "[object Object]" — a bubble that says nothing the reader can act on. The
 * message field is therefore preferred, and an object without one is shown as its own shape rather
 * than as its type.
 *
 * @param {unknown} error Thrown value.
 * @returns {string} Readable text.
 */
function describeError(error) {
  if (error instanceof Error) return error.message;
  if (error === null || error === undefined) return '';
  if (typeof error === 'object') {
    if (typeof error.message === 'string' && error.message) return error.message;
    try {
      const text = JSON.stringify(error);
      if (text && text !== '{}') return text.slice(0, 200);
    } catch {
      // A value that cannot be serialised (a cycle, a proxy) still has a printable form.
    }
  }
  return String(error);
}

/**
 * Report an error.
 *
 * The full error object, including its stack, is printed to the console; the bubble stays
 * short on purpose.
 *
 * @param {string} title Short title.
 * @param {unknown} error Error or message.
 * @param {string} [detail] Additional one line explanation.
 * @returns {void}
 */
export function notifyError(title, error, detail = '') {
  const message = describeError(error);
  if (error instanceof Error) console.error(title, error);
  else console.error(title, message);
  notify('error', title, detail || message);
}

/**
 * Clear every notification, used by the tests and when a new game starts.
 *
 * @returns {void}
 */
export function clearNotifications() {
  clear(container());
}
