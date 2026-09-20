/**
 * Shared building blocks for the editor panels.
 *
 * The editors all need the same widgets: a scrollable table, a pagination row, a status
 * selector, colour selector, and blocks that present validation results and analysis output.
 * Keeping them here means each panel only describes its own data and actions.
 */

import { STATUS_LABELS, STATUS_TABLE } from '../../core/status.js';
import { chip, el, formatNumber, select } from '../dom.js';

/**
 * Create a status selector.
 *
 * The list of statuses can be narrowed, which is how the substance editor keeps a composition
 * without a real structure from being offered a stable status it can never hold.
 *
 * @param {number} current Current status code.
 * @param {(status: number) => void} onChange Change handler.
 * @param {number[]|null} [allowed] Status codes to offer, or null for all of them.
 * @returns {HTMLSelectElement} Select element.
 */
export function statusSelect(current, onChange, allowed = null) {
  const options = STATUS_TABLE
    .map((entry, index) => ({ index, entry }))
    .filter(({ index }) => !allowed || allowed.includes(index))
    .map(({ index, entry }) => ({ key: String(index), label: entry.label }));
  const node = select(options, String(current), (value) => onChange(Number.parseInt(value, 10)));
  node.title = STATUS_TABLE[current]?.key ?? '';
  return node;
}

/**
 * Create a scrollable table.
 *
 * The class name of a column describes how its values are rendered — a monospaced formula, a
 * right aligned number — so it is applied to the body cells only; a header keeps the uniform
 * header style.
 *
 * @param {Array<{label: string, key: string, className?: string}>} columns Column descriptions.
 * @param {Array<{cells: Array<HTMLElement|string>, className?: string, keys?: string[]}>} rows Row descriptions.
 * @param {string} [emptyText] Text shown when there are no rows.
 * @returns {HTMLElement} Table wrapper.
 */
export function gridTable(columns, rows, emptyText = '没有符合条件的内容') {
  const head = el('thead', {
    children: [
      el('tr', {
        children: columns.map((column) => el('th', { text: column.label })),
      }),
    ],
  });
  const body = el('tbody', {
    children: rows.map((row) => el('tr', {
      class: row.className,
      children: row.cells.map((cell, index) => el('td', {
        class: columns[index]?.className,
        children: [typeof cell === 'string' ? document.createTextNode(cell) : cell],
      })),
    })),
  });
  const table = el('table.grid', { children: [head, body] });
  const wrap = el('div.table-wrap', { children: [table] });
  if (rows.length === 0) {
    wrap.replaceChildren(el('p.hint', { text: emptyText }));
  }
  return wrap;
}

/**
 * Create a pagination row.
 *
 * @param {number} page Current page index, zero based.
 * @param {number} pageCount Total page count.
 * @param {(page: number) => void} onChange Change handler.
 * @returns {HTMLElement} Pagination element.
 */
export function pagination(page, pageCount, onChange) {
  const total = Math.max(1, pageCount);
  return el('div.row', {
    children: [
      el('button', {
        text: '上一页',
        attrs: { type: 'button', disabled: page <= 0 },
        on: { click: () => onChange(Math.max(0, page - 1)) },
      }),
      el('span.hint', { text: `第 ${page + 1} / ${total} 页` }),
      el('button', {
        text: '下一页',
        attrs: { type: 'button', disabled: page >= total - 1 },
        on: { click: () => onChange(Math.min(total - 1, page + 1)) },
      }),
    ],
  });
}

/**
 * Slice a list for the current page.
 *
 * @param {Array<unknown>} items Full list.
 * @param {number} page Page index.
 * @param {number} pageSize Page size.
 * @returns {{ items: Array<unknown>, pageCount: number, page: number }} Page slice.
 */
export function pageSlice(items, page, pageSize) {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(Math.max(0, page), pageCount - 1);
  return {
    items: items.slice(current * pageSize, current * pageSize + pageSize),
    pageCount,
    page: current,
  };
}

/**
 * Create a key and value summary block.
 *
 * @param {Array<{label: string, value: string|HTMLElement}>} entries Summary entries.
 * @returns {HTMLElement} Summary element.
 */
export function summaryBlock(entries) {
  return el('div.row', {
    children: entries.map((entry) => el('div.stat', {
      style: { 'min-width': '132px' },
      children: [
        el('span.label', { text: entry.label }),
        typeof entry.value === 'string'
          ? el('span.value', { text: entry.value })
          : el('span.value', { children: [entry.value] }),
      ],
    })),
  });
}

/**
 * Create the validation result block.
 *
 * @param {{errors: string[], warnings: string[], notes: string[]}} validation Validation result.
 * @returns {HTMLElement} Block element.
 */
export function validationBlock(validation) {
  const items = [];
  if (validation.errors.length > 0) {
    items.push(el('div.list', {
      children: validation.errors.map((message) => el('div.item', {
        children: [chip('错误', 'error'), el('span.grow', { text: message })],
      })),
    }));
  }
  if (validation.warnings.length > 0) {
    items.push(el('div.list', {
      children: validation.warnings.map((message) => el('div.item', {
        children: [chip('警告', 'warn'), el('span.grow', { text: message })],
      })),
    }));
  }
  if (validation.notes.length > 0) {
    items.push(el('div.list', {
      children: validation.notes.map((message) => el('div.item', {
        children: [chip('信息', 'ok'), el('span.grow', { text: message })],
      })),
    }));
  }
  if (items.length === 0) items.push(el('p.hint', { text: '当前配置通过全部校验。' }));
  return el('div.list', { children: items });
}

/**
 * Create the graph analysis block.
 *
 * @param {object|null} analysis Analysis report from analyzeConfiguration.
 * @returns {HTMLElement} Block element.
 */
export function analysisBlock(analysis) {
  if (!analysis) return el('p.hint', { text: '没有可用的可达性分析结果。' });
  const summary = analysis.summary;
  const rows = [
    el('div.item', {
      children: [
        chip(analysis.family.reachable ? '目标态可达' : '目标态不可达', analysis.family.reachable ? 'ok' : 'error'),
        el('span.grow', { text: analysis.family.message }),
      ],
    }),
    el('div.item', {
      children: [
        chip(analysis.cycles.acyclic ? '无循环依赖' : '存在循环', analysis.cycles.acyclic ? 'ok' : 'error'),
        el('span.grow', {
          text: analysis.cycles.acyclic
            ? '反应图无环，符合原子守恒的单调增长特性。'
            : analysis.cycles.cycles.map((cycle) => cycle.join(' → ')).join('；'),
        }),
      ],
    }),
    el('div.item', {
      children: [
        chip(`可达 ${summary.reachable} / ${summary.substances}`, summary.reachable === summary.substances ? 'ok' : 'warn'),
        el('span.grow', {
          text: `生成池 ${summary.seedSize} 项，启用规则 ${summary.enabledRules} 条，不可达物质 ${summary.unreachable} 种。`,
        }),
      ],
    }),
    el('div.item', {
      children: [
        chip('目标态合成链', analysis.family.witness.length > 0 ? 'ok' : 'warn'),
        el('span.grow', {
          text: analysis.family.witness.length > 0
            ? analysis.family.witness.join('；')
            : '没有找到任何进入 (CH2O)x 家族的合成路径，请检查生成池与反应表。',
        }),
      ],
    }),
  ];
  return el('div.list', { children: rows });
}

/**
 * Create a text input bound to a change handler.
 *
 * @param {object} input Input options.
 * @param {string} [input.value] Initial value.
 * @param {string} [input.placeholder] Placeholder text.
 * @param {string} [input.class] Extra class names.
 * @param {(value: string) => void} [input.onChange] Change handler.
 * @returns {HTMLInputElement} Input element.
 */
export function textInput(input) {
  const node = el('input', {
    class: input.class,
    attrs: { type: 'text', placeholder: input.placeholder ?? '' },
  });
  node.value = input.value ?? '';
  if (input.onChange) node.addEventListener('change', () => input.onChange(node.value));
  return node;
}

/**
 * Format a count with thousands separators.
 *
 * @param {number} value Value.
 * @returns {string} Formatted text.
 */
export { formatNumber };

/**
 * Create a small action button.
 *
 * @param {string} text Button label.
 * @param {() => void} onClick Click handler.
 * @param {object} [options] Extra options.
 * @param {string} [options.class] Extra class names.
 * @param {boolean} [options.disabled] Disabled state.
 * @returns {HTMLButtonElement} Button element.
 */
export function actionButton(text, onClick, options = {}) {
  return el('button', {
    text,
    class: options.class,
    attrs: { type: 'button', disabled: options.disabled ? 'disabled' : null },
    on: { click: onClick },
  });
}

export { STATUS_LABELS };
