/**
 * Frontend flow test.
 *
 * Boots the real application module inside a minimal DOM, then drives it the way a player does:
 * arrow keys slide the board, the settings entry leaves the game, each settings section edits the
 * configuration, and the hash is expected to move with every edit. This is the automated stand in
 * for clicking through the interface.
 *
 * Two invariants are asserted on every step because they are what the interface was rewritten for:
 * the playing surface and the settings surface are never both visible, and the board container
 * never holds anything but the board.
 */

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { el } from '../../src/ui/dom.js';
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
 * Read the current step count.
 *
 * @returns {number} Step count, or -1 when the HUD does not show it.
 */
function stepCount() {
  const value = Number.parseInt(statValue('步数').replace(/[^0-9]/g, ''), 10);
  return Number.isNaN(value) ? -1 : value;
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
 * Find a button inside a container by its label.
 *
 * @param {object} container Container element.
 * @param {string} label Button label.
 * @returns {object} Button element.
 */
function buttonByLabel(container, label) {
  const button = container.querySelectorAll('button')
    .find((node) => node.textContent.trim() === label);
  assert.ok(button, `找不到按钮「${label}」`);
  return button;
}

/**
 * Assert that exactly one of the two surfaces is visible.
 *
 * @param {'play'|'settings'} expected Visible surface.
 * @returns {object} The visible surface element.
 */
function assertSurface(expected) {
  const play = environment.byId.get('view-play');
  const settings = environment.byId.get('settings-root');
  assert.equal(play.hidden, expected !== 'play', '游戏视图的可见性不符合预期');
  assert.equal(settings.hidden, expected !== 'settings', '设置视图的可见性不符合预期');
  return expected === 'play' ? play : settings;
}

/**
 * Leave the game through the settings entry.
 *
 * @returns {object} Settings view element.
 */
function openSettings() {
  buttonByLabel(environment.byId.get('hud'), '设置').click();
  return assertSurface('settings');
}

/**
 * Return to the settings index from wherever the settings page is.
 *
 * @returns {object} Settings view element.
 */
function openSettingsIndex() {
  const settings = environment.byId.get('settings-root');
  const back = settings.querySelectorAll('button')
    .find((node) => node.textContent.trim() === '返回设置');
  if (back) back.click();
  return assertSurface('settings');
}

/**
 * Open one settings section from the index.
 *
 * @param {string} name Section card title.
 * @returns {object} Settings view element.
 */
function openSection(name) {
  const index = openSettingsIndex();
  const card = index.querySelectorAll('.settings-card')
    .find((node) => node.collectText().includes(name));
  assert.ok(card, `设置索引中应当有「${name}」`);
  card.click();
  const view = assertSurface('settings');
  assert.ok(view.querySelectorAll('.section-body').length > 0, `「${name}」分区应当渲染内容`);
  return view;
}

/**
 * Return to the game from wherever the settings page is.
 *
 * @returns {object} Play view element.
 */
function backToGame() {
  const settings = environment.byId.get('settings-root');
  buttonByLabel(settings, '回到对局').click();
  return assertSurface('play');
}

test('类名里的多个类名会被拆成独立 token', () => {
  // 真实浏览器的 classList.add 会拒绝含空格的 token；这里同时验证拆分逻辑与 shim 的严格性。
  const node = el('span', { class: 'formula small', text: 'CH2O' });
  assert.equal(node.className, 'formula small');
  const composed = el('div.tile.flash', { class: ['target', 'glow'] });
  assert.equal(composed.className, 'tile flash target glow');
});

test('启动后进入游戏页并渲染棋盘、信息区与对局工具栏', () => {  const play = assertSurface('play');
  const board = environment.byId.get('board');
  const cells = board.querySelectorAll('.cell');
  assert.ok(cells.length >= 16, `棋盘应当渲染 16 个以上的格子，实际 ${cells.length}`);
  assert.ok(board.querySelectorAll('.tile').length >= 1, '开局棋盘上应当有方块');

  const titles = environment.byId.get('hud').querySelectorAll('.hud-title');
  assert.equal(titles.length, 1);
  assert.match(titles[0].collectText(), /CHO-2048/);
  assert.equal(stepCount(), 0);
  assert.ok(hashText().length > 10, '顶部应当显示缩略配置 ID');
  assert.equal(environment.byId.get('board-banner').hidden, true, '对局进行中不得显示结果提示');

  const toolbar = environment.byId.get('toolbar');
  for (const label of ['撤销', '重开', '认输', '新的一局']) {
    buttonByLabel(toolbar, label);
  }
  // 载入提示在首帧之前被移除，否则界面里会一直挂着一句「正在载入」。
  assert.equal(environment.byId.get('boot-note').isConnected, false, '启动成功后必须移除载入提示');
  assert.equal(environment.errors.length, 0);
});

test('对局工具栏里不出现任何配置入口', () => {
  const toolbar = environment.byId.get('toolbar');
  const labels = toolbar.querySelectorAll('button').map((node) => node.textContent.trim());
  for (const forbidden of ['默认配置', '导入导出', '物质库', '反应表', 'UGC', '调试面板']) {
    assert.equal(labels.includes(forbidden), false, `对局工具栏不得出现配置入口「${forbidden}」`);
  }
  assert.deepEqual(labels, ['撤销', '重开', '认输', '新的一局']);
});

test('棋盘容器里只有格子与方块，没有任何覆盖层', () => {
  const board = environment.byId.get('board');
  const classes = board.children.map((node) => String(node.className));
  assert.ok(classes.length >= 16, `棋盘应当有格子与方块，实际 ${classes.length}`);
  for (const className of classes) {
    assert.ok(
      className.includes('cell') || className.includes('tile'),
      `棋盘里出现了非格子元素：${className}`,
    );
  }
  assert.equal(environment.byId.get('board-shell').querySelectorAll('.board-overlay').length, 0);
});

test('方向键滑动推进步数，撤销回退', () => {
  const before = stepCount();
  for (const key of ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft']) {
    environment.window.dispatch('keydown', { key });
  }
  const afterMoves = stepCount();
  assert.ok(afterMoves > before, `滑动应当推进步数：${before} → ${afterMoves}`);
  buttonByLabel(environment.byId.get('toolbar'), '撤销').click();
  const afterUndo = stepCount();
  assert.ok(afterUndo < afterMoves, `撤销应当回退步数：${afterMoves} → ${afterUndo}`);
});

test('设置入口进入独立的设置页，游戏视图同时隐藏', () => {
  const settings = openSettings();
  assert.equal(settings.querySelectorAll('.board').length, 0, '设置页不得包含棋盘');
  assert.equal(settings.querySelectorAll('.tile').length, 0, '设置页不得包含方块');
  const cards = settings.querySelectorAll('.settings-card').map((node) => node.collectText());
  assert.equal(cards.length, 6, `设置分区应当有 6 项，实际 ${cards.length}`);
  for (const name of ['默认配置与预设', '导入与导出', '物质库', '反应表', 'UGC 内容', '调试面板']) {
    assert.ok(cards.some((text) => text.includes(name)), `设置索引缺少「${name}」`);
  }
});

test('停留在设置页时方向键不会驱动棋盘', () => {
  assertSurface('settings');
  const before = stepCount();
  for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight']) {
    environment.window.dispatch('keydown', { key });
  }
  assert.equal(stepCount(), before, '设置页里方向键不应当改变对局');
});

test('物质库分区改状态会立即重算哈希', () => {
  const before = hashText();
  const section = openSection('物质库');
  const rows = section.querySelectorAll('table.grid tbody tr');
  assert.ok(rows.length > 4, `物质库应当有若干物质，实际 ${rows.length}`);
  const selects = rows[0].querySelectorAll('select');
  assert.ok(selects.length >= 1, '第一行应当有状态下拉框');
  selects[0].value = '0';
  selects[0].dispatch({ type: 'change' });
  assert.notEqual(hashText(), before, '物质状态改变必须改变配置哈希');
  assertSurface('settings');
});

test('反应表分区可以筛选并切换整表开关', () => {
  const section = openSection('反应表');
  assert.match(section.collectText(), /规则总数/);
  const tableToggle = section.querySelectorAll('input')
    .find((node) => node.attributes.get('type') === 'checkbox');
  assert.ok(tableToggle, '反应表分区应当提供启用开关');
  const rows = section.querySelectorAll('table.grid tbody tr');
  assert.ok(rows.length > 10, `反应表应当有若干规则，实际 ${rows.length}`);
  const before = hashText();
  tableToggle.checked = false;
  tableToggle.dispatch({ type: 'change', target: tableToggle });
  assert.notEqual(hashText(), before, '关闭反应表必须改变哈希');
  tableToggle.checked = true;
  tableToggle.dispatch({ type: 'change', target: tableToggle });
});

test('UGC 分区可以新增物质并写入哈希', () => {
  const before = hashText();
  const section = openSection('UGC 内容');
  const formulaInput = section.querySelectorAll('input')
    .find((node) => String(node.attributes.get('placeholder')).includes('元素计数式'));
  assert.ok(formulaInput, 'UGC 分区应当提供物质输入框');
  // C4H8O4 超出了当前物质库的元素上限，必须通过 UGC 声明才能存在。
  formulaInput.value = 'C4H8O4';
  formulaInput.dispatch({ type: 'change' });
  buttonByLabel(section, '添加物质').click();
  assert.notEqual(hashText(), before, '新增 UGC 物质必须改变哈希');
  assert.match(section.collectText(), /C4H8O4/);
});

test('导入导出分区的哈希与顶部一致', () => {
  const section = openSection('导入与导出');
  const areas = section.querySelectorAll('textarea');
  assert.ok(areas.length >= 2, '导入导出分区应当有导出与导入两个输入区');
  const exported = areas[0].value;
  assert.ok(exported.startsWith('CHO-'), `导出的配置 ID 应以 CHO- 开头：${exported.slice(0, 12)}`);
  assert.match(section.collectText(), /位三进制/);
  areas[1].value = exported;
  buttonByLabel(section, '检查').click();
  assert.match(section.collectText(), /通过/);
});

test('默认配置分区可以切换预设并重建棋盘', () => {
  const before = hashText();
  const section = openSection('默认配置与预设');
  const cards = section.querySelectorAll('.preset-card');
  assert.ok(cards.length >= 8, `内置预设应当有 8 个，实际 ${cards.length}`);
  cards.find((node) => node.collectText().includes('原子')).click();
  assert.notEqual(hashText(), before, '切换预设必须改变哈希');
  const title = environment.byId.get('hud').querySelectorAll('.hud-title')[0].collectText();
  assert.match(title, /原子/, '顶部标题应当显示当前预设名称');
  // 载入预设后应当留在设置页，而不是把玩家丢回棋盘。
  assertSurface('settings');
});

test('调试面板分区展示完整哈希、配置项与位宽统计', () => {
  const section = openSection('调试面板');
  const text = section.collectText();
  assert.match(text, /配置 ID/);
  assert.match(text, /三进制位数/);
  assert.match(text, /全部配置项/);
  const rows = section.querySelectorAll('table.grid tbody tr');
  assert.ok(rows.length > 60, `配置项应当有数十条，实际 ${rows.length}`);
  const areas = section.querySelectorAll('textarea');
  assert.ok(areas.length >= 1);
  assert.ok(areas[0].value.startsWith('CHO-'), '调试面板应当给出完整配置 ID');
});

test('从设置页返回对局后棋盘照常可用', () => {
  backToGame();
  assert.ok(environment.byId.get('board').querySelectorAll('.tile').length >= 1, '返回后棋盘应当有方块');
  assert.equal(environment.byId.get('settings-root').children.length, 0, '离开设置页后应当清空内容');
  const before = stepCount();
  environment.window.dispatch('keydown', { key: 'ArrowDown' });
  assert.ok(stepCount() >= before, '返回对局后方向键应当重新生效');
});

test('快速轻扫在越过阈值时立即结算滑动，一个手势只结算一次', () => {
  assertSurface('play');
  buttonByLabel(environment.byId.get('toolbar'), '新的一局').click();
  const shell = environment.byId.get('board-shell');
  const drags = [
    { dx: 0, dy: -70 },
    { dx: -70, dy: 0 },
    { dx: 0, dy: 70 },
    { dx: 70, dy: 0 },
  ];
  let settled = false;
  for (const drag of drags) {
    const before = stepCount();
    shell.dispatch({ type: 'pointerdown', pointerId: 7, clientX: 200, clientY: 200 });
    // 轻扫的手势在移动阶段就已经越过阈值，抬指可能来得很晚，滑动不能等到那时才生效。
    shell.dispatch({ type: 'pointermove', pointerId: 7, clientX: 200 + drag.dx, clientY: 200 + drag.dy });
    if (stepCount() > before) {
      settled = true;
      break;
    }
    shell.dispatch({ type: 'pointerup', pointerId: 7, clientX: 200 + drag.dx, clientY: 200 + drag.dy });
  }
  assert.ok(settled, '越过阈值的轻扫应当推进步数');
  const afterMove = stepCount();
  shell.dispatch({ type: 'pointerup', pointerId: 7, clientX: 100, clientY: 100 });
  assert.equal(stepCount(), afterMove, '同一个手势只能结算一次');
});

test('对局结束提示排在棋盘下方，不会覆盖棋盘', () => {
  buttonByLabel(environment.byId.get('toolbar'), '认输').click();
  const banner = environment.byId.get('board-banner');
  assert.equal(banner.hidden, false, '认输后应当显示结果提示');
  assert.match(banner.collectText(), /本局结束/);
  assert.equal(environment.byId.get('board-shell').querySelectorAll('.board-overlay').length, 0);
});

test('本地存档写入了当前配置', () => {
  const stored = environment.window.localStorage.getItem('cho2048.config.current');
  assert.ok(stored, '应当写入本地配置存档');
  const parsed = JSON.parse(stored);
  assert.ok(parsed.id.startsWith('CHO-'));
  assert.ok(parsed.config.board.rows >= 3);
});
