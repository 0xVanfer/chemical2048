/**
 * Page skeleton tests.
 *
 * The application looks up its mount points by id, and the DOM shim used by the frontend flow test
 * creates any id on demand, which would hide a missing element. These tests therefore read the
 * real page skeleton: every id the interface asks for must exist in index.html, the module entry
 * point and the stylesheet must be present on disk, and the entry point must be declared as an ES
 * module.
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
 * List the interface source files.
 *
 * @returns {Promise<string[]>} File paths.
 */
async function listUiFiles() {
  const directories = [join(PROJECT_ROOT, 'src/ui'), join(PROJECT_ROOT, 'src/ui/panels')];
  const files = [];
  for (const directory of directories) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.js')) files.push(join(directory, entry.name));
    }
  }
  return files;
}

test('界面用到的全部元素 id 都存在于页面骨架中', async () => {
  const html = await readHtml();
  const declared = new Set([...html.matchAll(/id="([^"]+)"/g)].map((match) => match[1]));
  assert.ok(declared.has('board'), '页面必须提供棋盘容器');
  assert.ok(declared.has('toolbar'), '页面必须提供工具栏容器');

  const used = new Map();
  for (const file of await listUiFiles()) {
    const source = await readFile(file, 'utf8');
    for (const match of source.matchAll(/getElementById\(\s*'([^']+)'\s*\)/g)) {
      used.set(match[1], file);
    }
  }
  assert.ok(used.size >= 5, `界面应当查询若干元素 id，实际 ${used.size}`);
  const missing = [...used.entries()].filter(([id]) => !declared.has(id));
  assert.deepEqual(
    missing.map(([id, file]) => `${id}（在 ${file.replace(`${PROJECT_ROOT}/`, '')} 中被查询）`),
    [],
    '页面骨架缺少界面查询的元素 id',
  );
});

test('页面骨架引用的入口与样式文件真实存在', async () => {
  const html = await readHtml();
  const scriptMatch = html.match(/<script[^>]*src="([^"]+)"[^>]*><\/script>/);
  assert.ok(scriptMatch, '页面必须引用入口脚本');
  assert.match(scriptMatch[0], /type="module"/, '入口脚本必须以 ES Module 方式加载');
  const scriptPath = join(PROJECT_ROOT, scriptMatch[1].replace(/^\.\//, ''));
  assert.equal(existsSync(scriptPath), true, `入口脚本不存在：${scriptMatch[1]}`);

  const styleMatch = html.match(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/);
  assert.ok(styleMatch, '页面必须引用样式表');
  const stylePath = join(PROJECT_ROOT, styleMatch[1].replace(/^\.\//, ''));
  assert.equal(existsSync(stylePath), true, `样式表不存在：${styleMatch[1]}`);
});

test('样式表包含棋盘、棋子、通知与弹层的主要类名', async () => {
  const css = await readFile(join(PROJECT_ROOT, 'src/ui/styles.css'), 'utf8');
  for (const className of ['.board', '.cell', '.tile', '.hud', '.toolbar', '.toast-stack', '.modal-root', '.modal', 'table.grid', '.preset-card']) {
    assert.ok(css.includes(className), `样式表缺少 ${className}`);
  }
});
