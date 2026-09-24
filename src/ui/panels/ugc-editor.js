/**
 * UGC editor.
 *
 * User generated content extends a configuration with new substances and special generation rules.
 * Everything typed here goes through the same validation as imported content: the formula must be
 * canonical element-count notation and a referenced substance must exist in the library. The panel
 * also shows the reachability analysis so a broken extension is visible at once.
 *
 * New combinations are deliberately not part of this panel. Whether two substances combine is
 * computed from their compositions, so adding a substance is all it takes to make the combinations
 * that involve it possible; there is no rule to write.
 */

import { validateConfigAssets } from '../../core/config/validate-config.js?v=76d522e9fe';
import { UGC_SPAWN_CONDITIONS, RATE_LEVELS } from '../../core/config/options.js?v=9f2f51bb0b';
import { validateSubstanceDraft } from '../../core/substance.js?v=21c2b49a35';
import { actionButton, analysisBlock, summaryBlock, textInput } from './shared.js?v=16e6181fed';
import { checkbox, chip, el, select } from '../dom.js?v=a514e99e58';
import { notify, notifyError } from '../notifications.js?v=c5407b3730';

/**
 * Build the UGC section.
 *
 * @param {object} app Application controller.
 * @param {{ close: () => void }} context Section context.
 * @returns {{ title: string, subtitle: string, body: HTMLElement[], actions: HTMLElement[], render: () => void }} Section.
 */
export function createUgcEditor(app, context) {
  const draft = { substance: '', spawnFormula: '' };
  const container = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '14px' } });

  /**
   * Patch the UGC block of the configuration.
   *
   * The round is remapped rather than restarted, for the same reason the substance library is: a
   * substance that was added or removed is something the board can follow, and a player who is in the
   * middle of a level should not lose it to an edit that does not have to cost them the board. A tile
   * of a substance that is gone is the one thing that cannot be remapped, and the board says so.
   *
   * @param {object} patchValue Partial UGC patch.
   * @param {string} [title] Notification title.
   * @returns {void}
   */
  const patchUgc = (patchValue, title) => {
    app.commit((config) => {
      config.ugc = { ...(config.ugc ?? {}), ...patchValue };
    }, { quiet: true, restart: false });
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
      ],
    });

    const summary = summaryBlock([
      { label: 'UGC 物质', value: String((ugc.substances ?? []).length) },
      { label: '特殊生成规则', value: String((ugc.spawnRules ?? []).length) },
      { label: '物质库', value: `${library.substances.length} 种` },
      { label: '可合成组合', value: `${validation.analysis?.summary.pairs ?? 0} 组` },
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
                };
              }, { quiet: true, restart: false });
              notify('success', '已添加 UGC 物质', result.formula);
              draft.substance = '';
              render();
            }),
          ],
        }),
        buildSubstanceList(),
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
              }, { quiet: true, restart: false });
              notify('success', '已添加特殊生成规则', formula);
              draft.spawnFormula = '';
              render();
            }),
          ],
        }),
        buildSpawnList(),
      ],
    });

    container.replaceChildren(
      summary,
      toggles,
      substanceSection,
      spawnSection,
      el('div.field', { children: [el('span.label', { text: '可达性分析' }), analysisBlock(validation.analysis)] }),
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
            }, { quiet: true, restart: false });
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
            }, { quiet: true, restart: false });
            render();
          }),
        ],
      })),
    });
  };

  render();
  return {
    title: 'UGC 内容',
    subtitle: '定义新物质与特殊生成规则，全部内容参与配置哈希',
    body: [container],
    actions: [actionButton('返回设置', () => context.close())],
    render,
  };
}
