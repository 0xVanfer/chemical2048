/**
 * Modal dialogs.
 *
 * Every editor and every confirmation uses the same modal shell so that the interface stays
 * consistent. A modal returns a handle with a close method, and the helper dialogs return
 * promises so callers can await a decision.
 */

import { clear, el } from './dom.js';

const root = () => document.getElementById('modal-root');

/**
 * Open a modal dialog.
 *
 * @param {object} input Dialog input.
 * @param {string} input.title Dialog title.
 * @param {string} [input.subtitle] One line description.
 * @param {HTMLElement|HTMLElement[]} [input.body] Body content.
 * @param {HTMLElement[]} [input.actions] Footer buttons.
 * @param {number} [input.width] Maximum width in pixels.
 * @param {() => void} [input.onClose] Called after the dialog closed.
 * @returns {{ close: () => void, element: HTMLElement }} Dialog handle.
 */
export function openModal(input) {
  const host = root();
  const body = el('div.body', {
    children: Array.isArray(input.body) ? input.body : [input.body ?? el('div')],
  });
  const handle = {
    close: () => {
      backdrop.remove();
      input.onClose?.();
    },
    element: null,
  };

  const modal = el('div.modal', {
    style: { '--modal-width': `${input.width ?? 720}px` },
    children: [
      el('header', {
        children: [
          el('div', {
            children: [
              el('h2', { text: input.title }),
              input.subtitle ? el('p', { text: input.subtitle }) : null,
            ],
          }),
          el('button.close', {
            text: '×',
            attrs: { type: 'button', 'aria-label': '关闭' },
            on: { click: () => handle.close() },
          }),
        ],
      }),
      body,
      input.actions?.length
        ? el('footer', { children: [el('div.spacer'), ...input.actions] })
        : null,
    ],
  });

  const backdrop = el('div.modal-backdrop', {
    children: [modal],
    on: {
      click: (event) => {
        if (event.target === backdrop) handle.close();
      },
      keydown: (event) => {
        if (event.key === 'Escape') handle.close();
      },
    },
  });

  host.append(backdrop);
  handle.element = modal;
  return handle;
}

/**
 * Ask the player to confirm an action.
 *
 * @param {object} input Confirmation input.
 * @param {string} input.title Dialog title.
 * @param {string} input.message Explanation text.
 * @param {string} [input.confirmText] Confirm button label.
 * @param {string} [input.cancelText] Cancel button label.
 * @param {boolean} [input.danger] Style the confirm button as dangerous.
 * @returns {Promise<boolean>} True when confirmed.
 */
export function confirmDialog(input) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      handle.close();
    };
    const handle = openModal({
      title: input.title,
      width: 460,
      body: [el('p.hint', { text: input.message })],
      actions: [
        el('button', { text: input.cancelText ?? '取消', on: { click: () => finish(false) } }),
        el('button', {
          text: input.confirmText ?? '确定',
          class: input.danger ? 'danger' : 'primary',
          on: { click: () => finish(true) },
        }),
      ],
      onClose: () => finish(false),
    });
  });
}

/**
 * Ask the player to type a value.
 *
 * @param {object} input Prompt input.
 * @param {string} input.title Dialog title.
 * @param {string} [input.label] Input label.
 * @param {string} [input.value] Initial value.
 * @param {string} [input.placeholder] Placeholder text.
 * @param {string} [input.hint] Hint text below the input.
 * @param {boolean} [input.multiline] Use a textarea instead of an input.
 * @param {boolean} [input.mono] Use the monospace style.
 * @returns {Promise<string|null>} Entered text, or null when cancelled.
 */
export function promptDialog(input) {
  return new Promise((resolve) => {
    let settled = false;
    const control = input.multiline
      ? el('textarea', { class: input.mono ? 'code' : '', attrs: { placeholder: input.placeholder ?? '' } })
      : el('input', { class: input.mono ? 'mono' : '', attrs: { type: 'text', placeholder: input.placeholder ?? '' } });
    control.value = input.value ?? '';

    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      handle.close();
    };
    const handle = openModal({
      title: input.title,
      width: 560,
      body: [
        input.label ? el('div.field', { children: [el('span.label', { text: input.label }), control] }) : control,
        input.hint ? el('p.hint', { text: input.hint }) : null,
      ],
      actions: [
        el('button', { text: '取消', on: { click: () => finish(null) } }),
        el('button', { text: '确定', class: 'primary', on: { click: () => finish(control.value) } }),
      ],
      onClose: () => finish(null),
    });
    window.setTimeout(() => control.focus(), 30);
  });
}

/**
 * Close every open dialog, used by tests.
 *
 * @returns {void}
 */
export function closeAllModals() {
  clear(root());
}
