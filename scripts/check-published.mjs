/**
 * Published site check.
 *
 * Publishing is asynchronous: the files that are served can lag behind the working tree, and a
 * half updated site is worse than an old one. A stale entry module next to fresh page modules, for
 * example, makes the browser refuse the whole module graph, and the page then renders as nothing
 * but an empty board shell — a failure that is easy to mistake for a browser cache problem.
 *
 * This check compares the files that must be published against the working tree byte for byte, and
 * then walks the published module graph the way a browser does: fetch the entry module named by
 * index.html, follow every static import and re-export, and confirm that each imported name exists
 * in the module it points at.
 *
 * Usage: node scripts/check-published.mjs <base-url>
 */

import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** Directories and files that are part of what a publish has to serve. */
const PUBLISHED_SOURCES = ['index.html', 'src'];

/** Extensions that are compared file by file. */
const TRACKED_EXTENSIONS = ['.html', '.js', '.css'];

/** Maximum number of module graph problems reported before the rest is summarised. */
const MAX_PROBLEMS = 40;

/**
 * Read the base URL from the command line.
 *
 * @returns {string} Normalised base URL with a trailing slash.
 */
function readBaseUrl() {
  const argument = process.argv[2];
  if (!argument) {
    console.error('用法：node scripts/check-published.mjs <已发布站点根地址>');
    process.exit(2);
  }
  return argument.endsWith('/') ? argument : `${argument}/`;
}

/**
 * List every file that a publish has to serve.
 *
 * @returns {Promise<string[]>} Absolute file paths.
 */
async function listPublishedFiles() {
  const files = [];
  for (const source of PUBLISHED_SOURCES) {
    const absolute = join(projectRoot, source);
    if (!TRACKED_EXTENSIONS.some((extension) => absolute.endsWith(extension))) {
      // A directory: walk it for tracked files.
      const walk = async (directory) => {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
          const full = join(directory, entry.name);
          if (entry.isDirectory()) await walk(full);
          else if (TRACKED_EXTENSIONS.some((extension) => entry.name.endsWith(extension))) files.push(full);
        }
      };
      await walk(absolute);
      continue;
    }
    files.push(absolute);
  }
  return files.sort();
}

/**
 * Compare every local file with the published copy.
 *
 * @param {string} base Base URL.
 * @param {string[]} files Absolute local file paths.
 * @returns {Promise<{ok: number, missing: string[], different: string[]}>} Comparison result.
 */
async function compareFiles(base, files) {
  const result = { ok: 0, missing: [], different: [] };
  for (const file of files) {
    const relativePath = relative(projectRoot, file).split('\\').join('/');
    const response = await fetch(new URL(relativePath, base));
    if (!response.ok) {
      result.missing.push(`${relativePath}（HTTP ${response.status}）`);
      continue;
    }
    const [local, live] = await Promise.all([
      readFile(file),
      response.arrayBuffer().then((buffer) => Buffer.from(buffer)),
    ]);
    if (local.equals(live)) {
      result.ok += 1;
      continue;
    }
    result.different.push(`${relativePath}（本地 ${local.length}B，线上 ${live.length}B）`);
  }
  return result;
}

/**
 * Extract the names a module exports.
 *
 * @param {string} source Module text.
 * @returns {{ names: Set<string>, wildcard: boolean, hasDefault: boolean }} Exports.
 */
function collectExports(source) {
  const names = new Set();
  for (const match of source.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) {
    names.add(match[1]);
  }
  for (const match of source.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of match[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) names.add(name);
    }
  }
  return {
    names,
    wildcard: /export\s*\*\s*from/.test(source),
    hasDefault: /export\s+default\b/.test(source),
  };
}

/**
 * Extract the static imports and re-exports of a module.
 *
 * @param {string} source Module text.
 * @returns {Array<{specifier: string, names: string[], namespace: boolean, defaultName: boolean}>} Statements.
 */
function collectImports(source) {
  const statements = [];
  const pattern = /(?:^|\n)\s*(?:import|export)\s+([^;'"]*?from\s*)?['"]([^'"]+)['"]/g;
  let match = pattern.exec(source);
  while (match !== null) {
    const clause = (match[1] ?? '').replace(/from\s*$/, '').trim();
    const names = [];
    const braced = clause.match(/\{([^}]*)\}/);
    if (braced) {
      for (const part of braced[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0].trim();
        if (name) names.push(name);
      }
    }
    const beforeBrace = clause.split('{')[0].replace(/\s+/g, ' ').trim();
    statements.push({
      specifier: match[2],
      names,
      namespace: clause.includes('*'),
      defaultName: Boolean(beforeBrace) && !beforeBrace.startsWith('*'),
    });
    match = pattern.exec(source);
  }
  return statements;
}

/**
 * Walk the published module graph from the entry module.
 *
 * @param {string} base Base URL.
 * @returns {Promise<{ modules: number, problems: string[] }>} Graph result.
 */
async function walkModuleGraph(base) {
  const problems = [];
  const modules = new Map();
  const queue = [];

  /**
   * Fetch and analyse one module.
   *
   * @param {string} url Module URL.
   * @returns {Promise<void>} Resolves when the module was analysed.
   */
  const visit = async (url) => {
    if (modules.has(url)) return;
    const response = await fetch(url);
    const text = await response.text();
    const type = response.headers.get('content-type') ?? '';
    const entry = {
      status: response.status,
      type,
      exports: response.ok ? collectExports(text) : { names: new Set(), wildcard: false, hasDefault: false },
    };
    modules.set(url, entry);
    if (!response.ok) {
      problems.push(`${url.replace(base, '')} 无法加载：HTTP ${response.status}`);
      return;
    }
    if (!/javascript/.test(type)) {
      problems.push(`${url.replace(base, '')} 的 content-type 是 ${type}，浏览器不会把它当作模块脚本执行`);
    }
    for (const statement of collectImports(text)) {
      queue.push({ from: url, target: new URL(statement.specifier, url).href, statement });
    }
  };

  const page = await fetch(base);
  const html = await page.text();
  const scriptMatch = html.match(/<script[^>]*type="module"[^>]*src="([^"]+)"/);
  if (!scriptMatch) {
    return { modules: 0, problems: ['index.html 中没有 type="module" 的入口脚本'] };
  }
  await visit(new URL(scriptMatch[1], base).href);

  while (queue.length > 0) {
    const item = queue.shift();
    await visit(item.target);
    const target = modules.get(item.target);
    if (!target || target.status !== 200 || item.statement.namespace) continue;
    for (const name of item.statement.names) {
      if (target.exports.names.has(name) || target.exports.wildcard) continue;
      problems.push(`${item.from.replace(base, '')} 指向 ${item.target.replace(base, '')}，但后者没有导出 ${name}`);
    }
    if (item.statement.defaultName && !target.exports.hasDefault) {
      problems.push(`${item.from.replace(base, '')} 指向 ${item.target.replace(base, '')}，但后者没有默认导出`);
    }
  }
  return { modules: modules.size, problems };
}

/**
 * Run the check.
 *
 * @returns {Promise<void>} Resolves when the report was printed.
 */
async function main() {
  const base = readBaseUrl();
  console.log(`== 已发布站点检查 ==`);
  console.log(`站点：${base}`);

  const files = await listPublishedFiles();
  const comparison = await compareFiles(base, files);
  console.log(`文件一致性：一致 ${comparison.ok} 个，缺失 ${comparison.missing.length} 个，内容不同 ${comparison.different.length} 个`);
  for (const item of comparison.missing) console.log(`× 线上缺少：${item}`);
  for (const item of comparison.different) console.log(`× 内容不一致：${item}`);

  const graph = await walkModuleGraph(base);
  console.log(`模块图：共 ${graph.modules} 个模块`);
  for (const problem of graph.problems.slice(0, MAX_PROBLEMS)) console.log(`× ${problem}`);
  if (graph.problems.length > MAX_PROBLEMS) {
    console.log(`× 其余 ${graph.problems.length - MAX_PROBLEMS} 条问题已省略`);
  }

  const failed = comparison.missing.length + comparison.different.length + graph.problems.length;
  if (failed > 0) {
    console.log(`已发布站点检查未通过：共 ${failed} 条问题`);
    process.exitCode = 1;
    return;
  }
  console.log('已发布站点检查通过：文件与工作区一致，模块图完整');
}

await main();
