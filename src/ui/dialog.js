/**
 * Confirmation, input and content dialogs.
 *
 * The first two are the only interruptions that exist purely for decisions that must be answered
 * before anything else happens (deleting a saved preset, choosing how an imported configuration
 * merges). Everything that merely configures the game is a settings page instead, so no
 * configuration surface is ever drawn on top of the running board.
 *
 * The content dialog is read only: it is used for the mini lesson a double click opens on a
 * tile. It never changes the game, so it can be dismissed by tapping anywhere outside it.
 *
 * The scrim is a flat translucent layer without any blur, and on narrow screens the dialog docks
 * to the bottom of the viewport with full width buttons, which keeps it usable on a phone.
 */

import { clear, el } from './dom.js';

const root = () => document.getElementById('dialog-root');

/**
 * Open a dialog.
 *
 * @param {object} input Dialog input.
 * @param {string} input.title Dialog title.
 * @param {string} [input.subtitle] One line description.
 * @param {HTMLElement[]} [input.body] Body content.
 * @param {HTMLElement[]} [input.actions] Footer buttons.
 * @param {number} [input.width] Maximum width in pixels on wide screens.
 * @param {() => void} [input.onClose] Called after the dialog closed.
 * @returns {{ close: () => void, element: HTMLElement }} Dialog handle.
 */
function openDialog(input) {
  const host = root();
  const handle = {
    close: () => {
      scrim.remove();
      input.onClose?.();
    },
    element: null,
  };

  const dialog = el('div.dialog', {
    style: { '--dialog-width': `${input.width ?? 460}px` },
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
      el('div.body', { children: input.body ?? [] }),
      input.actions?.length
        ? el('footer', { children: [el('div.spacer'), ...input.actions] })
        : null,
    ],
  });

  const scrim = el('div.dialog-scrim', {
    children: [dialog],
    on: {
      click: (event) => {
        if (event.target === scrim) handle.close();
      },
      keydown: (event) => {
        if (event.key === 'Escape') handle.close();
      },
    },
  });

  host.append(scrim);
  handle.element = dialog;
  return handle;
}

/**
 * Open a read only dialog with arbitrary content.
 *
 * @param {object} input Dialog input.
 * @param {string} input.title Dialog title.
 * @param {string} [input.subtitle] One line description.
 * @param {HTMLElement[]} [input.body] Body content.
 * @param {number} [input.width] Maximum width in pixels on wide screens.
 * @returns {{ close: () => void, element: HTMLElement }} Dialog handle.
 */
export function contentDialog(input) {
  // The handle only exists after openDialog returns, and the button is clicked long after that,
  // so the closure reads the assigned handle instead of the initial null.
  let handle = null;
  handle = openDialog({
    title: input.title,
    subtitle: input.subtitle,
    width: input.width ?? 520,
    body: input.body ?? [],
    actions: [el('button', {
      text: '知道了',
      class: 'primary',
      on: { click: () => handle.close() },
    })],
  });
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
    /** Resolve once, then close the dialog. */
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      handle.close();
    };
    const handle = openDialog({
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

    /** Resolve once, then close the dialog. */
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      handle.close();
    };
    const handle = openDialog({
      title: input.title,
      width: 560,
      body: [
        input.label ? el('div.field', { children: [el('span.label', { text: input.label }), control] }) : control,
        input.hint ? el('p.hint', { text: input.hint }) : null,
      ].filter(Boolean),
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
 * Close every open dialog, used when the view changes.
 *
 * @returns {void}
 */
export function closeDialogs() {
  clear(root());
}
