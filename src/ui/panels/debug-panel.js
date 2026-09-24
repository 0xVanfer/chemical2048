/**
 * Debug panel.
 *
 * Shows the whole configuration as the registry sees it: every entry with its value and its digit
 * width, the heaviest sections of the ternary stream, the assembled library statistics, the
 * generation pool and the graph analysis. The entries are browsed one registry group at a time,
 * because sixty rows in one table is a page nobody reads to the end.
 *
 * It also exposes the actions that are only useful while developing: forcing a substance onto the
 * board, printing the board as text, re-encoding the configuration to compare the hash, and ending
 * the round. A placement that cannot happen says why instead of doing nothing.
 */

import { describeConfig, measureConfig } from '../../core/config/registry/index.js?v=1e40725fe8';
import { describeSpawnPool } from '../../core/spawn-pool.js?v=eb56e1da5e';
import { analyzeConfiguration } from '../../core/analysis.js?v=a1a1395c09';
import { isFiniteWorld } from '../../core/world.js?v=ebc0ea5e62';
import { debugPlacementReason } from '../../game/engine.js?v=c5239c6092';
import { actionButton, analysisBlock, gridTable, summaryBlock } from './shared.js?v=16e6181fed';
import { copyText, el, shortHash } from '../dom.js?v=a514e99e58';
import { notify, notifyError } from '../notifications.js?v=c5407b3730';

/**
 * Describe where the next substance comes from.
 *
 * The two worlds draw differently, so the description differs too: an endless world is described by
 * its pool mode and bag, a finite world by the supply it spends, because the ratio and the bag play no
 * part there.
 *
 * @param {object} game Game state.
 * @returns {string} Text summary.
 */
function poolHint(game) {
  const pool = describeSpawnPool(game.spawner.pool);
  if (isFiniteWorld(game.world)) {
    const symbols = game.world.elements.join('/');
    const stock = game.world.stock.join('/');
    return `生成池：${pool}；有限玩法按剩余原料抽取，权重就是还能取出的份数，因此当前概率正比于 ${symbols} = ${stock}。`;
  }
  return `生成池：${pool}；模式 ${game.spawner.mode}，袋抽周期 ${game.spawner.cycleLength}，剩余袋内容 ${game.spawner.peekCycle().length} 项。`;
}

/** Why a substance cannot be placed right now, in the words of the panel. */
const PLACEMENT_ERRORS = Object.freeze({
  unknown: '当前物质库里没有这个物质',
  full: '棋盘已经满了',
  supply: '原料已经没有足够的原子',
});

/**
 * Describe what stops a substance from being placed, if anything.
 *
 * The engine refuses a placement for one of three reasons. The panel asks about them before the
 * button is pressed as well as after, so the control can be disabled with the reason written next to
 * it instead of doing nothing when it is clicked.
 *
 * @param {object} app Application controller.
 * @param {string} formula Substance formula.
 * @returns {string} Reason text, or an empty string when the substance can be placed.
 */
function placementError(app, formula) {
  const reason = debugPlacementReason(app.game, formula);
  return reason === 'ok' ? '' : (PLACEMENT_ERRORS[reason] ?? '未知原因');
}

/**
 * Build the debug section.
 *
 * @param {object} app Application controller.
 * @param {{ close: () => void }} context Section context.
 * @returns {{ title: string, subtitle: string, body: HTMLElement[], actions: HTMLElement[], render: () => void }} Section.
 */
export function createDebugPanel(app, context) {
  const container = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '14px' } });
  let baselineId = app.configId;

  /**
   * Render the panel body.
   *
   * @returns {void}
   */
  const render = () => {
    const config = app.config;
    const rows = describeConfig(config);
    const measure = measureConfig(config);
    const analysis = analyzeConfiguration(config, app.assets.library);

    const hashBlock = el('div', { style: { display: 'flex', 'flex-direction': 'column', gap: '8px' } });
    const hashArea = el('textarea.code', { attrs: { readonly: 'readonly' } });
    hashArea.value = app.configId;
    hashBlock.append(
      el('div.row', {
        children: [
          el('div.stat', {
            children: [
              el('span.label', { text: '配置 ID 长度' }),
              el('span.value', { text: `${app.configId.length} 字符` }),
            ],
          }),
          el('div.stat', {
            children: [
              el('span.label', { text: '三进制位数' }),
              el('span.value', { text: `${measure.total} 位` }),
            ],
          }),
          el('div.stat', {
            children: [
              el('span.label', { text: '配置项数量' }),
              el('span.value', { text: `${rows.length} 项` }),
            ],
          }),
          el('div.stat', {
            children: [
              el('span.label', { text: '与打开面板时相比' }),
              el('span.value', { text: app.configId === baselineId ? '未变化' : '已变化' }),
            ],
          }),
        ],
      }),
      hashArea,
      el('div.row', {
        children: [
          actionButton('复制完整哈希', async () => {
            const ok = await copyText(app.configId);
            if (ok) notify('success', '已复制完整配置 ID', `${app.configId.length} 字符`);
            else notifyError('复制失败', '浏览器拒绝了剪贴板操作');
          }),
          actionButton('以当前配置重算哈希', () => {
            try {
              const fresh = app.recomputeHash();
              const changed = fresh !== app.configId;
              notify(changed ? 'warn' : 'success', changed ? '重算结果与当前哈希不同' : '重算结果一致',
                changed ? '请报告该差异，配置编码应当是可逆且稳定的' : '配置编码可逆且稳定');
              baselineId = app.configId;
              render();
            } catch (error) {
              notifyError('重算失败', error);
            }
          }),
        ],
      }),
    );

    // The entries are browsed one group at a time. The whole configuration is sixty odd rows, which
    // is three screens of table, and this panel exists to be read rather than to be scrolled: the
    // groups are the ones the registry declares, and every button carries its row count so nothing
    // is hidden.
    const groups = [];
    for (const row of rows) {
      const found = groups.find((entry) => entry.name === row.group);
      if (found) found.rows.push(row);
      else groups.push({ name: row.group, rows: [row] });
    }
    let openGroup = groups[0]?.name ?? '';
    // Which group is open is a state a reader has to be able to hear, not only see, so the buttons
    // are tabs with a selected state rather than plain buttons that only look highlighted.
    const groupButtons = el('div.entry-groups', { attrs: { role: 'tablist', 'aria-label': '配置项分组' } });
    const groupTable = el('div.entry-panel', {
      attrs: { id: 'debug-entries', role: 'tabpanel' },
      style: { display: 'flex', 'flex-direction': 'column', gap: '10px' },
    });

    /** Show the entries and the heaviest sections of the open group. */
    const paintGroup = () => {
      const current = groups.find((entry) => entry.name === openGroup) ?? groups[0];
      openGroup = current?.name ?? '';
      groupButtons.replaceChildren(...groups.map((entry) => el('button', {
        text: `${entry.name} ${entry.rows.length}`,
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': entry.name === openGroup ? 'true' : 'false',
          'aria-controls': 'debug-entries',
        },
        on: {
          click: () => {
            openGroup = entry.name;
            paintGroup();
          },
        },
      })));
      const heaviest = measure.sections
        .filter((section) => section.group === openGroup)
        .sort((left, right) => right.digits - left.digits)
        .slice(0, 4);
      groupTable.replaceChildren(
        gridTable(
          [{ label: '配置项' }, { label: '键' }, { label: '位宽', className: 'num' }, { label: '当前值' }],
          (current?.rows ?? []).map((row) => ({
            cells: [row.label, el('span.mono', { text: row.key }), String(row.digits), row.value],
          })),
        ),
        heaviest.length > 0
          ? gridTable(
            [{ label: '最重的段落' }, { label: '说明' }, { label: '位数', className: 'num' }],
            heaviest.map((section) => ({
              cells: [el('span.mono', { text: section.key }), section.label, String(section.digits)],
            })),
          )
          : el('p.hint', { text: '这个分组没有占用任何位宽。' }),
      );
    };
    paintGroup();

    const actionBlock = el('div.row', {
      children: [
        (() => {
          const select = el('select');
          for (const substance of app.assets.library.substances) {
            select.append(el('option', { text: substance.key, attrs: { value: substance.key } }));
          }
          select.value = app.assets.library.substances.at(-1)?.key ?? '';
          const note = el('p.hint');
          const button = actionButton('生成到棋盘', () => {
            const result = app.debugSpawn(select.value);
            if (result.tile) notify('success', '已生成', `${select.value} 已放到棋盘上`);
            else notify('warn', '生成失败', placementError(app, select.value) || '未知原因');
            render();
          });
          // The control says what it can do right now instead of doing nothing when it is pressed.
          const refresh = () => {
            const blocked = placementError(app, select.value);
            button.disabled = Boolean(blocked);
            note.textContent = blocked
              ? `现在放不下：${blocked}。`
              : '放下的方块按物质库里的组成写入棋盘'
                + `${isFiniteWorld(app.game.world) ? '，并从原料里扣掉它的原子' : ''}。`;
          };
          select.addEventListener('change', refresh);
          refresh();
          return el('div', {
            style: { display: 'flex', 'flex-direction': 'column', gap: '6px', flex: '1 1 260px' },
            children: [
              // The note is above the control it explains: below it, it was the first thing a small
              // screen cut off, which is exactly the line saying why nothing happened.
              note,
              el('div', { style: { display: 'flex', gap: '8px' }, children: [select, button] }),
            ],
          });
        })(),
        actionButton('棋盘文本快照', async () => {
          const text = app.boardText();
          console.log(text);
          const ok = await copyText(text);
          if (ok) notify('success', '棋盘文本已复制', '同时打印到了控制台');
          else notify('info', '棋盘文本已打印', '请查看浏览器控制台');
        }),
      ],
    });

    container.replaceChildren(
      el('div.field', { children: [el('span.label', { text: '配置哈希' }), hashBlock] }),
      el('div.field', { children: [el('span.label', { text: '调试动作' }), actionBlock] }),
      el('div.field', {
        children: [
          el('span.label', { text: '运行状态' }),
          summaryBlock([
            { label: '步数', value: String(app.game.step) },
            { label: '最高产物', value: app.game.stats.maxProduct || '—' },
            { label: '合成次数', value: String(app.game.stats.combinations) },
            { label: '生成次数', value: String(app.game.stats.spawns) },
          ]),
          analysisBlock(analysis),
          el('p.hint', {
            text: poolHint(app.game),
          }),
        ],
      }),
      el('div.field', {
        children: [
          el('span.label', { text: `全部配置项（共 ${rows.length} 项，按注册项分组浏览，值由注册表顺序解码得到）` }),
          groupButtons,
          groupTable,
        ],
      }),
      el('p.hint', {
        text: `当前哈希 ${shortHash(app.configId, 40, 12)}。任何配置改动都会立即重新编码整条三进制位序列，因此调试面板看到的位数就是哈希里真实占用的位数。`,
      }),
    );
  };

  render();
  return {
    title: '调试面板',
    subtitle: '注册表、位宽、可达性与运行状态',
    body: [container],
    actions: [actionButton('返回设置', () => context.close())],
    render,
  };
}
