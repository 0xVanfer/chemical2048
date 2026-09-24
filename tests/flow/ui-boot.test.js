/**
 * Frontend flow test.
 *
 * Boots the real application module inside a minimal DOM, then drives it the way a player does:
 * arrow keys slide the board, the settings entry leaves the game, each settings section edits the
 * configuration, and the hash is expected to move with every edit. This is the automated stand in
 * for clicking through the interface.
 *
 * Three invariants are asserted on every step because they are what the interface was rewritten
 * for: the playing surface and the settings surface are never both visible, the board container
 * never holds anything but the board, and playing a round never raises a notification.
 */

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { el } from '../../src/ui/dom.js';
import { STATUS } from '../../src/core/status.js';
import { installDomShim } from '../support/dom-shim.js';
import { buildAssets, exportSubstanceStates } from '../../src/core/config/assets.js';
import { CONFIG_FORMAT_VERSION } from '../../src/core/config/codec.js';
import { createBaseConfig } from '../../src/core/config/defaults.js';
import { listPresets, presetConfig, presetId } from '../../src/core/config/index.js';
import { STORAGE_KEYS } from '../../src/ui/storage.js';

let environment = null;
let uiModule = null;
let bootCount = 0;

/**
 * Boot a fresh copy of the application inside the DOM shim.
 *
 * @returns {Promise<{environment: object}>} Boot result.
 */
async function bootApp(storedConfig = null) {
  bootCount += 1;
  environment = installDomShim();
  if (storedConfig) {
    // A configuration stored before boot is what the application loads, which is how a case can
    // drive an exact level instead of whatever the last case left behind.
    environment.window.localStorage.setItem(
      STORAGE_KEYS.CONFIG_KEY,
      JSON.stringify({ id: '', config: storedConfig }),
    );
  }
  // Bypass the module cache with a query string so every test gets a brand new application instance.
  uiModule = await import(`../../src/ui/app.js?boot=${bootCount}`);
  return { environment };
}

/**
 * Build a finite level whose goal can be reached in one combination.
 *
 * The goal is CH2O, the shallowest sugar, and the generation pool is a custom sequence that puts
 * carbon and water on the opening board. Both are substances the library holds, so the pair merges
 * as soon as it is packed into one line: the target is produced deterministically, which is what
 * makes the clear path testable at all.
 *
 * @returns {object} Configuration object.
 */
function tinyFiniteLevel() {
  const config = createBaseConfig();
  config.initial = { tileCount: 2 };
  config.library = { ...config.library, limits: { C: 2, H: 4, O: 2 }, maxAtoms: 8, familyMaxX: 1 };
  config.statusPolicy = { ...config.statusPolicy, otherStatus: 'unstable3' };
  config.spawn = {
    ...config.spawn,
    timing: 'manual',
    poolMode: 'custom',
    bagSequence: ['C', 'H2O'],
  };
  config.world = { mode: 'finite', stocks: { C: 8, H: 8, O: 8 }, targetX: 1 };
  config.substances = exportSubstanceStates(buildAssets(config).library);
  return config;
}

/**
 * Build a finite level whose supply is already gone.
 *
 * Nothing can be placed in it, which is the state the debug panel used to answer with silence: even
 * the opening tiles cannot be paid for, so the board starts empty.
 *
 * @returns {object} Configuration object.
 */
function emptySupplyLevel() {
  const config = createBaseConfig();
  config.library = { ...config.library, limits: { C: 2, H: 4, O: 2 }, maxAtoms: 8, familyMaxX: 1 };
  config.statusPolicy = { ...config.statusPolicy, otherStatus: 'unstable3' };
  config.spawn = { ...config.spawn, timing: 'manual', poolMode: 'custom', bagSequence: ['C', 'H2O'] };
  config.world = { mode: 'finite', stocks: { C: 0, H: 0, O: 0 }, targetX: 1 };
  config.substances = exportSubstanceStates(buildAssets(config).library);
  return config;
}

before(async () => {
  await bootApp();
  // The application starts on the menu; the round the cases drive is entered once here.
  enterEndless();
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
 * Read the configuration ID of the last committed configuration.
 *
 * The ID is shown on the settings index rather than during play, so the flow test reads it from
 * the local archive that every commit writes; that value is available from either surface.
 *
 * @returns {string} Configuration ID.
 */
function configIdText() {
  const raw = environment.window.localStorage.getItem(STORAGE_KEYS.CONFIG_KEY);
  if (!raw) return '';
  return JSON.parse(raw).id ?? '';
}

/**
 * Read the notification stack.
 *
 * @returns {object[]} Toast elements currently on screen.
 */
function toasts() {
  return environment.byId.get('toast-stack').children;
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
 * Read the application bar.
 *
 * The bar is shared by every surface but the round, so the controls that describe where the player is
 * and how to leave are found there rather than inside a page.
 *
 * @returns {object} Bar element.
 */
function bar() {
  return environment.byId.get('app-bar');
}

/**
 * Read a button of the application bar by its label.
 *
 * @param {string} label Button label.
 * @returns {object} Button element.
 */
function barButton(label) {
  return buttonByLabel(bar(), label);
}

/**
 * Return to the menu from wherever the application is.
 *
 * @returns {object} Home view element.
 */
function openMenu() {
  const hud = environment.byId.get('hud');
  const button = hud.querySelectorAll('button')
    .find((node) => node.textContent.trim() === '主页');
  if (button) button.click();
  return assertSurface('home');
}

/**
 * Open the level page from the menu.
 *
 * @returns {object} Level view element.
 */
function openLevels() {
  buttonByLabel(assertSurface('home'), '选择关卡').click();
  return assertSurface('levels');
}

/**
 * Open the level page and return the card of one level.
 *
 * Cards are picked by the key of the level they start, not by their text: a level's name describes
 * what it asks for and may well be changed, while the key is what the record of that level hangs on.
 *
 * @param {string} key Preset key of the level.
 * @returns {object} Level card element.
 */
function levelCard(key) {
  const card = openLevels().querySelectorAll('.level-card')
    .find((node) => node.getAttribute('data-level') === key);
  assert.ok(card, `关卡页应当有 ${key} 这一关`);
  return card;
}

/**
 * Count the finite levels the game ships.
 *
 * @returns {number} Level count.
 */
function finiteLevelCount() {
  return listPresets().filter((preset) => presetConfig(preset.key).world?.mode === 'finite').length;
}

/**
 * Assert that exactly one of the four surfaces is visible.
 *
 * @param {'home'|'levels'|'play'|'leaderboard'|'settings'} expected Visible surface.
 * @returns {object} The visible surface element.
 */
function assertSurface(expected) {
  const views = {
    home: environment.byId.get('view-home'),
    levels: environment.byId.get('view-levels'),
    play: environment.byId.get('view-play'),
    leaderboard: environment.byId.get('view-leaderboard'),
    settings: environment.byId.get('settings-root'),
  };
  for (const [name, node] of Object.entries(views)) {
    assert.equal(node.hidden, name !== expected, `${name} 视图的可见性不符合预期`);
  }
  return views[expected];
}

/**
 * Enter the endless round from the menu.
 *
 * The menu is the entry point of the application, so every case that drives a round starts here.
 *
 * @returns {object} Play view element.
 */
function enterEndless() {
  const home = assertSurface('home');
  const button = home.querySelectorAll('button')
    .find((node) => node.textContent.includes('无尽'));
  assert.ok(button, '主页应当提供无尽玩法入口');
  button.click();
  dismissHintIfOpen();
  return assertSurface('play');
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
  // The way back lives in the application bar, which every settings depth shares, rather than inside
  // the settings view where each depth used to draw its own control.
  const back = bar().querySelectorAll('button')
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
  barButton('进入对局').click();
  return assertSurface('play');
}

test('类名里的多个类名会被拆成独立 token', () => {
  // A real browser's classList.add rejects a token containing a space; this also verifies the
  // splitting logic together with how strict the shim is.
  const node = el('span', { class: 'formula small', text: 'CH2O' });
  assert.equal(node.className, 'formula small');
  const composed = el('div.tile.flash', { class: ['target', 'glow'] });
  assert.equal(composed.className, 'tile flash target glow');
});

test('启动后停在主页，主页给出继续对局与两种玩法', () => {
  const home = openMenu();
  const text = home.collectText();
  assert.match(text, /无尽玩法/, '主页应当有无尽玩法');
  assert.match(text, /有限玩法/, '主页应当有有限玩法');
  const modes = home.querySelectorAll('.mode-card');
  assert.equal(modes.length, 2, `主页应当列出两种玩法，实际 ${modes.length}`);
  // The finite levels come first: a level is a round with a beginning and an end, so it is the mode
  // that answers what to do now, while the endless round only continues what is already loaded.
  assert.match(modes[0].collectText(), /有限玩法/, '有限玩法应当排在无尽玩法前面');
  assert.match(modes[1].collectText(), /无尽玩法/, '无尽玩法排在有限玩法后面');
  // The action the menu exists for is resuming the round; leaving for the settings lives in the bar.
  buttonByLabel(home, '继续对局');
  barButton('设置');
  // Choosing a level is a page of its own, so the menu no longer carries the level list at all.
  assert.equal(home.querySelectorAll('.level-card').length, 0, '关卡列表不属于主页');
  assert.match(text, /配置 ID/, '主页底部应当给出当前配置 ID');
  assert.match(text, /小课堂/, '主页底部应当能直接进入小课堂');
});

test('关卡页列出全部有限关卡及其原料与目标', () => {
  const levels = openLevels();
  const text = levels.collectText();
  assert.match(text, /目标：做出 C6H12O6；/, '关卡页应当列出各关的目标糖');
  assert.match(text, /原料：C \d+ · H \d+ · O \d+，共 \d+ 个原子/, '关卡页应当列出各关的原料');
  assert.match(text, /做出目标要用 \d+ 个/, '关卡卡片应当给出目标要用掉多少原子');
  assert.match(text, /凑不成分子的/, '关卡卡片应当说明凑不成分子的方块会怎样');
  assert.match(text, /已通关/, '关卡页应当给出通关进度');
  const cards = levels.querySelectorAll('.level-card');
  assert.equal(cards.length, finiteLevelCount(), `有限关卡数应当与预置一致，实际 ${cards.length}`);
  // Every level is its own configuration, so no two cards start the same round.
  const started = cards.map((node) => node.getAttribute('data-level'));
  assert.equal(new Set(started).size, started.length, '关卡不得重复');
  barButton('主页');
  barButton('设置');
  // Back to the menu and into the round, which is the starting point the cases below expect.
  barButton('主页').click();
  enterEndless();
});

test('启动后进入游戏页并渲染棋盘、信息区与对局工具栏', () => {
  const play = assertSurface('play');
  const board = environment.byId.get('board');
  const cells = board.querySelectorAll('.cell');
  assert.ok(cells.length >= 16, `棋盘应当渲染 16 个以上的格子，实际 ${cells.length}`);
  assert.ok(board.querySelectorAll('.tile').length >= 1, '开局棋盘上应当有方块');

  const titles = environment.byId.get('hud').querySelectorAll('.hud-title');
  assert.equal(titles.length, 1);
  assert.match(titles[0].collectText(), /CHO-2048/);
  assert.equal(stepCount(), 0);

  const toolbar = environment.byId.get('toolbar');
  for (const label of ['撤销', '选关', '新的一局']) {
    buttonByLabel(toolbar, label);
  }
  // The boot note (#boot-note) is removed before the first frame, otherwise a loading line would
  // stay in the interface forever.
  assert.equal(environment.byId.get('boot-note').isConnected, false, '启动成功后必须移除载入提示');
  assert.equal(environment.errors.length, 0);
});

test('对局信息区只展示玩家能动用的统计，且不展示配置 ID、目标与状态', () => {
  const hud = environment.byId.get('hud');
  assert.equal(hud.querySelectorAll('.hash').length, 0, '对局中不得显示配置 ID');
  assert.equal(hud.querySelectorAll('.hash-row').length, 0, '对局中不得出现配置 ID 行');
  const labels = hud.querySelectorAll('.stat .label').map((node) => node.collectText().trim());
  assert.deepEqual(labels, ['步数', '最高产物'], '信息区只保留步数与最高产物');
  const text = hud.collectText();
  for (const forbidden of ['配置 ID', '目标', '状态', '认输', '最高 x', '棋盘占用']) {
    assert.equal(text.includes(forbidden), false, `对局信息区不得出现「${forbidden}」`);
  }
});

test('对局工具栏里不出现任何配置入口', () => {
  const toolbar = environment.byId.get('toolbar');
  const labels = toolbar.querySelectorAll('button').map((node) => node.textContent.trim());
  for (const forbidden of ['默认配置', '导入导出', '物质库', '反应表', 'UGC', '调试面板']) {
    assert.equal(labels.includes(forbidden), false, `对局工具栏不得出现配置入口「${forbidden}」`);
  }
  assert.deepEqual(labels, ['撤销', '选关', '新的一局']);
});

test('对局底栏的「选关」直接进入关卡目录，不必先回主页', () => {
  assertSurface('play');
  buttonByLabel(environment.byId.get('toolbar'), '选关').click();
  const levels = assertSurface('levels');
  assert.ok(levels.querySelectorAll('.level-card').length > 0, '选关应当直接列出全部关卡');
  // Back means the board that offered it, so the detour through the menu is gone; and looking costs
  // nothing, because the round that was running is still the one that comes back.
  const stepBefore = stepCount();
  barButton('对局').click();
  assertSurface('play');
  assert.equal(stepCount(), stepBefore, '看一眼关卡目录不得改动这一局');
});

test('从主页进入关卡目录时，返回指向主页', () => {
  openMenu();
  const levels = openLevels();
  assert.ok(levels, '主页应当能进入关卡目录');
  barButton('主页').click();
  assertSurface('home');
  // Left on the board, which is where every later case in this file expects to find the application.
  buttonByLabel(assertSurface('home'), '继续对局').click();
  assertSurface('play');
});

test('对局进行中应用栏保持为空，导航控件不会出现在棋盘上方', () => {
  assertSurface('play');
  assert.equal(bar().children.length, 0, '对局中应用栏不得绘制任何内容');
  assert.equal(bar().hidden, true, '对局中应用栏必须隐藏');
  // Every surface but the round shares the same bar: leaving the game shows the way back to it, and a
  // section adds the way back to the index.
  buttonByLabel(environment.byId.get('hud'), '设置').click();
  assertSurface('settings');
  barButton('进入对局');
  openSection('小课堂');
  barButton('返回设置');
  backToGame();
});

test('对局信息区可以从主页与设置之外的地方退回主页', () => {
  const hud = environment.byId.get('hud');
  buttonByLabel(hud, '主页').click();
  assertSurface('home');
  enterEndless();
});

test('对局工具栏没有认输按钮', () => {
  const labels = environment.byId.get('toolbar').querySelectorAll('button')
    .map((node) => node.textContent.trim());
  assert.equal(labels.includes('认输'), false, '对局没有胜负，因此不存在认输操作');
});

test('方块次行显示不稳定剩余步数，不再显示原子数量', () => {
  assertSurface('play');
  const tiles = liveTiles();
  assert.ok(tiles.length >= 1, '棋盘上应当有方块');
  for (const tile of tiles) {
    const metas = tile.querySelectorAll('.meta');
    assert.equal(metas.length, 1, '每个方块应当恰好有一个次行');
    const text = metas[0].textContent.trim();
    assert.match(
      text,
      /^(?:|剩 \d+ 步)$/,
      `方块次行只能是「剩 N 步」或留空，实际「${text}」`,
    );
    assert.equal(/原子/.test(text), false, '方块次行不得显示原子数量');
    assert.equal(/^x=/.test(text), false, '方块次行不得显示 x 值');
  }
});

test('把单个原子改成不稳定后，方块立刻显示剩余步数并按时衰减', () => {
  // A single atom is a real structure and therefore stable by default; switching it to unstable
  // for 3 steps must put the tiles already on the board into a countdown immediately.
  const substanceRow = (section, formula) => {
    const row = section.querySelectorAll('table.grid tbody tr')
      .find((item) => String(item.children[0]?.collectText() ?? '').trim() === formula);
    assert.ok(row, `物质库应当有 ${formula} 这一行`);
    return row;
  };
  const setStatus = (formula, status) => {
    openSettings();
    const row = substanceRow(openSection('物质库'), formula);
    const select = row.querySelectorAll('select')[0];
    assert.ok(select, `${formula} 行应当有状态下拉框`);
    select.value = String(status);
    select.dispatch({ type: 'change' });
  };
  // The substance table holds three permission switches per row in a fixed order: spawn, react,
  // product. Reacting is the second one.
  const setReactable = (formula, value) => {
    openSettings();
    const row = substanceRow(openSection('物质库'), formula);
    const box = row.querySelectorAll('input')[1];
    assert.ok(box, `${formula} 行应当有「可反应」开关`);
    box.checked = value;
    box.dispatch({ type: 'change', target: box });
  };

  try {
    for (const formula of ['C', 'H', 'O']) setStatus(formula, STATUS.UNSTABLE_3);
    // Combining would replace the opening tiles with their products, and a product is a different
    // substance with a status of its own, so it cannot be expected to carry the countdown of the
    // tiles it came from. Forbidding the three single atoms from reacting leaves the board able to
    // slide but not to combine, which is what makes "a tile that was already there lost one step"
    // hold every time instead of most of the time.
    for (const formula of ['C', 'H', 'O']) setReactable(formula, false);
    openSettingsIndex();
    backToGame();

    // A tile is read together with the formula it holds. An edit of the substance library remaps the
    // board instead of restarting the round, so the board may still carry what earlier moves built —
    // and a product is a substance of its own, whose countdown this case says nothing about.
    const readTiles = () => liveTiles().map((tile) => ({
      id: tile.getAttribute('data-tile-id') ?? '',
      formula: tile.querySelectorAll('.formula')[0]?.collectText().trim() ?? '',
      text: tile.querySelectorAll('.meta')[0]?.collectText().trim() ?? '',
    }));
    const initial = readTiles();
    assert.ok(initial.length >= 1, '棋盘上应当有方块');
    const atoms = initial.filter((tile) => ['C', 'H', 'O'].includes(tile.formula));
    assert.ok(atoms.length >= 1, '棋盘上应当有单原子方块');
    for (const tile of atoms) {
      assert.equal(tile.text, '剩 3 步', `改成不稳定之后单原子必须显示完整剩余步数，实际「${tile.text}」`);
    }

    // Opening tiles land in random positions, so a given direction may not move anything; every
    // direction is tried until the move counter really advances.
    let advanced = false;
    for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) {
      const before = stepCount();
      environment.window.dispatch('keydown', { key });
      if (stepCount() > before) {
        advanced = true;
        break;
      }
    }
    assert.ok(advanced, '至少有一个方向应当推进步数');
    const afterMove = readTiles();
    const current = new Map(afterMove.map((tile) => [tile.id, tile.text]));
    for (const tile of atoms) {
      assert.equal(
        current.get(tile.id),
        '剩 2 步',
        `走过一步的单原子必须减少一步：移动前「${tile.text}」，移动后「${current.get(tile.id)}」`,
      );
    }
    for (const tile of afterMove) {
      assert.match(tile.text, /^(?:|剩 [123] 步)$/, `方块次行只能是「剩 N 步」或留空，实际「${tile.text}」`);
      assert.equal(/原子/.test(tile.text), false, '不得回退到显示原子数量');
    }
  } finally {
    // Put the statuses and the reaction permissions back so later cases are unaffected.
    for (const formula of ['C', 'H', 'O']) setStatus(formula, STATUS.STABLE);
    for (const formula of ['C', 'H', 'O']) setReactable(formula, true);
    openSettingsIndex();
    backToGame();
  }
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

/**
 * List the tiles that are really on the board right now.
 *
 * A merged away tile is not removed from the DOM immediately: it gets a `leave` class and is
 * detached 180 ms later, which never happens under the DOM shim because it does not advance
 * timers. Reading every `.tile` would therefore count tiles that are already gone, so the leaving
 * ones are filtered out the same way the browser check does it.
 *
 * @returns {object[]} Live tile elements.
 */
function liveTiles() {
  return environment.byId.get('board').querySelectorAll('.tile')
    .filter((tile) => !String(tile.className).includes('leave'));
}

/**
 * Read the grid geometry the board is currently laid out with.
 *
 * The DOM shim anchors every element at the origin and reports a fixed box, so a cell centre can
 * be computed from the cell size and gap the board wrote to its own style.
 *
 * @returns {{ cell: number, gap: number, stride: number, cols: number, rows: number }} Geometry.
 */
function boardGeometry() {
  const board = environment.byId.get('board');
  const cell = Number.parseFloat(board.style.getPropertyValue('--cell')) || 0;
  const gap = Number.parseFloat(board.style.getPropertyValue('--gap')) || 0;
  const cols = Number.parseInt(/repeat\((\d+)/.exec(board.style.gridTemplateColumns ?? '')?.[1] ?? '0', 10);
  const cells = board.querySelectorAll('.cell').length;
  const rows = cols > 0 ? Math.round(cells / cols) : 0;
  return { board, cell, gap, stride: cell + gap, cols, rows };
}

/**
 * Centre of a cell in viewport coordinates.
 *
 * @param {number} row Row index.
 * @param {number} col Column index.
 * @param {object} geometry Geometry from boardGeometry.
 * @returns {{ x: number, y: number }} Point.
 */
function cellCentre(row, col, geometry) {
  const rect = geometry.board.getBoundingClientRect();
  return {
    x: rect.left + col * geometry.stride + geometry.cell / 2,
    y: rect.top + row * geometry.stride + geometry.cell / 2,
  };
}

/**
 * Read which cells currently hold a tile, from the transforms the board wrote.
 *
 * A tile element that has left the board keeps its markup until its exit animation finishes; the
 * shim never advances timers, so those nodes are still in the tree and must be skipped, otherwise
 * a cell that is already empty looks occupied.
 *
 * @param {object} geometry Geometry from boardGeometry.
 * @returns {Array<{ row: number, col: number }>} Occupied cells.
 */
function occupiedCells(geometry) {
  return geometry.board.querySelectorAll('.tile')
    .filter((node) => !node.classList.contains('leave'))
    .map((node) => {
      const match = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(node.style.transform ?? '');
      if (!match) return null;
      return {
        col: Math.round(Number(match[1]) / geometry.stride),
        row: Math.round(Number(match[2]) / geometry.stride),
      };
    })
    .filter(Boolean);
}

/**
 * Dispatch two quick taps at one point.
 *
 * @param {{x: number, y: number}} point Viewport point.
 * @param {number} [pointerId] First pointer id.
 * @returns {void}
 */
function doubleTapAt(point, pointerId = 41) {
  const shell = environment.byId.get('board-shell');
  for (const id of [pointerId, pointerId + 1]) {
    shell.dispatch({ type: 'pointerdown', pointerId: id, clientX: point.x, clientY: point.y });
    shell.dispatch({ type: 'pointerup', pointerId: id, clientX: point.x, clientY: point.y });
  }
}

/**
 * Read the currently open dialog, if any.
 *
 * @returns {object|null} Dialog element.
 */
function openDialogElement() {
  return environment.byId.get('dialog-root').querySelectorAll('.dialog')[0] ?? null;
}

/**
 * Answer the interaction hint if a round just opened it.
 *
 * The first round of a visit offers to explain the double click. That notice is something a player
 * answers rather than something they can ignore, so a test that wants to drive the board has to
 * answer it the same way. Only the hint and the lesson overlay carry a confirm button, so a dialog
 * with a different one is left alone.
 *
 * @returns {boolean} True when a hint was closed.
 */
function dismissHintIfOpen() {
  const dialog = openDialogElement();
  if (!dialog) return false;
  const button = dialog.querySelectorAll('button')
    .find((node) => node.textContent.trim() === '知道了');
  if (!button) return false;
  button.click();
  return true;
}

/**
 * Read the confirmation button of a new round, if the board is asking.
 *
 * The button is looked up by its own label rather than by opening the dialog element, so a notice
 * that happens to be open at the same time cannot be mistaken for the question.
 *
 * @returns {object|null} Confirm button.
 */
function newRoundConfirmButton() {
  return environment.byId.get('dialog-root').querySelectorAll('button')
    .find((node) => node.textContent.trim() === '开始新的一局') ?? null;
}

/**
 * Start a new round from the toolbar, answering the confirmation the board asks for.
 *
 * A round that has been played is replaced only after the player confirms, because the board it
 * discards cannot be recovered. A round with no move behind it is not asked about, so the helper
 * covers both: it answers the question when it is asked and starts the round either way.
 *
 * Answering the question resolves a promise, and the round is started when that promise is
 * continued, so the helper waits one turn before returning. A caller that looked at the board
 * straight away would be reading the round that was just thrown away.
 *
 * @returns {Promise<void>} Resolves once the new round is on the board.
 */
async function startNewRound() {
  buttonByLabel(environment.byId.get('toolbar'), '新的一局').click();
  newRoundConfirmButton()?.click();
  await new Promise((done) => setTimeout(done, 0));
}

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

test('双击棋盘上的方块打开小课堂讲解', () => {
  // Leave the game and come back first, clearing any leftover tap and overlay, which is what makes
  // this case independent of execution order.
  openSettings();
  backToGame();
  const geometry = boardGeometry();
  assert.ok(geometry.cell > 0, '棋盘必须已经完成布局');
  assert.ok(geometry.rows >= 3 && geometry.cols >= 3, '棋盘行列数应当可读');

  const occupied = occupiedCells(geometry);
  assert.ok(occupied.length >= 1, '棋盘上应当有方块');
  doubleTapAt(cellCentre(occupied[0].row, occupied[0].col, geometry));

  const dialog = openDialogElement();
  assert.ok(dialog, '双击方块应当打开讲解弹层');
  assert.equal(dialog.querySelectorAll('.lesson').length, 1, '弹层里应当恰好有一篇讲解');
  const text = dialog.collectText();
  assert.ok(text.length > 40, `讲解应当有实质内容，实际 ${text.length} 字`);
  // Counting the atoms of the substance used to be part of the subtitle. Lesson prose may well
  // mention atoms in prose, so the pattern looks for a number followed by that unit.
  assert.equal(/\d+\s*个原子/.test(text), false, '讲解不应统计该物质的原子数');
  // The dialog is chemistry and nothing else: the fields are the lesson's own, and no rule of this
  // round is mixed in. Both entry points - this dialog and the settings section - show the same text.
  assert.match(text, /结构要点/, '讲解应当给出结构要点');
  assert.match(text, /真实路径/, '讲解应当给出真实路径');
  assert.match(text, /化学事实/, '讲解应当给出化学事实');
  assert.equal(/怎么合成|还能变成|游戏规则|倒计时/.test(text), false, '讲解不应包含局内规则');

  buttonByLabel(dialog, '知道了').click();
  assert.equal(environment.byId.get('dialog-root').children.length, 0, '关闭后弹层必须清空');
  assertSurface('play');
  // Having opened a lesson, the hint about opening one has served its purpose
  assert.equal(
    JSON.parse(environment.window.localStorage.getItem(STORAGE_KEYS.PREFS_KEY) ?? '{}').tileLesson,
    'dismissed',
    '打开过讲解之后不应当再提示双击',
  );
});

test('双击空格子不会打开讲解', () => {
  openSettings();
  backToGame();
  const geometry = boardGeometry();
  const taken = new Set(occupiedCells(geometry).map((cell) => `${cell.row},${cell.col}`));
  let probed = 0;
  for (let index = 0; index < geometry.rows * geometry.cols; index += 1) {
    const row = Math.floor(index / geometry.cols);
    const col = index % geometry.cols;
    if (taken.has(`${row},${col}`)) continue;
    probed += 1;
    doubleTapAt(cellCentre(row, col, geometry), 51 + probed * 2);
    assert.equal(openDialogElement(), null, `空格子（第 ${row} 行第 ${col} 列）不应打开讲解`);
    if (probed >= 3) break;
  }
  assert.ok(probed >= 3, '棋盘上应当有空格子可供检查');
});

test('滑动不会打开讲解，滑动之后的轻触也不会与之配对', () => {
  openSettings();
  backToGame();
  const geometry = boardGeometry();
  const occupied = occupiedCells(geometry);
  assert.ok(occupied.length >= 1, '棋盘上应当有方块');
  const origin = cellCentre(occupied[0].row, occupied[0].col, geometry);
  const shell = environment.byId.get('board-shell');
  const before = stepCount();

  // At least one of the four directions really moves the board; they are tried until the move
  // counter advances.
  let advanced = false;
  for (const [dx, dy, id] of [[1, 0, 71], [0, 1, 73], [-1, 0, 75], [0, -1, 77]]) {
    shell.dispatch({ type: 'pointerdown', pointerId: id, clientX: origin.x, clientY: origin.y });
    shell.dispatch({
      type: 'pointermove',
      pointerId: id,
      clientX: origin.x + dx * geometry.stride * 2,
      clientY: origin.y + dy * geometry.stride * 2,
    });
    shell.dispatch({
      type: 'pointerup',
      pointerId: id,
      clientX: origin.x + dx * geometry.stride * 2,
      clientY: origin.y + dy * geometry.stride * 2,
    });
    assert.equal(openDialogElement(), null, '滑动不应打开讲解');
    if (stepCount() > before) {
      advanced = true;
      break;
    }
  }
  assert.ok(advanced, `四个方向都应当至少有一个能推动棋盘，步数停在 ${before}`);

  // Tap the same point once more straight away: if the slide had not cleared the pending tap, a
  // lesson overlay would wrongly open here.
  shell.dispatch({ type: 'pointerdown', pointerId: 79, clientX: origin.x, clientY: origin.y });
  shell.dispatch({ type: 'pointerup', pointerId: 79, clientX: origin.x, clientY: origin.y });
  assert.equal(openDialogElement(), null, '滑动之后的单次轻触不应触发讲解');
});

test('设置入口进入独立的设置页，游戏视图同时隐藏', () => {
  const settings = openSettings();
  assert.equal(settings.querySelectorAll('.board').length, 0, '设置页不得包含棋盘');
  assert.equal(settings.querySelectorAll('.tile').length, 0, '设置页不得包含方块');
  const cards = settings.querySelectorAll('.settings-card').map((node) => node.collectText());
  assert.equal(cards.length, 6, `设置分区应当有 6 项，实际 ${cards.length}`);
  for (const name of ['小课堂', '默认配置与预设', '导入与导出', '物质库', 'UGC 内容', '调试面板']) {
    assert.ok(cards.some((text) => text.includes(name)), `设置索引缺少「${name}」`);
  }
});

test('设置页的每一层都能直接回到主页', () => {
  // The index is the depth a player lands on, so it is where the menu has to be one tap away.
  openSettingsIndex();
  barButton('主页').click();
  assertSurface('home');
  // A section is deeper, and the way back there belongs to the index; the menu is still offered
  // beside it, so leaving settings for the menu never means walking up through the index first.
  barButton('设置').click();
  assertSurface('settings');
  const section = openSection('物质库');
  assert.ok(section.querySelectorAll('.section-body').length > 0, '应当停在分区里');
  barButton('主页').click();
  assertSurface('home');
  // Left on the settings index, which is where the cases below pick the surface up.
  barButton('设置').click();
  assertSurface('settings');
});

test('设置索引按玩家的问题分组，侧边导航指向同一批分区', () => {
  const settings = openSettingsIndex();
  const text = settings.collectText();
  for (const name of ['玩与学', '我的游戏', '数据与维护']) {
    assert.ok(text.includes(name), `设置索引应当有「${name}」分组`);
  }
  assert.equal(settings.querySelectorAll('.settings-group').length, 3, '设置索引应当恰好有三个分组');
  // The rail and the index describe the same destinations, which is why the rail is the index itself
  // and not a second menu: six sections plus the index entry.
  const rail = settings.querySelectorAll('.settings-rail .rail-item');
  assert.equal(rail.length, 7, `侧边导航应当有 7 项，实际 ${rail.length}`);
  const substances = rail.find((node) => node.textContent.trim() === '物质库');
  assert.ok(substances, '侧边导航应当有「物质库」');
  substances.click();
  const section = assertSurface('settings');
  assert.ok(section.querySelectorAll('.section-body').length > 0, '侧边导航应当能打开分区');
  // The section names itself once, in the bar, rather than repeating the heading inside the page.
  assert.match(bar().querySelectorAll('.bar-title')[0]?.collectText() ?? '', /物质库/, '分区名应当出现在应用栏');
});

test('小课堂分区列出当前配置的稳定结构与讲解', () => {
  const section = openSection('小课堂');
  const text = section.collectText();
  assert.match(text, /稳定结构/, '小课堂应当说明稳定结构的数量');
  assert.match(text, /元素单质/, '小课堂应当列出元素单质');
  assert.match(text, /糖类家族/, '小课堂应当列出糖类家族');
  assert.match(text, /已知稳定结构/, '小课堂应当列出已知稳定结构');
  // Compositions chemistry does not recognise are grouped separately and explained rather than
  // hidden: "why is there no such molecule" is chemistry too.
  assert.match(text, /不成立的组成/, '小课堂应当单独列出不成立的组成');
  const cards = section.querySelectorAll('.lesson');
  assert.ok(cards.length >= 8, `小课堂应当给出若干篇讲解，实际 ${cards.length}`);
  assert.ok(text.includes('水'), '小课堂应当讲解水');
  assert.ok(text.includes('HO3'), '不成立的组成里应当有 HO₃ 的讲解');
  // The lesson body is chemistry: real routes, and none of the vocabulary of this round. The panel's
  // own hints may explain how the two notations correspond, but a card must not.
  assert.ok(/真实路径/.test(text), '讲解应当给出真实路径');
  for (const card of cards) {
    assert.equal(/棋盘|方块|倒计时/.test(card.collectText()), false, '讲解卡片不应出现游戏用语');
  }
  // Combinations without an authored lesson are not listed; only the notable ones are.
  assert.equal(text.includes('CH6O2'), false, '没有专门讲解的组合不应出现在小课堂列表里');
});

test('设置索引展示配置 ID 并可复制', () => {
  const settings = openSettingsIndex();
  const hashes = settings.querySelectorAll('.hash');
  assert.equal(hashes.length, 1, '设置索引应当展示当前配置 ID');
  const shown = settings.collectText();
  assert.match(shown, /配置 ID/, '设置索引应当标注配置 ID');
  assert.match(shown, /字符/, '设置索引应当给出配置 ID 的长度');
  buttonByLabel(settings, '复制');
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
  const before = configIdText();
  const section = openSection('物质库');
  const rows = section.querySelectorAll('table.grid tbody tr');
  assert.ok(rows.length > 4, `物质库应当有若干物质，实际 ${rows.length}`);
  const selects = rows[0].querySelectorAll('select');
  assert.ok(selects.length >= 1, '第一行应当有状态下拉框');
  selects[0].value = '0';
  selects[0].dispatch({ type: 'change' });
  assert.notEqual(configIdText(), before, '物质状态改变必须改变配置 ID');
  assertSurface('settings');
});

test('物质库表格不再统计原子数与 x，设置索引里也不再出现反应表', () => {
  const section = openSection('物质库');
  const labels = section.querySelectorAll('table.grid thead th').map((node) => node.collectText().trim());
  assert.deepEqual(
    labels,
    ['元素计数式', '结构名称', '状态', '可生成', '可反应', '可作产物'],
    '物质库只保留可操作的列',
  );
  const text = section.collectText();
  assert.equal(text.includes('原子数'), false, '物质库不得统计原子数');
  assert.equal(/x\s*=/.test(text), false, '物质库不得展示 x');
  assert.equal(openSettingsIndex().collectText().includes('反应表'), false, '设置里不应再出现反应表');
});

test('UGC 分区可以新增物质并写入哈希', () => {
  const before = configIdText();
  const section = openSection('UGC 内容');
  const formulaInput = section.querySelectorAll('input')
    .find((node) => String(node.attributes.get('placeholder')).includes('元素计数式'));
  assert.ok(formulaInput, 'UGC 分区应当提供物质输入框');
  // C5H12O is neither a target family substance nor a known structure, so only a UGC declaration
  // can bring it into the library.
  formulaInput.value = 'C5H12O';
  formulaInput.dispatch({ type: 'change' });
  buttonByLabel(section, '添加物质').click();
  assert.notEqual(configIdText(), before, '新增 UGC 物质必须改变配置 ID');
  assert.match(section.collectText(), /C5H12O/);
});

test('UGC 分区只提供注册表里真有实现的开关', () => {
  // The defect this guards: the panel used to offer switches for allowances that no part of the game
  // read, so a player could turn something on and see no difference anywhere. Every switch a section
  // draws has to be one the configuration acts on.
  const section = openSection('UGC 内容');
  const labels = section.querySelectorAll('.checks label').map((node) => node.collectText().trim());
  assert.deepEqual(labels, ['启用 UGC 内容', '允许 UGC 特殊生成规则']);
});

test('导入导出分区给出可回填校验的配置 ID', () => {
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
  const before = configIdText();
  const section = openSection('默认配置与预设');
  const cards = section.querySelectorAll('.preset-card');
  assert.equal(cards.length, listPresets().length, `内置预设应当全部列出，实际 ${cards.length} 个`);
  // Cards are picked by their name, not by their text: a summary of another preset may well mention the
  // word a text search is looking for, which is how this case used to load the wrong preset.
  const nameOf = (node) => node.querySelectorAll('.name')[0]?.collectText().trim() ?? '';
  // Every value of this block is ready to be read, the generation mode included: the configuration
  // stores a key, and a block that printed the key showed a word of the implementation instead.
  const shown = section.collectText();
  assert.match(shown, /生成方式/, '默认配置分区应当给出生成方式');
  assert.match(shown, /严格袋抽/, '生成方式应当写成界面上的说法，而不是配置里的键名');
  assert.equal(/\bbag\b/.test(shown), false, '这一块不得出现配置键名');
  const card = cards.find((node) => nameOf(node) === '单原子');
  assert.ok(card, `默认配置分区里应当有「单原子」这一项，实际 ${cards.map(nameOf).join('、')}`);
  card.click();
  assert.notEqual(configIdText(), before, '切换预设必须改变配置 ID');
  const title = environment.byId.get('hud').querySelectorAll('.hud-title')[0].collectText();
  assert.match(title, /单原子/, '顶部标题应当显示当前预设名称');
  // Loading a preset must stay on the settings page instead of throwing the player back to the board.
  assertSurface('settings');
});

test('调试面板分区展示完整哈希、配置项与位宽统计', () => {
  const section = openSection('调试面板');
  const text = section.collectText();
  assert.match(text, /配置 ID/);
  assert.match(text, /三进制位数/);
  assert.match(text, /全部配置项/);
  // The entries are browsed by registry group: each button carries its own row count, and together
  // they add up to the whole configuration
  const chips = section.querySelectorAll('.entry-groups button');
  assert.ok(chips.length > 0, '配置项应当按分组浏览');
  const total = chips.reduce(
    (sum, node) => sum + Number.parseInt(String(node.textContent).trim().split(/\s+/).at(-1), 10),
    0,
  );
  const declared = /全部配置项（共 (\d+) 项/.exec(text);
  assert.ok(declared, `面板应当说明配置项总数：${text.slice(0, 80)}`);
  assert.ok(Number(declared[1]) > 40, `配置项应当有数十条，实际 ${declared[1]} 项`);
  assert.equal(total, Number(declared[1]), '分组项数之和必须等于配置项总数，不能有项落在分组之外');
  const rows = section.querySelectorAll('table.grid tbody tr');
  assert.ok(rows.length > 0, '打开的分组应当列出配置项');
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

test('快速轻扫在越过阈值时立即结算滑动，一个手势只结算一次', async () => {
  assertSurface('play');
  await startNewRound();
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
    // A swipe already crosses the threshold during the move phase and the finger may lift much
    // later, so the slide must not wait for that.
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

test('对局过程中不出现任何信息提示', async () => {
  assertSurface('play');
  // Clear the feedback left by the settings interaction first, then slide repeatedly to confirm the
  // game itself shows no toast at all.
  for (const toast of [...toasts()]) toast.remove();
  const shell = environment.byId.get('board-shell');
  for (const key of ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown']) {
    environment.window.dispatch('keydown', { key });
  }
  shell.dispatch({ type: 'pointerdown', pointerId: 3, clientX: 200, clientY: 200 });
  shell.dispatch({ type: 'pointermove', pointerId: 3, clientX: 200, clientY: 130 });
  shell.dispatch({ type: 'pointerup', pointerId: 3, clientX: 200, clientY: 130 });
  assert.deepEqual(
    toasts().map((node) => node.collectText()),
    [],
    '滑动与合成都不得弹出通知气泡',
  );
  buttonByLabel(environment.byId.get('toolbar'), '撤销').click();
  assert.equal(toasts().length, 0, '撤销也不得弹出通知气泡');
  await startNewRound();
  assert.equal(toasts().length, 0, '开始新的一局也不得弹出通知气泡');
});

test('已经走过步数的一局，开始新的一局要先问一次', async () => {
  // A new round is the only reset a round has and it cannot be undone, so a mis-tap must not cost
  // the board. The question is asked only when there is something to lose: a round with no move
  // behind it is replaced straight away.
  await startNewRound();
  assert.equal(stepCount(), 0, '新的一局应当从零步开始');
  assert.equal(newRoundConfirmButton(), null, '没有步数时不必问，直接开始新的一局');

  for (const key of ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp']) {
    environment.window.dispatch('keydown', { key });
  }
  const played = stepCount();
  assert.ok(played > 0, '棋盘应当已经走过步数');

  buttonByLabel(environment.byId.get('toolbar'), '新的一局').click();
  const confirm = newRoundConfirmButton();
  assert.ok(confirm, '已经走过步数的一局必须先问一次');
  assert.match(
    openDialogElement().collectText(),
    new RegExp(`${played} 步`),
    '问题里要写清正在丢掉的是哪一局',
  );
  buttonByLabel(openDialogElement(), '继续这一局').click();
  assert.equal(stepCount(), played, '选择继续时这一局必须原样留着');
  assert.equal(newRoundConfirmButton(), null, '回答之后弹层必须关掉');

  buttonByLabel(environment.byId.get('toolbar'), '新的一局').click();
  buttonByLabel(openDialogElement(), '开始新的一局').click();
  // Confirming resolves the question, and the round is replaced when that promise is continued.
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(stepCount(), 0, '确认之后必须换成一局新的');
  assert.equal(newRoundConfirmButton(), null, '确认之后弹层必须关掉');
});

test('本地存档写入了当前配置', () => {
  const stored = environment.window.localStorage.getItem('cho2048.config.current');
  assert.ok(stored, '应当写入本地配置存档');
  const parsed = JSON.parse(stored);
  assert.ok(parsed.id.startsWith('CHO-'));
  // The board shape is not part of a configuration any more: every round plays on the same 4×4 grid.
  assert.ok(parsed.config.board.cellScale);
  assert.equal('rows' in parsed.config.board, false, '配置不得再保存棋盘行数');
  assert.equal('cols' in parsed.config.board, false, '配置不得再保存棋盘列数');
  // The configuration no longer carries goal or loss fields.
  assert.equal('goal' in parsed.config, false, '配置不得再保存目标字段');
  assert.equal('lose' in parsed.config, false, '配置不得再保存失败条件字段');
});

test('旧格式的本地配置被丢弃并说明原因', async () => {
  // The registry layout is the format, so a configuration stored by an older build describes a
  // different game and cannot be read back. It is dropped together with the round stored with it,
  // and the player is told: silently handing them another game is worse than the loss itself. The
  // preset loaded instead is the standard one, which is what the title of the bar shows.
  const stale = createBaseConfig();
  stale.version = CONFIG_FORMAT_VERSION - 1;
  await bootApp(stale);
  assert.match(
    toasts().map((node) => node.collectText()).join(' '),
    /本地配置已重置/,
    '旧格式的配置被丢弃时必须给出说明',
  );
  // The bar names the configuration being played, which is where the preset that was loaded instead
  // becomes visible. The board has to be entered first, because that is where the bar is drawn.
  buttonByLabel(assertSurface('home'), '继续对局').click();
  dismissHintIfOpen();
  assertSurface('play');
  assert.match(
    environment.byId.get('hud').querySelectorAll('.hud-title')[0].collectText(),
    /标准/,
    '被丢弃之后要载入标准预设，而不是继续用读到一半的配置',
  );
});

test('有限关卡：从主页进入后，信息区给出目标与剩余原料，走一步就消耗原料', async () => {
  await bootApp(presetConfig('finiteIntro'));
  levelCard('finiteIntro').click();
  dismissHintIfOpen();
  assertSurface('play');
  assert.ok(liveTiles().length >= 1, '有限关卡开局也应当有方块');

  const labels = environment.byId.get('hud').querySelectorAll('.stat .label')
    .map((node) => node.collectText().trim());
  assert.deepEqual(labels, ['步数', '目标', '剩余原料 C/H/O'], '有限关卡要显示目标与剩余原料');
  assert.match(statValue('目标'), /C6H12O6/, '入门关的目标是 C6H12O6');
  const before = statValue('剩余原料');

  for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) {
    environment.window.dispatch('keydown', { key });
    if (stepCount() > 0) break;
  }
  assert.ok(stepCount() > 0, '至少有一个方向应当推进步数');
  assert.notEqual(statValue('剩余原料'), before, '走一步必须消耗原料');
});

test('有限关卡：合成出目标就弹出通关结算', async () => {
  await bootApp(tinyFiniteLevel());
  buttonByLabel(assertSurface('home'), '继续对局').click();
  dismissHintIfOpen();
  assertSurface('play');
  assert.match(statValue('目标'), /CH2O/, '这一关的目标是 CH2O');

  // The two opening tiles end up packed into one line, which combines them into the goal.
  environment.window.dispatch('keydown', { key: 'ArrowLeft' });
  environment.window.dispatch('keydown', { key: 'ArrowUp' });

  const dialog = openDialogElement();
  assert.ok(dialog, '合成出目标后必须给出通关结算');
  const text = dialog.collectText();
  assert.match(text, /通关/, '结算应当说明通关');
  assert.match(text, /CH2O/, '结算应当说明合成了什么');
  assert.match(text, /步/, '结算应当给出步数');
  // This round was a hand written configuration rather than one of the catalogue's levels, so there
  // is no order to continue and no next level to offer.
  assert.equal(/下一关/.test(text), false, '不是关卡的对局不得承诺下一关');
  buttonByLabel(dialog, '继续玩').click();
  assert.equal(environment.byId.get('dialog-root').children.length, 0, '关闭后弹层必须清空');
});

test('有限关卡通关后给出这一关的榜单', async () => {
  // A cleared level is where a result is worth comparing, so the report carries the board of that
  // level. The first level is played to its end with a fixed pair of directions: sliding left and up
  // packs the board and combines it, which clears this level for every seed (measured over 100 seeds,
  // 7 to 16 moves).
  await bootApp(presetConfig('finite01'));
  const requests = [];
  installService(requests, {
    board: 'level',
    key: 'finite01',
    name: '乙醇醛 · 初阶',
    version: '0001',
    total: 2,
    page: 1,
    pageCount: 1,
    pageSize: 50,
    rows: [
      { rank: 1, name: '路人甲', wastePpm: 0, wastedAtoms: 0, totalAtoms: 72, steps: 9, achievedAt: Date.now() },
      { rank: 2, name: '本机玩家', wastePpm: 13888, wastedAtoms: 1, totalAtoms: 72, steps: 12, achievedAt: Date.now() },
    ],
    own: { rank: 2, name: '本机玩家', wastePpm: 13888, wastedAtoms: 1, totalAtoms: 72, steps: 12, achievedAt: Date.now() },
  });

  buttonByLabel(assertSurface('home'), '继续对局').click();
  dismissHintIfOpen();
  assertSurface('play');

  let dialog = null;
  for (let step = 0; step < 40 && !dialog; step += 1) {
    environment.window.dispatch('keydown', { key: step % 2 === 0 ? 'ArrowLeft' : 'ArrowUp' });
    dialog = openDialogElement();
  }
  assert.ok(dialog, '这一关应当能被滑通');
  await settle();

  const text = dialog.collectText();
  assert.match(text, /通关/, '结算应当说明通关');
  assert.match(text, /这一关的榜单/, '通关结算要给出这一关的榜单');
  assert.match(text, /路人甲/, '榜上的成绩要列出来');
  assert.match(text, /浪费越少越靠前/, '榜单要说明排名依据');
  assert.match(text, /我的名次/, '要给出自己的名次');
  assert.match(text, /第 2 名/, '本机成绩要显示名次');

  // The board is read after the upload, never before it: a read that ran first would answer with a
  // board this player is not on yet, which reads as "your result was not accepted".
  const readIndex = requests.findIndex((request) => request.url.includes('/leaderboard'));
  const uploadIndex = requests.findIndex((request) => request.url.endsWith('/api/progress'));
  assert.ok(uploadIndex >= 0, '通关后要上传成绩');
  assert.ok(readIndex > uploadIndex, '榜单必须在成绩上传之后再读');

  buttonByLabel(dialog, '继续玩').click();
  assert.equal(environment.byId.get('dialog-root').children.length, 0, '关闭后弹层必须清空');
  delete globalThis.fetch;
});

test('对局信息区提供本局规则按钮，内容按当前配置填写', async () => {
  await bootApp(presetConfig('finiteIntro'));
  levelCard('finiteIntro').click();
  dismissHintIfOpen();
  assertSurface('play');
  const config = presetConfig('finiteIntro');
  const target = `C${config.world.targetX}H${config.world.targetX * 2}O${config.world.targetX}`;

  const button = buttonByLabel(environment.byId.get('hud'), '本局规则');
  button.click();
  const dialog = openDialogElement();
  assert.ok(dialog, '「本局规则」应当打开说明弹层');
  const text = dialog.collectText();
  for (const group of ['目标与原料', '合成', '物质与稳定']) {
    assert.ok(text.includes(group), `规则弹层应当有「${group}」分组`);
  }
  assert.ok(text.includes(target), `规则弹层应当写出这一关的目标糖 ${target}`);
  for (const [symbol, amount] of Object.entries(config.world.stocks)) {
    assert.ok(text.includes(`${symbol} ${amount}`), `规则弹层应当写出这一关的原料 ${symbol} ${amount}`);
  // The header counts what is left of the supply, so the panel names the opening supply differently.
  assert.match(text, /原料总量/, '规则弹层必须把开局原料与信息区的剩余原料区分开');
  }
  assert.match(text, /不留撤销历史/, '有限关卡必须说明没有撤销');
  assert.equal(/无限|无尽/.test(text), false, '有限关卡的规则不得写成无尽玩法');
  // The panel describes the round rather than the game: it never offers to change anything.
  for (const label of ['保存', '应用', '修改']) {
    assert.equal(text.includes(label), false, `规则弹层不得出现「${label}」`);
  }
  buttonByLabel(dialog, '知道了').click();
  assert.equal(environment.byId.get('dialog-root').children.length, 0, '关闭后弹层必须清空');
  assertSurface('play');
});

test('无尽玩法的规则写出生成比例而不是原料', async () => {
  await bootApp(createBaseConfig());
  enterEndless();
  buttonByLabel(environment.byId.get('hud'), '本局规则').click();
  const text = openDialogElement().collectText();
  assert.match(text, /C 1 · H 2 · O 1/, '无尽玩法应当写出生成比例');
  assert.match(text, /撤销/, '无尽玩法应当说明可以撤销多少步');
  assert.equal(text.includes('原料'), false, '无尽玩法没有原料，不得写出原料行');
  buttonByLabel(openDialogElement(), '知道了').click();
});

test('再次进入同一关仍然按关卡记录成绩', async () => {
  // The configuration being already loaded used to leave the round unnamed, which silently cost the
  // player the record of the level and the way onwards. Entering the level has to name it again.
  await bootApp(presetConfig('finite01'));
  const home = assertSurface('home');
  assert.match(home.collectText(), /乙醇醛 · 初阶/, '重启后应当认出这是哪一个内置关卡');
  levelCard('finite01').click();
  dismissHintIfOpen();
  assertSurface('play');
  assert.match(statValue('目标'), /C2H4O2/);
});

test('主页显示已通关关卡的最佳步数', async () => {
  await bootApp(presetConfig('finiteStandard'));
  environment.window.localStorage.setItem(
    STORAGE_KEYS.RECORDS_KEY,
    // A record is a whole result of one board version: the step count alone cannot be ranked, and
    // the version is what says which board it belongs to.
    JSON.stringify({
      finiteStandard: {
        steps: 42,
        wasted: 3,
        total: 200,
        configId: presetId('finiteStandard'),
        clearedAt: '2026-09-21T00:00:00.000Z',
      },
    }),
  );
  // The level page is redrawn on every visit, so leaving and coming back shows the record.
  buttonByLabel(assertSurface('home'), '继续对局').click();
  dismissHintIfOpen();
  assertSurface('play');
  buttonByLabel(environment.byId.get('hud'), '主页').click();
  const levels = openLevels();
  const card = levels.querySelectorAll('.level-card')
    .find((node) => node.getAttribute('data-level') === 'finiteStandard');
  assert.ok(card, '关卡页应当有 finiteStandard 这一关');
  assert.match(card.collectText(), /最佳 42 步/, '已通关的关卡要显示最佳步数');
  // The count is read from the catalogue rather than written out here, so adding a level does not
  // break the case that checks the progress line.
  assert.match(
    levels.collectText(),
    new RegExp(`已通关 1 / ${finiteLevelCount()} 关`),
    '关卡页应当统计已通关的关数',
  );
  const unplayed = levels.querySelectorAll('.level-card')
    .find((node) => node.getAttribute('data-level') === 'finiteChallenge');
  assert.match(unplayed.collectText(), /未通关/, '没有记录过的关卡标为未通关');
});

test('刷新后继续无尽：当前配置是自定义配置时也不能报错', async () => {
  // A stored configuration comes back without a preset key, and the menu has no preset to look up for
  // it: entering the round it belongs to has to work anyway.
  const custom = createBaseConfig();
  custom.substances = exportSubstanceStates(buildAssets(custom).library);
  await bootApp(custom);
  const home = assertSurface('home');
  assert.match(home.collectText(), /继续无尽/, '当前配置本身就是无尽配置');
  assert.match(home.collectText(), /自定义配置/, '主页应当说明当前配置是自定义的');
  enterEndless();
  assert.equal(environment.errors.length, 0, '继续无尽不该产生运行时错误');
});

test('有限关卡没有可撤销的步数，撤销按钮处于禁用状态', async () => {
  await bootApp(presetConfig('finiteIntro'));
  levelCard('finiteIntro').click();
  dismissHintIfOpen();
  assertSurface('play');
  const undo = buttonByLabel(environment.byId.get('toolbar'), '撤销');
  assert.equal(undo.getAttribute('disabled'), 'disabled', '有限关卡不留历史，撤销必须是禁用的');
});

test('第一次进入对局会提示双击方块查看物质信息', async () => {
  await bootApp(presetConfig('finiteIntro'));
  buttonByLabel(assertSurface('home'), '继续对局').click();
  assertSurface('play');

  const dialog = openDialogElement();
  assert.ok(dialog, '第一次进入对局应当给出交互提示');
  const text = dialog.collectText();
  assert.match(text, /双击/, '提示必须说明双击');
  assert.match(text, /物质/, '提示必须说明能看到物质信息');
  assert.match(text, /不再提示/, '提示必须提供不再提示的选项');
  const box = dialog.querySelectorAll('input')[0];
  assert.ok(box, '提示应当有一个勾选框');
  box.checked = true;
  box.dispatch({ type: 'change', target: box });
  buttonByLabel(dialog, '知道了').click();
  assert.equal(environment.byId.get('dialog-root').children.length, 0, '关闭后弹层必须清空');

  // Ticking the box keeps it away for good, and the board still plays
  buttonByLabel(environment.byId.get('hud'), '主页').click();
  buttonByLabel(assertSurface('home'), '继续对局').click();
  assertSurface('play');
  assert.equal(openDialogElement(), null, '勾选不再提示之后不得再次弹出');
  const before = stepCount();
  for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) {
    environment.window.dispatch('keydown', { key });
    if (stepCount() > before) break;
  }
  assert.ok(stepCount() > before, '提示关闭之后对局必须能继续');
});

test('同一次会话里提示只出现一次', async () => {
  await bootApp(presetConfig('finiteIntro'));
  buttonByLabel(assertSurface('home'), '继续对局').click();
  assert.ok(openDialogElement(), '第一次进入对局应当给出提示');
  // Closed without ticking the box: it stays quiet for the rest of this visit
  dismissHintIfOpen();
  assert.equal(openDialogElement(), null);
  buttonByLabel(environment.byId.get('hud'), '主页').click();
  buttonByLabel(assertSurface('home'), '继续对局').click();
  assertSurface('play');
  assert.equal(openDialogElement(), null, '同一次会话里提示只出现一次');
});

test('看过另一种玩法再回来，有限关卡的进度还在', async () => {
  await bootApp(presetConfig('finite01'));
  levelCard('finite01').click();
  dismissHintIfOpen();
  assertSurface('play');
  let moved = false;
  for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) {
    environment.window.dispatch('keydown', { key });
    if (stepCount() > 0) {
      moved = true;
      break;
    }
  }
  assert.ok(moved, '至少有一个方向应当推进步数');
  const steps = stepCount();
  const supply = statValue('剩余原料');

  // Switching to the other mode starts a round of its own
  buttonByLabel(environment.byId.get('hud'), '主页').click();
  const endless = assertSurface('home').querySelectorAll('button')
    .find((node) => node.textContent.includes('无尽'));
  endless.click();
  dismissHintIfOpen();
  assertSurface('play');
  assert.equal(stepCount(), 0, '另一种玩法是新的一局');

  // Back to that level: it has to continue from where it was left
  buttonByLabel(environment.byId.get('hud'), '主页').click();
  levelCard('finite01').click();
  dismissHintIfOpen();
  assertSurface('play');
  assert.equal(stepCount(), steps, '回到关卡必须继续而不是从头开始');
  assert.equal(statValue('剩余原料'), supply, '原料也必须保持原样');
  assert.match(statValue('目标'), /C2H4O2/);
});

test('调试面板不会静默失败：放不下的时候说清原因', async () => {
  await bootApp(emptySupplyLevel());
  buttonByLabel(assertSurface('home'), '继续对局').click();
  dismissHintIfOpen();
  assertSurface('play');
  assert.equal(liveTiles().length, 0, '原料为空的关卡开局就没有方块');

  openSettings();
  const section = openSection('调试面板');
  const button = buttonByLabel(section, '生成到棋盘');
  assert.equal(button.disabled, true, '放不下的时候按钮必须是禁用的');
  const text = section.collectText();
  assert.match(text, /现在放不下/, '面板必须说明为什么放不下');
  assert.match(text, /原料/, '原因必须指出是原料不够');
});

test('调试面板的配置项按分组浏览，不再是一张三屏长的表', () => {
  openSettings();
  const section = openSection('调试面板');
  const chips = section.querySelectorAll('.entry-groups button');
  assert.ok(chips.length >= 3, `配置项应当按分组浏览，实际 ${chips.length} 个分组`);
  assert.equal(
    chips.filter((node) => node.getAttribute('aria-selected') === 'true').length,
    1,
    '同一时刻只应当有一个分组是打开的',
  );
  const openRows = section.querySelectorAll('table.grid tbody tr').length;
  assert.ok(openRows < 30, `打开的分组只应当显示自己那几行，实际 ${openRows} 行`);

  const before = section.collectText();
  const other = chips.find((node) => node.getAttribute('aria-selected') !== 'true');
  other.click();
  assert.notEqual(section.collectText(), before, '换一个分组必须换一张表');
  const chosen = section
    .querySelectorAll('.entry-groups button')
    .filter((node) => node.getAttribute('aria-selected') === 'true');
  assert.equal(chosen.length, 1, '换过分组之后仍然只有一个分组是打开的');
  assert.equal(chosen[0].textContent.trim(), other.textContent.trim(), '点过的分组必须是打开的那个');
  // Which group is open has to be readable by a screen reader, not only visible as a highlight
  assert.equal(other.getAttribute('role'), 'tab');
  assert.equal(section.querySelectorAll('.entry-groups')[0].getAttribute('role'), 'tablist');
  // The shim only resolves class and tag selectors, so the panel is found by its class and its role
  // attribute is read separately
  const panel = section.querySelectorAll('.entry-panel')[0];
  assert.equal(panel?.getAttribute('role'), 'tabpanel', '应当有一个标记为 tabpanel 的分组内容面板');
  assert.equal(panel?.getAttribute('id'), 'debug-entries');
  assert.equal(other.getAttribute('aria-controls'), 'debug-entries', '每个分组按钮应当指向内容面板');
});

test('无尽入口说的是开始还是继续，取决于那一局还在不在', async () => {
  await bootApp(presetConfig('finite01'));
  /** The endless entry of the menu, found by the word both of its wordings share. */
  const endlessButton = () => {
    const button = assertSurface('home').querySelectorAll('button')
      .find((node) => node.textContent.includes('无尽'));
    assert.ok(button, '主页应当提供无尽玩法入口');
    return button;
  };

  // A level is loaded and no endless round has ever been played, so there is nothing to come back to.
  levelCard('finite01').click();
  dismissHintIfOpen();
  assertSurface('play');
  buttonByLabel(environment.byId.get('hud'), '主页').click();
  assertSurface('home');
  assert.equal(endlessButton().textContent.trim(), '开始无尽', '没有存过无尽对局时，入口是开始');
  assert.match(assertSurface('home').collectText(), /载入标准预设/, '入口要说明会载入标准预设');

  // Play the endless round: it is stored as it is played, which is what the menu has to read.
  endlessButton().click();
  dismissHintIfOpen();
  assertSurface('play');
  let moved = false;
  for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) {
    environment.window.dispatch('keydown', { key });
    if (stepCount() > 0) {
      moved = true;
      break;
    }
  }
  assert.ok(moved, '至少有一个方向应当推进步数');
  const steps = stepCount();

  // Back into the level: the menu is now standing in a level while an endless round is stored, which
  // is the state its wording used to get wrong — it promised to start what pressing it continues.
  buttonByLabel(environment.byId.get('hud'), '主页').click();
  levelCard('finite01').click();
  dismissHintIfOpen();
  assertSurface('play');
  buttonByLabel(environment.byId.get('hud'), '主页').click();
  assertSurface('home');
  assert.equal(endlessButton().textContent.trim(), '继续无尽', '存过一局之后，入口必须说明是继续');
  assert.match(
    assertSurface('home').collectText(),
    /还留着一局没走完/,
    '入口应当说明那一局还在',
  );

  // And what it says is what it does: the round that comes back is the one that was being played.
  endlessButton().click();
  dismissHintIfOpen();
  assertSurface('play');
  assert.equal(stepCount(), steps, '「继续无尽」必须真的回到那一局');
});


/**
 * Let the pending microtasks run.
 *
 * The board page reads the service asynchronously, so a case that drives it has to let the answer
 * arrive before asserting on what is drawn.
 *
 * @returns {Promise<void>} Resolves after the queue has drained.
 */
async function settle() {
  for (let index = 0; index < 4; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * Install a fetch implementation that answers the leaderboard API.
 *
 * The client reads `globalThis.fetch` when it makes a call, which is what lets it be replaced here.
 * This is the only way to exercise the half of the page that talks to a service at all, because the
 * game itself never needs one.
 *
 * @param {object[]} requests Collector of the calls the client makes.
 * @param {object} board Board response to answer with.
 * @returns {void}
 */
function installService(requests, board) {
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    requests.push({
      url: target,
      method: init.method ?? 'GET',
      body: init.body ? JSON.parse(init.body) : null,
      authorization: init.headers?.Authorization ?? '',
    });
    const answer = (payload, status = 200) => new Response(JSON.stringify(payload), { status });
    if (target.includes('/leaderboard')) return answer(board);
    if (target.includes('/progress/mine')) {
      return answer({ name: '测试机', registered: true, levels: [], endless: [], overall: null });
    }
    if (target.includes('/progress')) {
      return answer({ levels: [], endless: [], summary: { accepted: 0, ignored: 0, rejected: 0 } });
    }
    return answer({ name: '测试机', registered: true });
  };
}

test('榜单是第五个表面，读不到服务时页面照旧可用', async () => {
  await bootApp();
  buttonByLabel(assertSurface('home'), '排行榜').click();
  const leaderboard = assertSurface('leaderboard');
  await settle();
  // There is no fetch in this environment, so nothing can be read. A page that drew an empty board
  // would be telling the player they are the only one playing; it has to name what is missing.
  assert.match(leaderboard.collectText(), /读不到榜单/);
  assert.match(leaderboard.collectText(), /浪费/, '页面必须说明排名依据是浪费率');
  assert.match(leaderboard.collectText(), /社区榜/, '页面必须说明榜单的边界');
  // The endless board states what it admits, and it states it on that board rather than on every one.
  buttonByLabel(leaderboard, '无尽榜').click();
  await settle();
  assert.match(leaderboard.collectText(), /无尽榜只收录合成到第/, '无尽榜要写明门槛');

  // The way back is the menu it was entered from.
  barButton('主页').click();
  assertSurface('home');
});

test('榜单页读出榜单，并把本机成绩上传上去', async () => {
  await bootApp();
  environment.window.localStorage.setItem(STORAGE_KEYS.RECORDS_KEY, JSON.stringify({
    finite01: {
      steps: 12,
      wasted: 0,
      total: 72,
      configId: presetId('finite01'),
      clearedAt: '2026-09-23T00:00:00.000Z',
    },
  }));
  const requests = [];
  installService(requests, {
    board: 'level',
    key: 'finite01',
    name: '乙醇醛 · 初阶',
    version: '0001',
    total: 1,
    page: 1,
    pageCount: 1,
    pageSize: 50,
    rows: [{
      rank: 1, name: '路人甲', wastePpm: 0, wastedAtoms: 0, totalAtoms: 72, steps: 9, achievedAt: Date.now(),
    }],
    own: null,
  });

  buttonByLabel(assertSurface('home'), '排行榜').click();
  const leaderboard = assertSurface('leaderboard');
  await settle();
  assert.match(leaderboard.collectText(), /路人甲/, '榜单行应当出现在页面上');
  assert.match(leaderboard.collectText(), /榜上共 1 人/);
  // This machine has a result that the service does not know about yet, and the page says so rather
  // than leaving the player to guess why their name is missing.
  assert.match(leaderboard.collectText(), /未上榜/);

  // The upload is the one thing that leaves this machine, and it carries the version the result was
  // played on: a result without one cannot be placed on a board.
  buttonByLabel(leaderboard, '我的成绩').click();
  await settle();
  assert.match(leaderboard.collectText(), /乙醇醛 · 初阶/, '本机成绩要列出来');
  // The two counts behind the ratio are read off the record kept on this machine, which spells them
  // differently from a wire row: reading the wire names off a local record left every row of this
  // table showing "0 / 0" next to a ratio that was not zero.
  assert.match(leaderboard.collectText(), /0%（0 \/ 72）/, '本机成绩要给出真实的浪费原子数与总原子数');
  buttonByLabel(leaderboard, '立即上传').click();
  await settle();

  const uploaded = requests.find((request) => request.url.endsWith('/api/progress'));
  assert.ok(uploaded, '点「立即上传」必须真的发出上传请求');
  assert.equal(uploaded.method, 'POST');
  assert.equal(uploaded.body.levels.length, 1);
  assert.equal(uploaded.body.levels[0].key, 'finite01');
  assert.equal(uploaded.body.levels[0].configId, presetId('finite01'));
  assert.equal(uploaded.body.levels[0].wasted, 0);
  assert.match(uploaded.authorization, /^Bearer [0-9a-f]{64}$/, '上传必须带上本机身份令牌');
  delete globalThis.fetch;
});

test('离开对局时会把本机成绩发给榜单', async () => {
  await bootApp();
  environment.window.localStorage.setItem(STORAGE_KEYS.RECORDS_KEY, JSON.stringify({
    finite01: {
      steps: 12,
      wasted: 0,
      total: 72,
      configId: presetId('finite01'),
      clearedAt: '2026-09-23T00:00:00.000Z',
    },
  }));
  const requests = [];
  installService(requests, {
    board: 'level', key: 'finite01', name: '乙醇醛 · 初阶', version: '0001',
    total: 0, page: 1, pageCount: 1, pageSize: 50, rows: [], own: null,
  });

  // An endless round has no end, so the moment the player walks away from it is the moment its
  // result can be sent. The record is already on this machine; leaving is what triggers the upload.
  enterEndless();
  dismissHintIfOpen();
  environment.window.dispatch('keydown', { key: 'ArrowLeft' });
  await settle();
  assert.equal(requests.filter((request) => request.url.endsWith('/api/progress')).length, 0, '对局中不上传');

  openMenu();
  await settle();
  const uploaded = requests.find((request) => request.url.endsWith('/api/progress'));
  assert.ok(uploaded, '离开对局时必须尝试上传本机成绩');
  assert.equal(uploaded.body.levels[0].key, 'finite01');
  delete globalThis.fetch;
});
