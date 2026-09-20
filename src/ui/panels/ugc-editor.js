/**
 * UGC editor.
 *
 * User generated content extends a configuration with new substances, new reactions, special
 * generation rules and extra victory goals. Everything typed here goes through the same
 * validation as imported content: the formula must be canonical element-count notation, a
 * reaction must respect atom conservation, and a referenced substance must exist in the
 * library. The panel also shows the graph analysis so a broken extension is visible at once.
 */

import { validateConfigAssets } from '../../core/config/validate-config.js';
import { UGC_GOAL_KINDS, UGC_SPAWN_CONDITIONS, RATE_LEVELS } from '../../core/config/options.js';
import { formatFormula, tryParseFormula } from '../../core/formula.js';
import { validateReaction } from '../../core/reactions.js';
import { validateSubstanceDraft } from '../../core/substance.js';
import { actionButton, analysisBlock, summaryBlock, textInput } from './shared.js';
import { checkbox, chip, el, select } from '../dom.js';
import { notify, notifyError } from '../notifications.js?v=20260920-2';

/**
 * Build the UGC section.
 *
 * @param {object} app Application controller.
 * @param {{ close: () => void }} context Section context.
 * @returns {{ title: string, subtitle: string, body: HTMLElement[], actions: HTMLElement[], render: () => void }} Section.
 */
export function createUgcEditor(app, context) {
  const draft = { substance: '', reactionA: '', reactionB: '', spawnFormula: '', goalFormula: '' };
  const container = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '14px' } });

  /**
   * Patch the UGC block of the configuration.
   *
   * @param {object} patchValue Partial UGC patch.
   * @param {string} [title] Notification title.
   * @returns {void}
   */
  const patchUgc = (patchValue, title) => {
    app.commit((config) => {
      config.ugc = { ...(config.ugc ?? {}), ...patchValue };
    }, { quiet: true });
    if (title) notify('info', title);
  };

  /**
   * Render the panel body.
   *
   * @returns {void}
   */
  const render = () => {
    const config = app.config;
    const ugc = config.ugc ?? {};
    const library = app.assets.library;
    const validation = validateConfigAssets(config, app.assets);

    const toggles = el('div.checks', {
      children: [
        checkbox('启用 UGC 内容', ugc.enabled !== false, (value) => {
          patchUgc({ enabled: value });
          render();
        }),
        checkbox('允许 UGC 特殊生成规则', Boolean(ugc.allowSpecialSpawn), (value) => {
          patchUgc({ allowSpecialSpawn: value });
          render();
        }),
        checkbox('允许实验保留状态', Boolean(ugc.allowExperimentalStatus), (value) => {
          patchUgc({ allowExperimentalStatus: value });
          render();
        }),
        checkbox('允许扩展元素', Boolean(ugc.allowExtendedElements), (value) => {
          patchUgc({ allowExtendedElements: value });
          render();
        }),
      ],
    });

    const summary = summaryBlock([
      { label: 'UGC 物质', value: String((ugc.substances ?? []).length) },
      { label: 'UGC 反应', value: String((ugc.reactions ?? []).length) },
      { label: '特殊生成规则', value: String((ugc.spawnRules ?? []).length) },
      { label: '自定义目标', value: String((ugc.goals ?? []).length) },
      { label: '物质库', value: `${library.substances.length} 种` },
      { label: '启用规则', value: `${app.assets.table.stats.enabled} 条` },
    ]);

    const substanceSection = el('div.field', {
      children: [
        el('span.label', { text: '自定义物质' }),
        el('div.row', {
          children: [
            textInput({
              value: draft.substance,
              placeholder: '元素计数式，例如 C3H6O3',
              onChange: (value) => {
                draft.substance = value;
              },
            }),
            actionButton('添加物质', () => {
              const existing = new Set(library.substances.map((substance) => substance.key));
              const result = validateSubstanceDraft(
                { formula: draft.substance.toUpperCase(), status: 1 },
                app.assets.elements,
                existing,
              );
              if (!result.ok) {
                notifyError('物质未通过校验', result.errors.join('；'));
                return;
              }
              app.commit((cfg) => {
                cfg.ugc = cfg.ugc ?? {};
                cfg.ugc.substances = [...(cfg.ugc.substances ?? []), { formula: result.formula }];
                cfg.substances[result.formula] = {
                  status: 1,
                  canSpawn: false,
                  canReact: true,
                  canBeProduct: true,
                  priority: 0,
                  color: 4,
                  note: 'experimental',
                };
              }, { quiet: true });
              notify('success', '已添加 UGC 物质', result.formula);
              draft.substance = '';
              render();
            }),
          ],
        }),
        buildSubstanceList(),
      ],
    });

    const reactionSection = el('div.field', {
      children: [
        el('span.label', { text: '自定义反应（产物按原子守恒自动推导）' }),
        el('div.row', {
          children: [
            textInput({
              value: draft.reactionA,
              placeholder: '反应物 A',
              onChange: (value) => {
                draft.reactionA = value;
              },
            }),
            textInput({
              value: draft.reactionB,
              placeholder: '反应物 B',
              onChange: (value) => {
                draft.reactionB = value;
              },
            }),
            actionButton('添加反应', () => {
              const a = tryParseFormula(draft.reactionA.toUpperCase(), app.assets.elements);
              const b = tryParseFormula(draft.reactionB.toUpperCase(), app.assets.elements);
              if (!a.ok || !b.ok) {
                notifyError('元素计数式不合法', !a.ok ? a.error.message : b.error.message);
                return;
              }
              const productCounts = a.counts.map((value, index) => value + (b.counts[index] ?? 0));
              const check = validateReaction({ aCounts: a.counts, bCounts: b.counts, productCounts }, library);
              if (!check.ok) {
                notifyError('反应未通过校验', check.errors.join('；'));
                return;
              }
              const keyA = formatFormula(a.counts, app.assets.elements);
              const keyB = formatFormula(b.counts, app.assets.elements);
              app.commit((cfg) => {
                cfg.ugc = cfg.ugc ?? {};
                cfg.ugc.reactions = [...(cfg.ugc.reactions ?? []), { a: keyA, b: keyB }];
              }, { quiet: true });
              notify('success', '已添加 UGC 反应', `${keyA} + ${keyB} → ${check.product}`);
              draft.reactionA = '';
              draft.reactionB = '';
              render();
            }),
          ],
        }),
        buildReactionList(),
      ],
    });

    const spawnSection = el('div.field', {
      children: [
        el('span.label', { text: '特殊生成规则（需要开启「允许 UGC 特殊生成规则」）' }),
        el('div.row', {
          children: [
            textInput({
              value: draft.spawnFormula,
              placeholder: '物质，例如 CH2',
              onChange: (value) => {
                draft.spawnFormula = value;
              },
            }),
            select(RATE_LEVELS, 'rare', (value) => {
              draft.spawnRate = value;
            }),
            select(UGC_SPAWN_CONDITIONS, 'always', (value) => {
              draft.spawnCondition = value;
            }),
            actionButton('添加生成规则', () => {
              const formula = draft.spawnFormula.toUpperCase();
              if (!library.index.has(formula)) {
                notifyError('物质不在库中', '请先在物质库或 UGC 物质里定义 ' + formula);
                return;
              }
              const rate = RATE_LEVELS.findIndex((entry) => entry.key === (draft.spawnRate ?? 'rare'));
              const condition = UGC_SPAWN_CONDITIONS.findIndex((entry) => entry.key === (draft.spawnCondition ?? 'always'));
              app.commit((cfg) => {
                cfg.ugc = cfg.ugc ?? {};
                cfg.ugc.spawnRules = [...(cfg.ugc.spawnRules ?? []), { formula, rate, condition }];
              }, { quiet: true });
              notify('success', '已添加特殊生成规则', formula);
              draft.spawnFormula = '';
              render();
            }),
          ],
        }),
        buildSpawnList(),
      ],
    });

    const goalSection = el('div.field', {
      children: [
        el('span.label', { text: '自定义目标（全部启用时才算达成）' }),
        el('div.row', {
          children: [
            select(UGC_GOAL_KINDS, 'reachX', (value) => {
              draft.goalKind = value;
            }),
            textInput({
              value: draft.goalFormula,
              placeholder: '指定物质（仅「合成指定物质」需要）',
              onChange: (value) => {
                draft.goalFormula = value;
              },
            }),
            textInput({
              value: draft.goalX ?? '3',
              placeholder: 'x 阈值',
              onChange: (value) => {
                draft.goalX = value;
              },
            }),
            actionButton('添加目标', () => {
              const targetX = Math.min(Math.max(Number.parseInt(draft.goalX ?? '3', 10) || 3, 1), 26);
              const kind = draft.goalKind ?? 'reachX';
              const formula = draft.goalFormula.toUpperCase();
              if (kind === 'produceSubstance' && !library.index.has(formula)) {
                notifyError('物质不在库中', `请先定义 ${formula}`);
                return;
              }
              app.commit((cfg) => {
                cfg.ugc = cfg.ugc ?? {};
                cfg.ugc.goals = [...(cfg.ugc.goals ?? []), {
                  kind,
                  formula,
                  targetX,
                  requiredCount: 1,
                  enabled: true,
                }];
              }, { quiet: true });
              notify('success', '已添加自定义目标', `${kind} x≥${targetX}`);
              render();
            }),
          ],
        }),
        buildGoalList(),
      ],
    });

    container.replaceChildren(
      summary,
      toggles,
      substanceSection,
      reactionSection,
      spawnSection,
      goalSection,
      el('div.field', { children: [el('span.label', { text: '可达性与循环分析' }), analysisBlock(validation.analysis)] }),
      el('p.hint', {
        text: '所有 UGC 内容都参与配置哈希；也可以放进导入导出面板的附加数据块里一起分享。禁止官能团式、结构简式与缩写式写法，例如 COOH、CH3OH 都是非法输入。',
      }),
    );
  };

  /**
   * Build the UGC substance list.
   *
   * @returns {HTMLElement} List element.
   */
  const buildSubstanceList = () => {
    const items = app.config.ugc?.substances ?? [];
    if (items.length === 0) return el('div.list', { children: [el('p.hint', { text: '还没有自定义物质。' })] });
    return el('div.list', {
      children: items.map((item, index) => el('div.item', {
        children: [
          chip('物质', 'warn'),
          el('span.grow.mono', { text: item.formula }),
          actionButton('删除', () => {
            app.commit((config) => {
              config.ugc.substances = config.ugc.substances.filter((_, position) => position !== index);
            }, { quiet: true });
            render();
          }),
        ],
      })),
    });
  };

  /**
   * Build the UGC reaction list.
   *
   * @returns {HTMLElement} List element.
   */
  const buildReactionList = () => {
    const items = app.config.ugc?.reactions ?? [];
    if (items.length === 0) return el('div.list', { children: [el('p.hint', { text: '还没有自定义反应。' })] });
    return el('div.list', {
      children: items.map((item, index) => el('div.item', {
        children: [
          chip('反应', 'warn'),
          el('span.grow.mono', { text: `${item.a} + ${item.b}` }),
          actionButton('删除', () => {
            app.commit((config) => {
              config.ugc.reactions = config.ugc.reactions.filter((_, position) => position !== index);
            }, { quiet: true });
            render();
          }),
        ],
      })),
    });
  };

  /**
   * Build the special generation rule list.
   *
   * @returns {HTMLElement} List element.
   */
  const buildSpawnList = () => {
    const items = app.config.ugc?.spawnRules ?? [];
    if (items.length === 0) return el('div.list', { children: [el('p.hint', { text: '还没有特殊生成规则。' })] });
    return el('div.list', {
      children: items.map((item, index) => el('div.item', {
        children: [
          chip('生成', 'warn'),
          el('span.grow.mono', {
            text: `${item.formula} · ${RATE_LEVELS[item.rate]?.label ?? item.rate} · ${UGC_SPAWN_CONDITIONS[item.condition]?.label ?? item.condition}`,
          }),
          actionButton('删除', () => {
            app.commit((config) => {
              config.ugc.spawnRules = config.ugc.spawnRules.filter((_, position) => position !== index);
            }, { quiet: true });
            render();
          }),
        ],
      })),
    });
  };

  /**
   * Build the custom goal list.
   *
   * @returns {HTMLElement} List element.
   */
  const buildGoalList = () => {
    const items = app.config.ugc?.goals ?? [];
    if (items.length === 0) return el('div.list', { children: [el('p.hint', { text: '还没有自定义目标。' })] });
    return el('div.list', {
      children: items.map((item, index) => el('div.item', {
        children: [
          chip('目标', 'warn'),
          el('span.grow', {
            text: `${UGC_GOAL_KINDS.find((entry) => entry.key === item.kind)?.label ?? item.kind}`
              + `${item.formula ? ` · ${item.formula}` : ''} · x≥${item.targetX} · 需要 ${item.requiredCount} 个`,
          }),
          actionButton('删除', () => {
            app.commit((config) => {
              config.ugc.goals = config.ugc.goals.filter((_, position) => position !== index);
            }, { quiet: true });
            render();
          }),
        ],
      })),
    });
  };

  render();
  return {
    title: 'UGC 内容',
    subtitle: '定义新物质、新反应、特殊生成规则与自定义目标，全部内容参与配置哈希',
    body: [container],
    actions: [actionButton('返回设置', () => context.close())],
    render,
  };
}
