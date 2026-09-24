/**
 * Page skeleton tests.
 *
 * The application looks up its mount points by id, and the DOM shim used by the frontend flow test
 * creates any id on demand, which would hide a missing element. These tests therefore read the
 * real page skeleton: every id the interface asks for must exist in index.html, the module entry
 * point and the stylesheet must be present on disk, and the entry point must be declared as an ES
 * module.
 *
 * The stylesheet assertions are regression guards for the two defects this interface was rewritten
 * for: a translucent blurred layer used to cover the board permanently, and settings used to be
 * modal dialogs drawn on top of the game. Both are asserted against the source so they cannot come
 * back unnoticed.
 */

import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const PROJECT_ROOT = resolve(new URL('../..', import.meta.url).pathname);

/**
 * Read the page skeleton.
 *
 * @returns {Promise<string>} HTML text.
 */
async function readHtml() {
  return readFile(join(PROJECT_ROOT, 'index.html'), 'utf8');
}

/**
 * Read the stylesheet.
 *
 * @returns {Promise<string>} CSS text.
 */
async function readCss() {
  return readFile(join(PROJECT_ROOT, 'src/ui/styles.css'), 'utf8');
}

/**
 * List every interface source file, including the ones in nested directories.
 *
 * The interface is split into `src/ui`, `src/ui/pages` and `src/ui/panels`, so the walk has to be
 * recursive: a non recursive listing silently skipped the page modules.
 *
 * @returns {Promise<string[]>} File paths.
 */
async function listUiFiles() {
  const walk = async (directory) => {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) files.push(...await walk(full));
      else if (entry.name.endsWith('.js')) files.push(full);
    }
    return files;
  };
  return walk(join(PROJECT_ROOT, 'src/ui'));
}

test('界面用到的全部元素 id 都存在于页面骨架中', async () => {
  const html = await readHtml();
  const declared = new Set([...html.matchAll(/id="([^"]+)"/g)].map((match) => match[1]));
  for (const required of ['board', 'board-shell', 'stage', 'boot-note', 'hud', 'toolbar', 'view-play', 'view-levels', 'view-leaderboard', 'settings-root', 'toast-stack', 'dialog-root']) {
    assert.ok(declared.has(required), `页面必须提供 #${required}`);
  }

  const used = new Map();
  for (const file of await listUiFiles()) {
    const source = await readFile(file, 'utf8');
    for (const match of source.matchAll(/getElementById\(\s*'([^']+)'\s*\)/g)) {
      used.set(match[1], file);
    }
  }
  assert.ok(used.size >= 8, `界面应当查询若干元素 id，实际 ${used.size}`);
  // The page modules must be scanned too, otherwise the id check degrades to covering only the app.js layer.
  assert.ok(
    [...used.values()].some((file) => file.includes('/pages/')),
    '元素 id 检查必须覆盖 src/ui/pages 下的页面模块',
  );
  const missing = [...used.entries()].filter(([id]) => !declared.has(id));
  assert.deepEqual(
    missing.map(([id, file]) => `${id}（在 ${file.replace(`${PROJECT_ROOT}/`, '')} 中被查询）`),
    [],
    '页面骨架缺少界面查询的元素 id',
  );
});

test('页面骨架引用的入口与样式文件真实存在', async () => {
  const html = await readHtml();
  // The version query string on the URL is not part of the file name, so strip it before checking that the file exists.
  const toPath = (reference) => join(PROJECT_ROOT, reference.split('?')[0].replace(/^\.\//, ''));

  const scriptMatch = html.match(/<script[^>]*src="([^"]+)"[^>]*><\/script>/);
  assert.ok(scriptMatch, '页面必须引用入口脚本');
  assert.match(scriptMatch[0], /type="module"/, '入口脚本必须以 ES Module 方式加载');
  const scriptPath = toPath(scriptMatch[1]);
  assert.equal(existsSync(scriptPath), true, `入口脚本不存在：${scriptMatch[1]}`);

  const styleMatch = html.match(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/);
  assert.ok(styleMatch, '页面必须引用样式表');
  const stylePath = toPath(styleMatch[1]);
  assert.equal(existsSync(stylePath), true, `样式表不存在：${styleMatch[1]}`);
});

test('页面骨架引用的样式表与入口脚本都带版本查询串', async () => {
  const html = await readHtml();
  const references = [...html.matchAll(/(?:href|src)="(\.\/[^"]+)"/g)].map((match) => match[1]);
  assert.ok(references.length >= 2, `入口脚本与样式表都必须带版本查询串，实际 ${references.length} 处`);

  // The value is the digest of the file the reference points at rather than a hand written date: a
  // date is only correct while somebody remembers to bump every reference after every edit, and this
  // repository has already shipped one commit that left five of them behind. What the value has to
  // be is decided by scripts/asset-versions.mjs, and tests/unit/asset-version.test.js is what fails
  // when a reference no longer matches the content it cites.
  for (const reference of references) {
    assert.match(reference, /\?v=\S+$/, `${reference} 必须带版本查询串`);
  }
});

test('页面骨架声明了移动端视口', async () => {
  const html = await readHtml();
  const viewport = html.match(/<meta[^>]*name="viewport"[^>]*content="([^"]+)"/);
  assert.ok(viewport, '页面必须声明 viewport');
  assert.match(viewport[1], /width=device-width/, 'viewport 必须跟随设备宽度');
  assert.match(viewport[1], /viewport-fit=cover/, 'viewport 必须允许安全区适配');
});

test('棋盘容器里只有棋盘本身，不存在覆盖棋盘的浮层', async () => {
  const html = await readHtml();
  assert.equal(/board-overlay/.test(html), false, '页面不得存在任何棋盘遮罩元素');
  const shellStart = html.indexOf('class="board-shell"');
  assert.ok(shellStart > 0, '页面必须提供棋盘容器');
  const stageEnd = html.indexOf('</main>');
  assert.ok(stageEnd > shellStart, '棋盘容器必须位于舞台内部');
  const shellHtml = html.slice(shellStart, stageEnd);
  const ids = [...shellHtml.matchAll(/id="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(ids, ['board-shell', 'board'], '棋盘容器只能包含棋盘，不允许任何覆盖层');
});

test('页面骨架不含对局结果提示位', async () => {
  const html = await readHtml();
  // A match has no end, so the page no longer needs any slot carrying a win or loss result.
  assert.equal(/board-banner/.test(html), false, '页面不得再提供对局结果提示位');
  assert.equal(/class="banner"/.test(html), false, '页面不得再提供结果提示元素');
});

test('样式表覆盖界面用到的主要类名', async () => {
  const css = await readCss();
  const classes = [
    '.board', '.cell', '.tile', '.hud', '.toolbar', '.stage',
    '.view-play', '.view-levels', '.view-leaderboard', '.view-settings',
    '.settings-card', '.settings-list', '.section-body',
    '.toast-stack', '.dialog-root', '.dialog', 'table.grid', '.preset-card',
    '.lb-panel', '.lb-chip', '.lb-table', '.lb-notes', '.lb-own', '.lb-pager',
  ];
  for (const className of classes) {
    assert.ok(css.includes(className), `样式表缺少 ${className}`);
  }
  assert.equal(/^\s*\.banner\b/m.test(css), false, '样式表不得再保留结果提示的样式');
});

test('设置页表格按可读性排版', async () => {
  const css = await readCss();
  const tableRule = css.match(/table\.grid\s*\{[^}]*\}/);
  assert.ok(tableRule, '样式表必须定义 table.grid');
  assert.match(tableRule[0], /font-size:\s*13px/, '设置页表格正文不小于 13px');
  const cellRule = css.match(/table\.grid th,\s*\ntable\.grid td\s*\{[^}]*\}/);
  assert.ok(cellRule, '样式表必须定义单元格内边距');
  assert.match(cellRule[0], /padding:\s*9px/, '单元格需要有足够的内边距，行与行才不挤');
  assert.match(css, /table\.grid th\.num,[\s\S]{0,60}?text-align:\s*right/, '数值列必须右对齐');
  assert.match(css, /font-variant-numeric:\s*tabular-nums/, '数值列必须用等宽数字');
});

test('样式表不允许隐藏元素被 display 规则盖掉', async () => {
  const css = await readCss();
  const rule = css.match(/\[hidden\]\s*\{[^}]*\}/);
  assert.ok(rule, '样式表必须显式声明 [hidden] 规则');
  assert.match(rule[0], /display:\s*none\s*!important/, '[hidden] 必须以 !important 强制生效');
});

test('样式表不允许在棋盘之上使用模糊与半透明遮罩', async () => {
  const css = await readCss();
  assert.equal(/backdrop-filter/.test(css), false, '界面不得使用 backdrop-filter 遮盖棋盘');
  const shellRule = css.match(/\.board-shell\s*\{[^}]*\}/);
  assert.ok(shellRule, '样式表必须定义 .board-shell');
  assert.match(shellRule[0], /touch-action:\s*none/, '棋盘必须独占触摸手势，避免滑动被当成页面滚动');
});

test('样式表保证触控目标不小于 44 像素', async () => {
  const css = await readCss();
  assert.match(css, /--tap:\s*44px/, '移动端默认的触控尺寸必须不小于 44px');
  const buttonRule = css.match(/\nbutton\s*\{[^}]*\}/);
  assert.ok(buttonRule, '样式表必须定义 button 基础样式');
  assert.match(buttonRule[0], /min-height:\s*var\(--tap\)/, '按钮必须使用统一的触控高度');
});

test('样式表让页面自身不滚动', async () => {
  const css = await readCss();
  const bodyRule = css.match(/\nhtml,\s*\nbody\s*\{[^}]*\}/);
  assert.ok(bodyRule, '样式表必须定义 html 与 body 的基础样式');
  assert.match(bodyRule[0], /overflow:\s*hidden/, '游戏页面自身不滚动，滚动只发生在设置页内部');
  assert.match(bodyRule[0], /overscroll-behavior:\s*none/, '必须关闭滚动链，避免手机上出现回弹');
});
