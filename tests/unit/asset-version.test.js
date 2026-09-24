/**
 * Asset version guard.
 *
 * Every local reference carries `?v=<digest of the file it points at>`. Two failures are possible
 * and both are silent in a browser, which is why they are asserted here instead:
 *
 * - a reference left on an older value, which is what a hand written version number does as soon as
 *   somebody forgets to bump it — one commit in this repository's history left five behind;
 * - the same file cited under two different URLs, which a browser treats as two modules and
 *   instantiates twice, so module level state quietly forks.
 *
 * The first assertion reuses the planner of scripts/asset-versions.mjs, because the script that
 * writes the values and the check that verifies them must not be able to disagree. The second and
 * third are written here from scratch, deliberately: a guard that shares its implementation with
 * the thing it guards cannot catch an error in that implementation.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';

import { DIGEST_LENGTH, VERSION_PARAM, verifyVersions } from '../../scripts/asset-versions.mjs';

const PROJECT_ROOT = resolve(new URL('../..', import.meta.url).pathname);

/**
 * List every file that may cite another one.
 *
 * @returns {Promise<string[]>} Absolute file paths.
 */
async function listReferencingFiles() {
  const walk = async (directory) => {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) files.push(...await walk(full));
      else if (['.js', '.css'].includes(extname(entry.name))) files.push(full);
    }
    return files;
  };
  return [join(PROJECT_ROOT, 'index.html'), ...await walk(join(PROJECT_ROOT, 'src'))];
}

/**
 * Extract the local references of one file, independently of the planner.
 *
 * @param {string} text File content.
 * @param {string} file Absolute path of the file.
 * @returns {Array<{raw: string, url: string}>} References as written and as a browser would resolve them.
 */
function localUrls(text, file) {
  const pattern = file.endsWith('.html')
    ? /(?:src|href)=["']([^"']+)["']/g
    : /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
  const urls = [];
  for (const match of text.matchAll(pattern)) {
    const raw = match[1];
    if (!raw.startsWith('.')) continue;
    const [path, query] = raw.split('?');
    urls.push({ raw, url: `${resolve(dirname(file), path)}${query ? `?${query}` : ''}` });
  }
  return urls;
}

/**
 * Compute the digest the content of a file should be cited under.
 *
 * @param {string} content File content.
 * @returns {string} Lowercase hexadecimal digest.
 */
function digestOf(content) {
  return createHash('sha256').update(content, 'utf8').digest('hex').slice(0, DIGEST_LENGTH);
}

test('每条本地引用的版本串都等于目标文件内容的摘要', async () => {
  const { problems, plan } = await verifyVersions(PROJECT_ROOT);
  assert.deepEqual(problems, [], problems.join('\n'));
  // The plan has to have seen the whole published tree; a planner that silently walked nothing
  // would pass every assertion above.
  assert.ok(plan.plans.length >= 50, `版本规划应覆盖界面与核心层的全部文件，实际 ${plan.plans.length} 个`);
  assert.ok(plan.mismatches.length === 0, '不一致的引用应当已经在上面报告');
});

test('页面骨架的两个引用各自对应目标文件内容的摘要', async () => {
  const html = await readFile(join(PROJECT_ROOT, 'index.html'), 'utf8');
  const references = [...html.matchAll(/(?:src|href)="\.\/([^"?]+)\?v=([0-9a-f]+)"/g)];
  assert.equal(references.length, 2, `页面骨架应当只引用样式表与入口脚本，实际 ${references.length} 处`);
  for (const [, path, version] of references) {
    const content = await readFile(join(PROJECT_ROOT, path), 'utf8');
    assert.equal(version.length, DIGEST_LENGTH, `${path} 的版本串必须是 ${DIGEST_LENGTH} 位摘要`);
    assert.equal(version, digestOf(content), `${path} 的版本串必须等于该文件内容的摘要`);
  }
});

test('同一个文件在所有引用处只使用一个 URL', async () => {
  const files = await listReferencingFiles();
  const byTarget = new Map();
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    for (const reference of localUrls(text, file)) {
      const target = reference.url.split('?')[0];
      if (!byTarget.has(target)) byTarget.set(target, new Map());
      const seen = byTarget.get(target);
      if (!seen.has(reference.url)) seen.set(reference.url, []);
      seen.get(reference.url).push(relative(PROJECT_ROOT, file));
    }
  }

  // A file cited under two URLs — one with the query string and one without, say — is loaded and
  // executed twice by the browser, so module level state exists in two copies that never see each
  // other. Anything that reaches this list has to be unified rather than tolerated.
  const forked = [...byTarget.entries()]
    .filter(([, urls]) => urls.size > 1)
    .map(([target, urls]) => `${relative(PROJECT_ROOT, target)}：${[...urls.entries()]
      .map(([url, citers]) => `${url.split('/').pop()}（${citers.join('、')}）`).join(' vs ')}`);
  assert.deepEqual(forked, [], '同一个模块不得被两种 URL 引用，否则会加载成两个实例');
});

test('每条本地引用都带版本查询串', async () => {
  const files = await listReferencingFiles();
  const missing = [];
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    for (const reference of localUrls(text, file)) {
      const [, query] = reference.raw.split('?');
      if (!query || !new URLSearchParams(query).get(VERSION_PARAM)) {
        missing.push(`${relative(PROJECT_ROOT, file)} → ${reference.raw}`);
      }
    }
  }
  assert.deepEqual(missing, [], '本地引用必须带版本查询串，否则副本刷新期间可能取到旧模块');
});
