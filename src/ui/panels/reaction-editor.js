/**
 * Reaction table editor.
 *
 * The table is derived from the library and the reaction mode, then stored rule by rule inside
 * the configuration hash, so this panel edits the stored state of each rule: enabled, priority,
 * consecutive-only and experimental. It also adds player made rules, which are validated
 * against atom conservation before they enter the table.
 */

import { ruleKeyOf } from '../../core/config/assets.js';
import { REACTION_MODE_TABLE as REACTION_MODES } from '../../core/config/options.js';
import { checkConservation, validateReaction } from '../../core/reactions.js';
import { formatFormula, tryParseFormula } from '../../core/formula.js';
import {
  actionButton,
  gridTable,
  pageSlice,
  pagination,
  summaryBlock,
  textInput,
} from './shared.js';
import { checkbox, chip, el, select, shortHash } from '../dom.js';
import { confirmDialog } from '../dialog.js';
import { notify, notifyError } from '../notifications.js?v=20260920-6';

/** Filters offered by the panel. */
const FILTERS = Object.freeze([
  { key: 'all', label: '全部规则' },
  { key: 'enabled', label: '已启用' },
  { key: 'disabled', label: '已禁用' },
  { key: 'chainOnly', label: '仅限连续相邻' },
  { key: 'experimental', label: '实验性' },
  { key: 'ugc', label: 'UGC 规则' },
  { key: 'targetProduct', label: '产物为目标态' },
  { key: 'interference', label: '涉及偏离目标比例的物质' },
]);

/** Page sizes offered by the panel. */
const PAGE_SIZES = Object.freeze([50, 100, 200, 400]);

/**
 * Build the reaction table section.
 *
 * @param {object} app Application controller.
 * @param {{ close: () => void }} context Section context.
 * @returns {{ title: string, subtitle: string, body: HTMLElement[], actions: HTMLElement[], render: () => void }} Section.
 */
export function createReactionEditor(app, context) {
  const state = { query: '', filter: 'all', page: 0, pageSize: 100, draftA: '', draftB: '' };
  const container = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '12px' } });

  /**
   * Patch the stored state of one rule.
   *
   * @param {string} key Rule key.
   * @param {object} patch Partial state patch.
   * @returns {void}
   */
  const patch = (key, patchValue) => {
    app.commit((config) => {
      const current = config.reactionRules[key] ?? {};
      config.reactionRules[key] = { ...current, ...patchValue };
    }, { quiet: true });
  };

  /**
   * Toggle the whole reaction table.
   *
   * @param {boolean} enabled New value.
   * @returns {void}
   */
  const setTableEnabled = (enabled) => {
    app.commit((config) => {
      config.reaction = { ...(config.reaction ?? {}), tableEnabled: enabled };
    }, { quiet: true });
    notify(enabled ? 'success' : 'warn', enabled ? '反应表已启用' : '反应表已停用', enabled
      ? '滑动时按规则表反应'
      : '滑动只会压缩，不会发生任何反应');
    render();
  };

  /**
   * Render the panel body.
   *
   * @returns {void}
   */
  const render = () => {
    const library = app.assets.library;
    const table = app.assets.table;
    const query = state.query.trim().toUpperCase();
    const described = table.rules.map((rule) => {
      const key = ruleKeyOf(rule, library);
      const a = library.substances[rule.a];
      const b = library.substances[rule.b];
      const product = library.substances[rule.product];
      return { rule, key, a, b, product, state: app.config.reactionRules?.[key] ?? rule };
    });

    const visible = described.filter(({ key, state: ruleState, product, a, b }) => {
      if (query && !key.replace(/\s+/g, '').toUpperCase().includes(query.replace(/\s+/g, ''))) return false;
      switch (state.filter) {
        case 'enabled':
          return ruleState.enabled !== false;
        case 'disabled':
          return ruleState.enabled === false;
        case 'chainOnly':
          return ruleState.chainOnly === true;
        case 'experimental':
          return ruleState.experimental === true;
        case 'ugc':
          return key.includes(' + ') && (a.source === 'ugc' || b.source === 'ugc' || product.source === 'ugc');
        case 'targetProduct':
          return product.familyX > 0;
        case 'interference':
          return a.offRatio || b.offRatio || product.offRatio;
        default:
          return true;
      }
    });

    const page = pageSlice(visible, state.page, state.pageSize);
    state.page = page.page;

    const columns = [
      { label: '规则', className: 'mono' },
      { label: '产物原子数', className: 'num' },
      { label: '启用' },
      { label: '优先级', className: 'num' },
      { label: '仅限连续相邻' },
      { label: '实验性' },
      { label: '来源' },
    ];

    const tableRows = page.items.map(({ rule, key, product, state: ruleState }) => ({
      className: product.familyX > 0 ? 'target' : product.offRatio ? 'offratio' : '',
      cells: [
        key,
        String(product.atoms),
        checkbox('', ruleState.enabled !== false, (value) => {
          patch(key, { enabled: value });
          render();
        }),
        select(
          Array.from({ length: 9 }, (_, index) => ({ key: String(index), label: String(index) })),
          String(ruleState.priority ?? 0),
          (value) => {
            patch(key, { priority: Number.parseInt(value, 10) });
            render();
          },
        ),
        checkbox('', ruleState.chainOnly === true, (value) => {
          patch(key, { chainOnly: value });
          render();
        }),
        checkbox('', ruleState.experimental === true, (value) => {
          patch(key, { experimental: value });
          render();
        }),
        rule.source === 'ugc' ? chip('UGC', 'warn') : '生成',
      ],
    }));

    const enabledCount = described.filter(({ state: ruleState }) => ruleState.enabled !== false).length;
    const summary = summaryBlock([
      { label: '规则总数', value: String(table.rules.length) },
      { label: '已启用', value: String(enabledCount) },
      { label: '筛选结果', value: String(visible.length) },
      { label: '生成模式', value: REACTION_MODES.find((mode) => mode.key === (app.config.reaction?.mode ?? 'all'))?.label ?? '—' },
      { label: '当前哈希', value: shortHash(app.configId, 16, 6) },
    ]);

    const tableToggle = el('div.checks', {
      children: [
        checkbox('启用反应表（关闭后滑动只会压缩）', app.config.reaction?.tableEnabled !== false, setTableEnabled),
      ],
    });

    const filters = el('div.filters', {
      children: [
        el('div.field', {
          children: [
            el('span.label', { text: '按规则文本筛选' }),
            textInput({
              value: state.query,
              placeholder: '例如 C + H2O',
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
            el('span.label', { text: '状态' }),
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
              PAGE_SIZES.map((size) => ({ key: String(size), label: `${size} 条` })),
              String(state.pageSize),
              (value) => {
                state.pageSize = Number.parseInt(value, 10);
                render();
              },
            ),
          ],
        }),
        actionButton('筛选结果全部启用', async () => {
          const ok = await confirmDialog({
            title: '批量启用规则',
            message: `将启用当前筛选出的 ${visible.length} 条规则，可能让配置哈希显著变长。是否继续？`,
            confirmText: '全部启用',
          });
          if (!ok) return;
          app.commit((config) => {
            for (const { key } of visible) {
              config.reactionRules[key] = { ...(config.reactionRules[key] ?? {}), enabled: true };
            }
          }, { quiet: true });
          notify('success', '已批量启用', `${visible.length} 条规则`);
          render();
        }),
        actionButton('筛选结果全部禁用', async () => {
          const ok = await confirmDialog({
            title: '批量禁用规则',
            message: `将禁用当前筛选出的 ${visible.length} 条规则。是否继续？`,
            confirmText: '全部禁用',
            danger: true,
          });
          if (!ok) return;
          app.commit((config) => {
            for (const { key } of visible) {
              config.reactionRules[key] = { ...(config.reactionRules[key] ?? {}), enabled: false };
            }
          }, { quiet: true });
          notify('warn', '已批量禁用', `${visible.length} 条规则`);
          render();
        }),
      ],
    });

    container.replaceChildren(
      summary,
      tableToggle,
      filters,
      gridTable(columns, tableRows, '没有符合条件的规则'),
      pagination(page.page, page.pageCount, (next) => {
        state.page = next;
        render();
      }),
      buildUgcForm(),
      buildUgcList(),
      el('p.hint', {
        text: '规则产物由原子守恒唯一确定：产物必须等于两种反应物的原子数之和，因此二变二、多产物和还原反应都无法通过校验。仅限连续相邻的规则只会作用于原始棋盘上本来就相邻的两个方块。表格列较多，窄屏下可以左右滑动查看全部列。',
      }),
    );
  };

  /**
   * Build the form that adds a user generated rule.
   *
   * @returns {HTMLElement} Form element.
   */
  const buildUgcForm = () => {
    const preview = el('div.hint');
    const updatePreview = () => {
      const a = tryParseFormula(state.draftA, app.assets.elements);
      const b = tryParseFormula(state.draftB, app.assets.elements);
      if (!state.draftA && !state.draftB) {
        preview.textContent = '输入两种反应物，产物会自动按原子守恒推导。';
        return;
      }
      if (!a.ok) {
        preview.textContent = `反应物 A 有问题：${a.error.message}`;
        return;
      }
      if (!b.ok) {
        preview.textContent = `反应物 B 有问题：${b.error.message}`;
        return;
      }
      const productCounts = a.counts.map((value, index) => value + (b.counts[index] ?? 0));
      const conservation = checkConservation(a.counts, b.counts, productCounts, app.assets.elements);
      preview.textContent = `产物 ${conservation.expected}，原子守恒校验：${conservation.ok ? '通过' : '失败'}`;
    };

    const inputA = textInput({
      value: state.draftA,
      placeholder: '反应物 A，例如 C',
      onChange: (value) => {
        state.draftA = value;
        updatePreview();
      },
    });
    const inputB = textInput({
      value: state.draftB,
      placeholder: '反应物 B，例如 H2O',
      onChange: (value) => {
        state.draftB = value;
        updatePreview();
      },
    });
    updatePreview();

    return el('div.field', {
      children: [
        el('span.label', { text: '新增 UGC 反应' }),
        el('div.row', {
          children: [
            inputA,
            inputB,
            actionButton('添加', () => {
              const a = tryParseFormula(state.draftA, app.assets.elements);
              const b = tryParseFormula(state.draftB, app.assets.elements);
              if (!a.ok || !b.ok) {
                notify('warn', '元素计数式不合法', !a.ok ? a.error.message : b.error.message);
                return;
              }
              const productCounts = a.counts.map((value, index) => value + (b.counts[index] ?? 0));
              const validation = validateReaction(
                { aCounts: a.counts, bCounts: b.counts, productCounts },
                app.assets.library,
              );
              if (!validation.ok) {
                notifyError('该反应未通过校验', validation.errors.join('；'));
                return;
              }
              const keyA = formatFormula(a.counts, app.assets.elements);
              const keyB = formatFormula(b.counts, app.assets.elements);
              app.commit((config) => {
                config.ugc = config.ugc ?? { substances: [], reactions: [], spawnRules: [] };
                config.ugc.reactions = [...(config.ugc.reactions ?? []), { a: keyA, b: keyB }];
              }, { quiet: true });
              notify('success', '已添加 UGC 反应', `${keyA} + ${keyB} → ${validation.product}`);
              state.draftA = '';
              state.draftB = '';
              render();
            }),
          ],
        }),
        preview,
      ],
    });
  };

  /**
   * Build the list of user generated rules with removal buttons.
   *
   * @returns {HTMLElement} List element.
   */
  const buildUgcList = () => {
    const drafts = app.config.ugc?.reactions ?? [];
    const list = el('div.list');
    if (drafts.length === 0) {
      list.append(el('p.hint', { text: '还没有 UGC 反应。' }));
      return list;
    }
    drafts.forEach((draft, index) => {
      list.append(el('div.item', {
        children: [
          el('span.grow.mono', { text: `${draft.a} + ${draft.b}` }),
          actionButton('删除', () => {
            app.commit((config) => {
              config.ugc.reactions = config.ugc.reactions.filter((_, position) => position !== index);
            }, { quiet: true });
            render();
          }),
        ],
      }));
    });
    return el('div.field', { children: [el('span.label', { text: 'UGC 反应列表' }), list] });
  };

  render();
  return {
    title: '反应表',
    subtitle: '逐条配置规则的启用状态、优先级、连续相邻限制与实验性，改动立即重算哈希',
    body: [container],
    actions: [
      actionButton('重载派生规则表', () => {
        app.commit((config) => {
          config.reactionRules = {};
        }, { quiet: true });
        notify('info', '已恢复派生默认', '全部规则回到由生成模式推导出的默认状态');
        render();
      }),
      actionButton('返回设置', () => context.close()),
    ],
    render,
  };
}
