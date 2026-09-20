/**
 * Debug panel.
 *
 * Shows the whole configuration as the registry sees it: every entry with its value and its
 * digit width, the heaviest sections of the ternary stream, the assembled library and reaction
 * table statistics, the generation pool and the graph analysis. It also exposes the actions
 * that are only useful while developing: forcing a substance onto the board, printing the board
 * as text, re-encoding the configuration to compare the hash, and ending the round.
 */

import { describeConfig, measureConfig } from '../../core/config/registry.js';
import { describeSpawnPool } from '../../core/spawn-pool.js';
import { analyzeConfiguration } from '../../core/analysis.js';
import { actionButton, analysisBlock, gridTable, summaryBlock } from './shared.js';
import { copyText, el, shortHash } from '../dom.js';
import { notify, notifyError } from '../notifications.js?v=20260920-2';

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
    const analysis = analyzeConfiguration(config, app.assets.library, app.assets.table);
    const pool = analysis.pool;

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

    const heaviest = measure.sections
      .slice()
      .sort((left, right) => right.digits - left.digits)
      .slice(0, 8);

    const entryRows = rows.map((row) => ({
      cells: [
        row.group,
        row.label,
        el('span.mono', { text: row.key }),
        String(row.digits),
        row.value,
      ],
    }));

    const actionBlock = el('div.row', {
      children: [
        (() => {
          const select = el('select');
          for (const substance of app.assets.library.substances) {
            select.append(el('option', { text: substance.key, attrs: { value: substance.key } }));
          }
          select.value = app.assets.library.substances.at(-1)?.key ?? '';
          return el('div', {
            style: { display: 'flex', gap: '8px', flex: '1 1 260px' },
            children: [
              select,
              actionButton('生成到棋盘', () => {
                const tile = app.debugSpawn(select.value);
                if (tile) notify('success', '已生成', `${select.value} 已放到棋盘上`);
                else notify('warn', '生成失败', '棋盘已满或该物质不可用');
                render();
              }),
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
        actionButton('认输结束', () => {
          app.forfeit();
          render();
        }),
      ],
    });

    container.replaceChildren(
      el('div.field', { children: [el('span.label', { text: '配置哈希' }), hashBlock] }),
      el('div.field', {
        children: [
          el('span.label', { text: '位宽最重的段落' }),
          gridTable(
            [{ label: '配置项' }, { label: '说明' }, { label: '分组' }, { label: '位数' }],
            heaviest.map((section) => ({
              cells: [el('span.mono', { text: section.key }), section.label, section.group, String(section.digits)],
            })),
          ),
        ],
      }),
      el('div.field', {
        children: [
          el('span.label', { text: '运行状态' }),
          summaryBlock([
            { label: '步数', value: String(app.game.step) },
            { label: '棋盘占用', value: `${app.game.board.cells.filter(Boolean).length} / ${app.game.rows * app.game.cols}` },
            { label: '最高目标态 x', value: String(app.game.stats.maxX) },
            { label: '最高产物', value: app.game.stats.maxProduct || '—' },
            { label: '反应次数', value: String(app.game.stats.reactions) },
            { label: '生成次数', value: String(app.game.stats.spawns) },
          ]),
          analysisBlock(analysis),
          el('p.hint', {
            text: `生成池：${describeSpawnPool(pool)}；模式 ${app.game.spawner.mode}，袋抽周期 ${app.game.spawner.cycleLength}，剩余袋内容 ${app.game.spawner.peekCycle().length} 项。`,
          }),
        ],
      }),
      el('div.field', { children: [el('span.label', { text: '调试动作' }), actionBlock] }),
      el('div.field', {
        children: [
          el('span.label', { text: `全部配置项（共 ${rows.length} 项，值均由注册表顺序解码得到）` }),
          gridTable(
            [{ label: '分组' }, { label: '配置项' }, { label: '键' }, { label: '位宽' }, { label: '当前值' }],
            entryRows,
          ),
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
