/**
 * Small DOM helpers.
 *
 * The interface is written with plain DOM calls, so these helpers keep the module code short
 * without hiding what is happening: create an element, set attributes, append children and
 * register handlers.
 */

/**
 * Create an element.
 *
 * Class values may be written either in the tag (`div.card.wide`) or in `options.class`, and both
 * accept several space separated names. `DOMTokenList.add` rejects a token that contains a space,
 * so the names are split here: passing "formula small" straight through would throw in a real
 * browser and abort the whole render.
 *
 * @param {string} tag Tag name, optionally with classes such as "div.card.wide".
 * @param {object} [options] Element options.
 * @param {string} [options.text] Text content.
 * @param {string} [options.html] Inner HTML.
 * @param {string|string[]} [options.class] Extra class names.
 * @param {object} [options.attrs] Attributes.
 * @param {object} [options.on] Event handlers.
 * @param {object} [options.style] Inline styles.
 * @param {Array<Node|string|null|undefined>} [options.children] Children.
 * @returns {HTMLElement} Created element.
 */
export function el(tag, options = {}) {
  const [name, ...classes] = tag.split('.');
  const node = document.createElement(name || 'div');
  const allClasses = [...classes];
  if (options.class) allClasses.push(...(Array.isArray(options.class) ? options.class : [options.class]));
  const tokens = allClasses
    .filter(Boolean)
    .flatMap((value) => String(value).split(/\s+/))
    .filter(Boolean);
  if (tokens.length > 0) node.classList.add(...tokens);
  if (options.text !== undefined) node.textContent = String(options.text);
  if (options.html !== undefined) node.innerHTML = options.html;
  for (const [key, value] of Object.entries(options.attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    node.setAttribute(key, String(value));
  }
  for (const [key, value] of Object.entries(options.on ?? {})) {
    node.addEventListener(key, value);
  }
  for (const [key, value] of Object.entries(options.style ?? {})) {
    node.style.setProperty(key, String(value));
  }
  for (const child of options.children ?? []) {
    if (child === null || child === undefined) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

/**
 * Remove every child of a node.
 *
 * @param {HTMLElement} node Node to clear.
 * @returns {HTMLElement} The same node.
 */
export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

/**
 * Select a single element.
 *
 * @param {string} selector CSS selector.
 * @param {ParentNode} [root] Search root.
 * @returns {HTMLElement|null} Matching element.
 */
export function $(selector, root = document) {
  return root.querySelector(selector);
}

/**
 * Abbreviate a configuration ID for display.
 *
 * @param {string} id Configuration ID.
 * @param {number} [head] Characters kept at the front.
 * @param {number} [tail] Characters kept at the end.
 * @returns {string} Abbreviated text.
 */
export function shortHash(id, head = 22, tail = 10) {
  if (!id) return '';
  if (id.length <= head + tail + 3) return id;
  return `${id.slice(0, head)}…${id.slice(-tail)}`;
}

/**
 * Copy text to the clipboard, with a fallback for restricted contexts.
 *
 * @param {string} text Text to copy.
 * @returns {Promise<boolean>} True when the copy succeeded.
 */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the manual selection fallback below.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'readonly');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Create a labelled field wrapper.
 *
 * @param {string} label Field label.
 * @param {HTMLElement} control Control element.
 * @param {string} [hint] Optional hint text.
 * @returns {HTMLElement} Field element.
 */
export function field(label, control, hint) {
  return el('div.field', {
    children: [
      el('span.label', { text: label }),
      control,
      hint ? el('span.hint', { text: hint }) : null,
    ],
  });
}

/**
 * Create a select control.
 *
 * @param {Array<{key: string, label: string}>|string[]} options Option list.
 * @param {string|number} value Selected value.
 * @param {(value: string) => void} onChange Change handler.
 * @returns {HTMLSelectElement} Select element.
 */
export function select(options, value, onChange) {
  const node = el('select');
  for (const option of options) {
    const optionValue = typeof option === 'string' ? option : option.key;
    const optionLabel = typeof option === 'string' ? option : option.label;
    node.append(el('option', { text: optionLabel, attrs: { value: optionValue } }));
  }
  node.value = String(value);
  node.addEventListener('change', () => onChange(node.value));
  return node;
}

/**
 * Create a checkbox control.
 *
 * @param {string} label Checkbox label.
 * @param {boolean} checked Initial state.
 * @param {(value: boolean) => void} onChange Change handler.
 * @returns {HTMLElement} Label element wrapping the input.
 */
export function checkbox(label, checked, onChange) {
  const input = el('input', { attrs: { type: 'checkbox' } });
  input.checked = Boolean(checked);
  input.addEventListener('change', () => onChange(input.checked));
  return el('label', { children: [input, el('span', { text: label })] });
}

/**
 * Create a chip element.
 *
 * @param {string} text Chip text.
 * @param {'ok'|'warn'|'error'|''} [kind] Chip style.
 * @returns {HTMLElement} Chip element.
 */
export function chip(text, kind = '') {
  return el('span.chip', { text, class: kind });
}

/**
 * Format a number for display.
 *
 * @param {number} value Numeric value.
 * @returns {string} Formatted text.
 */
export function formatNumber(value) {
  return new Intl.NumberFormat('zh-CN').format(value ?? 0);
}
