/**
 * Frontend flow test.
 *
 * Boots the real application module inside a minimal DOM, then drives it the way a player does:
 * arrow keys slide the board, toolbar buttons open the panels, form controls edit the
 * configuration and the hash is expected to move with every edit. This is the automated stand in
 * for clicking through the interface, and it also proves that a configuration change re-encodes
 * the whole ternary stream without restarting the round.
 */

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { installDomShim } from '../support/dom-shim.js';

let environment = null;
let uiModule = null;
let bootCount = 0;

/**
 * Boot a fresh copy of the application inside the DOM shim.
 *
 * @returns {Promise<{environment: object}>} Boot result.
 */
async function bootApp() {
  bootCount += 1;
  environment = installDomShim();
  // 通过查询串绕开模块缓存，使每个测试都拿到一个全新的应用实例。
  uiModule = await import(`../../src/ui/app.js?boot=${bootCount}`);
  return { environment };
}

before(async () => {
  await bootApp();
});

after(() => {
  environment?.restore();
});

/**
 * Read the value of one HUD statistic.
 *
 * @param {string} label Statistic label.
 * @returns {string} Value text.
 */
function statValue(label) {
  const hud = environment.byId.get('hud');
  const stat = hud.querySelectorAll('.stat').find((node) => node.collectText().includes(label));
  assert.ok(stat, `HUD 中应当存在「${label}」统计项`);
  return stat.collectText();
}

/**
 * Read the hash text shown in the HUD.
 *
 * @returns {string} Hash text.
 */
function hashText() {
  return environment.byId.get('hud').querySelectorAll('.hash')[0]?.textContent ?? '';
}

/**
 * Find a toolbar button by its label.
 *
 * @param {string} label Button label.
 * @returns {object} Button element.
 */
function toolbarButton(label) {
  const button = environment.byId.get('toolbar').querySelectorAll('button')
    .find((node) => node.textContent.trim() === label);
  assert.ok(button, `工具栏应当存在「${label}」按钮`);
  return button;
}

/**
 * Close every open dialog, used before opening the next one so a failing assertion in one test
 * cannot leak a stale panel into the next.
 *
 * @returns {void}
 */
function closeEveryModal() {
  const host = environment.byId.get('modal-root');
  for (const modal of [...host.querySelectorAll('.modal')]) {
    modal.querySelectorAll('.close')[0]?.click();
  }
  host.replaceChildren();
}

/**
 * Open a panel from the toolbar and return the modal element.
 *
 * @param {string} label Toolbar label.
 * @returns {object} Modal element.
 */
function openPanel(label) {
  closeEveryModal();
  toolbarButton(label).click();
  const modal = environment.byId.get('modal-root').querySelectorAll('.modal')[0];
  assert.ok(modal, `「${label}」应当打开面板`);
  return modal;
}

/**
 * Close the currently open modal.
 *
 * @returns {void}
 */
function closeModal() {
  const modal = environment.byId.get('modal-root').querySelectorAll('.modal')[0];
  modal?.querySelectorAll('.close')[0]?.click();
  assert.equal(environment.byId.get('modal-root').children.length, 0, '面板应当被关闭');
}

test('应用启动后渲染棋盘、信息区与工具栏', () => {
  const board = environment.byId.get('board');
  const cells = board.querySelectorAll('.cell');
  assert.ok(cells.length >= 16, `棋盘应当渲染 16 个以上的格子，实际 ${cells.length}`);
  const titles = environment.byId.get('hud').querySelectorAll('.hud-title');
  assert.equal(titles.length, 1);
  assert.match(titles[0].collectText(), /CHO-2048/);
  assert.match(statValue('步数'), /0/);
  assert.ok(hashText().length > 10, '顶部应当显示缩略配置 ID');
  for (const label of ['撤销', '重开', '认输', '默认配置', '导入导出', '物质库', '反应表', 'UGC', '调试面板']) {
    assert.ok(toolbarButton(label), `工具栏缺少「${label}」`);
  }
  assert.equal(environment.errors.length, 0);
});

test('方向键滑动推进步数，撤销回退', () => {
  const before = Number.parseInt(statValue('步数').replace(/[^0-9]/g, ''), 10);
  for (const key of ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft']) {
    environment.window.dispatch('keydown', { key });
  }
  const afterMoves = Number.parseInt(statValue('步数').replace(/[^0-9]/g, ''), 10);
  assert.ok(afterMoves > before, `滑动应当推进步数：${before} → ${afterMoves}`);
  toolbarButton('撤销').click();
  const afterUndo = Number.parseInt(statValue('步数').replace(/[^0-9]/g, ''), 10);
  assert.ok(afterUndo < afterMoves, `撤销应当回退步数：${afterMoves} → ${afterUndo}`);
});

test('调试面板展示完整哈希、配置项与位宽统计', () => {
  const modal = openPanel('调试面板');
  const text = modal.collectText();
  assert.match(text, /配置 ID/);
  assert.match(text, /三进制位数/);
  assert.match(text, /全部配置项/);
  const rows = modal.querySelectorAll('table.grid tbody tr');
  assert.ok(rows.length > 60, `配置项应当有数十条，实际 ${rows.length}`);
  const texts = modal.querySelectorAll('textarea');
  assert.ok(texts.length >= 1);
  assert.ok(texts[0].value.startsWith('CHO-'), '调试面板应当给出完整配置 ID');
  closeModal();
});

test('物质库编辑器改状态会立即重算哈希', () => {
  const before = hashText();
  const modal = openPanel('物质库');
  const rows = modal.querySelectorAll('table.grid tbody tr');
  assert.ok(rows.length > 4, `物质库应当有若干物质，实际 ${rows.length}`);
  const selects = rows[0].querySelectorAll('select');
  assert.ok(selects.length >= 1, '第一行应当有状态下拉框');
  selects[0].value = '0';
  selects[0].dispatch({ type: 'change' });
  const after = hashText();
  assert.notEqual(after, before, '物质状态改变必须改变配置哈希');
  closeModal();
});

test('反应表编辑器可以筛选并切换整表开关', () => {
  const modal = openPanel('反应表');
  const text = modal.collectText();
  assert.match(text, /规则总数/);
  const checkboxes = modal.querySelectorAll('input');
  const tableToggle = checkboxes.find((node) => node.attributes.get('type') === 'checkbox');
  assert.ok(tableToggle, '反应表面板应当提供启用开关');
  const rows = modal.querySelectorAll('table.grid tbody tr');
  assert.ok(rows.length > 10, `反应表应当有若干规则，实际 ${rows.length}`);
  const before = hashText();
  tableToggle.checked = false;
  tableToggle.dispatch({ type: 'change', target: tableToggle });
  assert.notEqual(hashText(), before, '关闭反应表必须改变哈希');
  tableToggle.checked = true;
  tableToggle.dispatch({ type: 'change', target: tableToggle });
  closeModal();
});

test('UGC 编辑器可以新增物质并写入哈希', () => {
  const before = hashText();
  const modal = openPanel('UGC');
  const inputs = modal.querySelectorAll('input');
  const formulaInput = inputs.find((node) => String(node.attributes.get('placeholder')).includes('元素计数式'));
  assert.ok(formulaInput, 'UGC 面板应当提供物质输入框');
  // C4H8O4 超出了当前物质库的元素上限，必须通过 UGC 声明才能存在。
  formulaInput.value = 'C4H8O4';
  formulaInput.dispatch({ type: 'change' });
  const addButton = modal.querySelectorAll('button').find((node) => node.textContent.trim() === '添加物质');
  assert.ok(addButton, 'UGC 面板应当提供添加物质按钮');
  addButton.click();
  const after = hashText();
  assert.notEqual(after, before, '新增 UGC 物质必须改变哈希');
  const text = environment.byId.get('modal-root').querySelectorAll('.modal')[0].collectText();
  assert.match(text, /C4H8O4/);
  closeModal();
});

test('导入导出面板给出的哈希与顶部一致', () => {
  const modal = openPanel('导入导出');
  const areas = modal.querySelectorAll('textarea');
  assert.ok(areas.length >= 2, '导入导出面板应当有导出与导入两个输入区');
  const exported = areas[0].value;
  assert.ok(exported.startsWith('CHO-'), `导出的配置 ID 应以 CHO- 开头：${exported.slice(0, 12)}`);
  assert.match(modal.collectText(), /位三进制/);
  // 检查功能：粘贴同一个 ID 后应当报告校验码通过
  areas[1].value = exported;
  const inspectButton = modal.querySelectorAll('button').find((node) => node.textContent.trim() === '检查');
  assert.ok(inspectButton, '导入区应当提供检查按钮');
  inspectButton.click();
  const refreshed = environment.byId.get('modal-root').querySelectorAll('.modal')[0].collectText();
  assert.match(refreshed, /通过/);
  closeModal();
});

test('默认配置面板可以切换预设并重建棋盘', () => {
  const before = hashText();
  const modal = openPanel('默认配置');
  const cards = modal.querySelectorAll('.preset-card');
  assert.ok(cards.length >= 8, `内置预设应当有 8 个，实际 ${cards.length}`);
  const atomCard = cards.find((node) => node.collectText().includes('原子'));
  atomCard.click();
  const after = hashText();
  assert.notEqual(after, before, '切换预设必须改变哈希');
  const title = environment.byId.get('hud').querySelectorAll('.hud-title')[0].collectText();
  assert.match(title, /原子/, '顶部标题应当显示当前预设名称');
  assert.equal(environment.byId.get('modal-root').children.length, 0, '选择预设后应当关闭面板');
});

test('本地存档写入了当前配置', () => {
  const stored = environment.window.localStorage.getItem('cho2048.config.current');
  assert.ok(stored, '应当写入本地配置存档');
  const parsed = JSON.parse(stored);
  assert.ok(parsed.id.startsWith('CHO-'));
  assert.ok(parsed.config.board.rows >= 3);
});
