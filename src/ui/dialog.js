/**
 * Confirmation, input and content dialogs.
 *
 * The first two are the only interruptions that exist purely for decisions that must be answered
 * before anything else happens (deleting a saved preset, choosing how an imported configuration
 * merges). Everything that merely configures the game is a settings page instead, so no
 * configuration surface is ever drawn on top of the running board.
 *
 * The content dialog is read only: it is used for the mini lesson a double click opens on a tile
 * and for the rules of the running round. It never changes the game, so it can be dismissed by
 * tapping anywhere outside it.
 *
 * The scrim is a flat translucent layer without any blur, and on narrow screens the dialog docks
 * to the bottom of the viewport with full width buttons, which keeps it usable on a phone.
 */

import { checkbox, clear, el } from './dom.js?v=a514e99e58';

const root = () => document.getElementById('dialog-root');

/** Counter behind the ids that tie a dialog to the label describing it. */
let titleSeq = 0;

/**
 * Give a dialog title an id of its own.
 *
 * The id is what `aria-labelledby` points at, so a screen reader announces the question the dialog
 * is asking instead of reading the buttons first. A counter is enough: titles live for the life of
 * one document and a dialog is never cloned.
 *
 * @returns {string} Element id.
 */
function nextTitleId() {
  titleSeq += 1;
  return `dialog-title-${titleSeq}`;
}

/**
 * List the controls inside a dialog that a Tab press can land on.
 *
 * Disabled controls are skipped and everything else is taken at face value: the list is used to wrap
 * focus around inside the dialog, so a control that turns out not to be focusable only leaves focus
 * where it already was.
 *
 * @param {HTMLElement} node Dialog element.
 * @returns {HTMLElement[]} Controls in document order.
 */
function focusableIn(node) {
  const selector = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
  let found = [];
  try {
    found = [...node.querySelectorAll(selector)];
  } catch {
    // A selector engine that cannot handle the list (the test shim is a small one) yields no
    // controls, which leaves focus on the dialog itself rather than failing to open it.
    return [];
  }
  return found.filter((element) => !element.hasAttribute('disabled'));
}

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
  // Focus moves into the dialog on open and goes back where it came from on close. The second half is
  // what keeps the dialog an interruption rather than a trap: without it, dismissing one drops the
  // reader at the top of the document.
  const previousFocus = document.activeElement;
  const titleId = nextTitleId();

  /**
   * Handle keys for the life of this dialog.
   *
   * Escape closes it from anywhere on the page — the scrim is not focusable, so a listener attached
   * to it would only ever see presses that happened to land inside a field the dialog itself put
   * there. Tab wraps around inside the dialog, because everything behind the scrim is still in the
   * document and would otherwise stay reachable by keyboard while it is covered.
   *
   * @param {KeyboardEvent} event Key event.
   * @returns {void}
   */
  const onKeydown = (event) => {
    if (!scrim.isConnected) {
      document.removeEventListener('keydown', onKeydown);
      return;
    }
    if (event.key === 'Escape') {
      handle.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusableIn(dialog);
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const outside = !dialog.contains(active);
    if (event.shiftKey && (active === first || outside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || outside)) {
      event.preventDefault();
      first.focus();
    }
  };

  const handle = {
    close: () => {
      document.removeEventListener('keydown', onKeydown);
      scrim.remove();
      if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus();
      input.onClose?.();
    },
    element: null,
  };

  const dialog = el('div.dialog', {
    // A dialog is a dialog to assistive technology because it says so: the role, the fact that it is
    // modal, and the title it is labelled by. The tabindex is what lets focus rest on the dialog
    // itself when it holds no control of its own yet.
    attrs: {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      tabindex: '-1',
    },
    style: { '--dialog-width': `${input.width ?? 460}px` },
    children: [
      el('header', {
        children: [
          el('div', {
            children: [
              el('h2', { text: input.title, attrs: { id: titleId } }),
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
    },
  });

  document.addEventListener('keydown', onKeydown);
  host.append(scrim);
  handle.element = dialog;
  // Focus starts inside the dialog, on its first control when it has one and on the dialog itself
  // otherwise. A dialog that opens with focus left outside is modal in appearance only.
  (focusableIn(dialog)[0] ?? dialog).focus?.();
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
 * Show a notice about the interface, with a box to switch it off.
 *
 * A notice is not a decision, so it has one button and nothing to cancel. The box is what keeps it
 * from becoming an interruption: a player who already knows can put it away for good, and one who
 * does not can read it again on the next visit.
 *
 * @param {object} input Notice input.
 * @param {string} input.title Notice title.
 * @param {HTMLElement[]} [input.body] Body content.
 * @param {string} [input.dismissLabel] Label of the switch-off box.
 * @param {string} [input.confirmText] Confirm button label.
 * @returns {Promise<{confirmed: boolean, dismissed: boolean}>} Whether the notice was confirmed, and
 *   whether the box was ticked at that moment.
 */
export function noticeDialog(input) {
  return new Promise((resolve) => {
    let settled = false;
    let ticked = false;
    /** Resolve once, then close the dialog. */
    const finish = (confirmed) => {
      if (settled) return;
      settled = true;
      resolve({ confirmed, dismissed: confirmed && ticked });
      handle.close();
    };
    // The box is wrapped so the stylesheet can size it: the base rules give every input the full
    // width and the touch height, which turns a checkbox into a large empty square.
    const box = el('div.checkbox-row', {
      children: [checkbox(input.dismissLabel ?? '不再提示', false, (value) => {
        ticked = value;
      })],
    });
    const handle = openDialog({
      title: input.title,
      width: 460,
      body: [...(input.body ?? []), box],
      actions: [el('button', {
        text: input.confirmText ?? '知道了',
        class: 'primary',
        on: { click: () => finish(true) },
      })],
      onClose: () => finish(false),
    });
  });
}

/**
 * Offer the player a set of answers rather than a yes or no.
 *
 * A round that has been cleared has more than two sensible continuations, and squeezing them into
 * one confirm and one cancel button would mean either hiding the way onwards or making it look like
 * a cancellation. The dialog therefore resolves the key of the button that was pressed, and the
 * caller decides what each key does; the keys are never shown, so a caller is free to name them.
 *
 * Dismissing the dialog (the close button, the scrim, Escape) resolves null, which is the same
 * answer as "do nothing" and is why every caller has to handle it.
 *
 * @param {object} input Choice input.
 * @param {string} input.title Dialog title.
 * @param {string} [input.subtitle] One line description.
 * @param {HTMLElement[]} [input.body] Body content.
 * @param {number} [input.width] Maximum width in pixels on wide screens.
 * @param {Array<{key: string, label: string, variant?: string}>} input.choices Buttons, in order.
 * @returns {Promise<string|null>} Key of the chosen answer, or null when dismissed.
 */
export function choiceDialog(input) {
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
      subtitle: input.subtitle,
      width: input.width ?? 480,
      body: input.body ?? [],
      actions: input.choices.map((choice) => el('button', {
        text: choice.label,
        class: choice.variant ?? null,
        on: { click: () => finish(choice.key) },
      })),
      onClose: () => finish(null),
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
