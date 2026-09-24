/**
 * Substance library editor.
 *
 * Every substance carries its own status, generation permission, reactant permission and product
 * permission. This panel edits those values directly; the enumeration of the library itself stays
 * a function of the parameters, so a generated substance is removed by disabling it, while user
 * generated substances are added and removed in the UGC panel.
 *
 * Nothing about the appearance is edited here: the palette follows the composition, so the same
 * substance is drawn the same way in every configuration.
 */

import { buildAssets, exportSubstanceStates } from '../../core/config/assets.js?v=dee1306e61';
import { knownStructureName } from '../../core/known-structures.js?v=ee1783c7df';
import { DEFAULT_ELEMENTS } from '../../core/elements.js?v=76d480c146';
import { SUBSTANCE_STATE_DIGITS } from '../../core/config/registry/index.js?v=1e40725fe8';
import { STATUS, statusTicks } from '../../core/status.js?v=2c87e4a3bc';
import { hasRealStructure, UNSTABLE_STATUS_POLICIES } from '../../core/status-policy.js?v=8b83b16e8a';
import {
  actionButton,
  gridTable,
  pageSlice,
  pagination,
  statusSelect,
  summaryBlock,
  textInput,
} from './shared.js?v=16e6181fed';
import { checkbox, el, select, shortHash } from '../dom.js?v=a514e99e58';
import { notify } from '../notifications.js?v=c5407b3730';

/** Filter predicates offered by the panel. */
const FILTERS = Object.freeze([
  { key: 'all', label: '全部物质' },
  { key: 'target', label: '目标态物质' },
  { key: 'offratio', label: '偏离目标比例' },
  { key: 'unstable', label: '带倒计时' },
  { key: 'spawnable', label: '可生成' },
  { key: 'disabled', label: '已禁用' },
  { key: 'ugc', label: 'UGC 物质' },
]);

/** Statuses a composition without a real structure may take, see status-policy.js. */
const SPILL_OVER_STATUS_CODES = Object.freeze(UNSTABLE_STATUS_POLICIES.map((entry) => entry.status));

/**
 * List the statuses the editor may offer for a substance.
 *
 * A composition that has no real structure can only be unstable or disabled: offering it a stable
 * status would let the panel write a value the game immediately clamps back, which reads as a
 * control that does nothing.
 *
 * @param {object} substance Substance record.
 * @param {string[]} elements Active element set of the current library.
 * @returns {number[]} Allowed status codes.
 */
function allowedStatusCodes(substance, elements) {
  if (hasRealStructure(substance.counts, elements ?? DEFAULT_ELEMENTS)) return null;
  return [...SPILL_OVER_STATUS_CODES];
}

/** Page sizes offered by the panel. */
const PAGE_SIZES = Object.freeze([40, 60, 120, 240]);

/**
 * Build the substance library section.
 *
 * @param {object} app Application controller.
 * @param {{ close: () => void }} context Section context.
 * @returns {{ title: string, subtitle: string, body: HTMLElement[], actions: HTMLElement[], render: () => void }} Section.
 */
export function createSubstanceEditor(app, context) {
  const state = { query: '', filter: 'all', page: 0, pageSize: 60 };
  const container = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '12px' } });

  /**
   * Read the stored state of a substance, falling back to the assembled record.
   *
   * @param {object} substance Substance record.
   * @returns {object} State record.
   */
  const stateOf = (substance) => app.config.substances?.[substance.key] ?? {
    status: substance.status,
    canSpawn: substance.canSpawn,
    canReact: substance.canReact,
    canBeProduct: substance.canBeProduct,
  };

  /**
   * Patch one substance state and re-encode the configuration.
   *
   * The round is remapped rather than restarted: a status or permission change is a change to the
   * substances the board already holds, and the panel says as much next to the table. Starting a new
   * round here would throw away a level the player is in the middle of, for an edit that the board
   * can follow.
   *
   * @param {string} formula Substance formula.
   * @param {object} patchValue Partial state patch.
   * @returns {void}
   */
  const patch = (formula, patchValue) => {
    app.commit((config) => {
      const current = config.substances[formula] ?? {};
      config.substances[formula] = { ...current, ...patchValue };
    }, { quiet: true, restart: false });
  };

  /**
   * Check whether a substance belongs to the active filter.
   *
   * @param {object} substance Substance record.
   * @param {object} stateRecord Stored state record.
   * @returns {boolean} True when the row is shown.
   */
  const matchesFilter = (substance, stateRecord) => {
    switch (state.filter) {
      case 'target':
        return substance.familyX > 0;
      case 'offratio':
        return substance.offRatio;
      case 'unstable':
        return statusTicks(stateRecord.status) > 0;
      case 'spawnable':
        return stateRecord.canSpawn !== false;
      case 'disabled':
        return stateRecord.status === STATUS.DISABLED;
      case 'ugc':
        return substance.source === 'ugc';
      default:
        return true;
    }
  };

  /**
   * Render the panel body.
   *
   * @returns {void}
   */
  const render = () => {
    // Only the substances the configuration defines are listed. A ladder member deeper than the
    // enumerated range comes into being while the round is running and carries no stored state, so
    // its status follows from its composition and there is nothing in this table to edit.
    const stored = app.config.substances ?? {};
    const substances = app.assets.library.substances.filter((substance) => Object.hasOwn(stored, substance.key));
    const query = state.query.trim().toUpperCase();
    const visible = substances
      .map((substance) => ({ substance, record: stateOf(substance) }))
      .filter(({ substance, record }) => {
        if (query && !substance.key.includes(query)) return false;
        return matchesFilter(substance, record);
      });

    const page = pageSlice(visible, state.page, state.pageSize);
    state.page = page.page;

    const columns = [
      { label: '元素计数式', className: 'mono' },
      { label: '结构名称' },
      { label: '状态' },
      { label: '可生成' },
      { label: '可反应' },
      { label: '可作产物' },
    ];

    const tableRows = page.items.map(({ substance, record }) => ({
      className: substance.familyX > 0 ? 'target' : substance.offRatio ? 'offratio' : '',
      cells: [
        substance.key,
        // A structure name is what justifies stability: only a real, named structure may be stable,
        // everything else carries a countdown. The target family is named as a family rather than
        // numbered, because the depth of a family member is an internal counter.
        substance.familyX > 0
          ? '糖类家族'
          : knownStructureName(substance.key) || '—',
        statusSelect(record.status, (value) => {
          patch(substance.key, { status: value });
          render();
        }, allowedStatusCodes(substance, app.assets.library.elements)),
        checkbox('', record.canSpawn !== false, (value) => {
          patch(substance.key, { canSpawn: value });
          render();
        }),
        checkbox('', record.canReact !== false, (value) => {
          patch(substance.key, { canReact: value });
          render();
        }),
        checkbox('', record.canBeProduct !== false, (value) => {
          patch(substance.key, { canBeProduct: value });
          render();
        }),
      ],
    }));

    const unstableCount = substances.filter((substance) => statusTicks(stateOf(substance).status) > 0).length;
    const summary = summaryBlock([
      { label: '物质总数', value: String(substances.length) },
      { label: '筛选结果', value: String(visible.length) },
      { label: '带倒计时', value: String(unstableCount) },
      { label: '当前哈希', value: shortHash(app.configId, 16, 6) },
      { label: '每物质位数', value: `${SUBSTANCE_STATE_DIGITS} 位` },
    ]);

    const filters = el('div.filters', {
      children: [
        el('div.field', {
          children: [
            el('span.label', { text: '按元素计数式筛选' }),
            textInput({
              value: state.query,
              placeholder: '例如 CH2O',
              onChange: (value) => {
                state.query = value;
                state.page = 0;
                render();
              },
            }),
          ],
        }),
        el('div.field', {
          children: [
            el('span.label', { text: '类型' }),
            select(FILTERS, state.filter, (value) => {
              state.filter = value;
              state.page = 0;
              render();
            }),
          ],
        }),
        el('div.field', {
          children: [
            el('span.label', { text: '每页行数' }),
            select(
              PAGE_SIZES.map((size) => ({ key: String(size), label: `${size} 行` })),
              String(state.pageSize),
              (value) => {
                state.pageSize = Number.parseInt(value, 10);
                render();
              },
            ),
          ],
        }),
        actionButton('按状态策略重置全部', () => {
          app.commit((config) => {
            const probe = structuredClone(config);
            probe.substances = {};
            const fresh = buildAssets(probe);
            config.substances = exportSubstanceStates(fresh.library);
          }, { quiet: true, restart: false });
          notify('info', '已按状态策略重置', '所有物质状态重新由状态策略决定');
          render();
        }),
      ],
    });

    container.replaceChildren(
      summary,
      filters,
      gridTable(columns, tableRows, '没有符合条件的物质'),
      pagination(page.page, page.pageCount, (next) => {
        state.page = next;
        render();
      }),
      el('p.hint', {
        text: '生成物质由参数枚举得到，无法删除，需要移除时把状态设为「禁用」。UGC 物质在 UGC 分区里添加与删除；棋盘上的方块会按元素计数式自动跟随新的物质库。表格列较多，窄屏下可以左右滑动查看全部列。',
      }),
    );
  };

  render();
  return {
    title: '物质库',
    subtitle: '每个物质独立配置状态、生成与反应权限，颜色由元素计数式统一推导，改动立即重算哈希',
    body: [container],
    actions: [actionButton('返回设置', () => context.close())],
    render,
  };
}
