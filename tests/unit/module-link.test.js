/**
 * Module link check.
 *
 * A browser only reports a broken import as a blank page, which is hard to diagnose, so the same
 * failure is caught here instead: every import statement in every source file is parsed, the
 * referenced module is loaded, and each imported name is verified to exist as an export. This
 * catches missing files, renamed exports and default/named mismatches without needing a browser.
 * It also asserts the other direction: a source file that nothing imports is dead weight, and
 * nothing else in the toolchain would ever notice it.
 */

import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const PROJECT_ROOT = resolve(new URL('../..', import.meta.url).pathname);

/**
 * List every JavaScript file under a directory.
 *
 * @param {string} directory Directory to walk.
 * @returns {Promise<string[]>} Absolute file paths.
 */
async function listJavaScriptFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listJavaScriptFiles(full));
    else if (extname(entry.name) === '.js') files.push(full);
  }
  return files;
}

/**
 * Extract every static import and re-export of a source file.
 *
 * Re-exports are included because a module that is only reachable through a barrel file is still
 * part of the graph: its names have to exist, and it is not an orphan.
 *
 * @param {string} source File content.
 * @returns {Array<{specifier: string, names: string[], defaultName: string|null, namespace: boolean}>} Imports.
 */
function parseImports(source) {
  const imports = [];
  // Anchored at the start of a line so that prose in a comment (a sentence beginning with
  // "Export ...") is never mistaken for a statement.
  const pattern = /^[ \t]*(?:import|export)\s+([^'"]+?)\s+from\s+['"]([^'"]+)['"]/gm;
  let match = pattern.exec(source);
  while (match !== null) {
    const clause = match[1].trim();
    const specifier = match[2];
    const names = [];
    let defaultName = null;
    let namespace = false;
    if (clause.startsWith('{')) {
      for (const part of clause.replace(/[{}]/g, '').split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0].trim();
        if (name) names.push(name);
      }
    } else if (clause.startsWith('*')) {
      namespace = true;
    } else {
      const [first, ...rest] = clause.split(',');
      defaultName = first.trim() || null;
      const named = rest.join(',').trim();
      if (named.startsWith('{')) {
        for (const part of named.replace(/[{}]/g, '').split(',')) {
          const name = part.trim().split(/\s+as\s+/)[0].trim();
          if (name) names.push(name);
        }
      }
    }
    imports.push({ specifier, names, defaultName, namespace });
    match = pattern.exec(source);
  }
  return imports;
}

test('所有源码文件的 import 都能解析到真实存在的导出', async () => {
  const files = [
    ...await listJavaScriptFiles(join(PROJECT_ROOT, 'src')),
    ...await listJavaScriptFiles(join(PROJECT_ROOT, 'scripts')),
    ...await listJavaScriptFiles(join(PROJECT_ROOT, 'tests')),
  ];
  assert.ok(files.length > 20, `应当扫描到足够多的源码文件，实际 ${files.length}`);

  const problems = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    for (const statement of parseImports(source)) {
      // The version query string belongs to the URL, so strip it when resolving the file, otherwise it is treated as part of the file name.
      const specifier = statement.specifier.split('?')[0];
      let target;
      try {
        target = await import(specifier.startsWith('.')
          ? pathToFileURL(resolve(file, '..', specifier)).href
          : specifier);
      } catch (error) {
        problems.push(`${relative(PROJECT_ROOT, file)} → 无法加载 ${statement.specifier}：${error.message}`);
        continue;
      }
      if (statement.defaultName && !('default' in target)) {
        problems.push(`${relative(PROJECT_ROOT, file)} → ${statement.specifier} 没有默认导出`);
      }
      for (const name of statement.names) {
        if (!(name in target)) {
          problems.push(`${relative(PROJECT_ROOT, file)} → ${statement.specifier} 没有导出 ${name}`);
        }
      }
    }
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});

test('界面层只引用相对路径的模块', async () => {
  const files = await listJavaScriptFiles(join(PROJECT_ROOT, 'src'));
  const problems = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    for (const statement of parseImports(source)) {
      if (!statement.specifier.startsWith('.')) {
        problems.push(`${relative(PROJECT_ROOT, file)} 引用了裸模块 ${statement.specifier}`);
      }
    }
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});

test('源码里没有被遗弃的孤儿模块', async () => {
  const files = await listJavaScriptFiles(join(PROJECT_ROOT, 'src'));
  const referenced = new Set();

  // The entry module is not imported from inside src at all: the page skeleton loads it directly,
  // so the references are seeded from index.html before walking the imports.
  const html = await readFile(join(PROJECT_ROOT, 'index.html'), 'utf8');
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const target = match[1].split('?')[0];
    if (target.startsWith('.')) referenced.add(resolve(PROJECT_ROOT, target));
  }

  for (const file of files) {
    const source = await readFile(file, 'utf8');
    for (const statement of parseImports(source)) {
      if (!statement.specifier.startsWith('.')) continue;
      // The version query string is part of the address, not of the file name.
      referenced.add(resolve(file, '..', statement.specifier.split('?')[0]));
    }
  }

  // A file nobody imports still compiles, still passes its own tests and still ships, so it can sit
  // there for a long time after the code that used it is gone. This is what catches that.
  const orphans = files.filter((file) => !referenced.has(file));
  assert.deepEqual(
    orphans.map((file) => relative(PROJECT_ROOT, file)),
    [],
    'src 下的每个文件都必须被页面骨架或别的模块引用',
  );
});
