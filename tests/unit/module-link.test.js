/**
 * Module link check.
 *
 * A browser only reports a broken import as a blank page, which is hard to diagnose, so the same
 * failure is caught here instead: every import statement in every source file is parsed, the
 * referenced module is loaded, and each imported name is verified to exist as an export. This
 * catches missing files, renamed exports and default/named mismatches without needing a browser.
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
 * Extract every static import of a source file.
 *
 * @param {string} source File content.
 * @returns {Array<{specifier: string, names: string[], defaultName: string|null, namespace: boolean}>} Imports.
 */
function parseImports(source) {
  const imports = [];
  const pattern = /import\s+([^'"]+?)\s+from\s+['"]([^'"]+)['"]/g;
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
      // 版本查询串属于地址的一部分，解析文件时要把它去掉，否则会被当成文件名的一部分。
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
