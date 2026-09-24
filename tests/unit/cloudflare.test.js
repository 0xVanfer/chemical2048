/**
 * Cloudflare deployment shape tests.
 *
 * The project is deployed as a Cloudflare application of the "Workers static assets" shape, and the
 * asset directory is the project root. That makes the upload exclusion list the only thing between
 * the working tree and a public URL: one forgotten entry publishes the project documents, the
 * deployment configuration or the credentials, and the deploy itself reports success either way.
 *
 * These tests pin the parts of that arrangement whose failure would be silent — the configuration
 * stays valid, the project stays out of the Pages layout, the published files are still published,
 * and every top level entry of the repository is classified as one or the other.
 */

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import {
  API_PREFIX,
  ASSETS_BINDING,
  CONFIG_FILE,
  D1_BINDING,
  D1_DATABASE,
  DOCUMENT_ROUTES,
  HTML_HANDLING,
  IGNORE_FILE,
  MUST_BE_EXCLUDED,
  NOT_FOUND_HANDLING,
  NOT_FOUND_PAGE,
  PAGES_ONLY_ARTIFACTS,
  isExcluded,
  parseJsonc,
  readIgnorePatterns,
  workerServesDocuments,
} from '../../scripts/cloudflare-config.mjs';
import { PUBLISHED_SOURCES } from '../../scripts/published-content.mjs';

const PROJECT_ROOT = resolve(new URL('../..', import.meta.url).pathname);

/**
 * Read and parse the Wrangler configuration.
 *
 * @returns {Promise<object>} Parsed configuration.
 */
async function readConfig() {
  return parseJsonc(await readFile(join(PROJECT_ROOT, CONFIG_FILE), 'utf8'));
}

/**
 * Read the upload exclusion patterns.
 *
 * @returns {Promise<string[]>} Patterns.
 */
async function readPatterns() {
  return readIgnorePatterns(await readFile(join(PROJECT_ROOT, IGNORE_FILE), 'utf8'));
}

test('Wrangler 配置声明了一个静态资源应用', async () => {
  const config = await readConfig();
  assert.equal(typeof config.name, 'string', '必须声明应用名称');
  assert.ok(config.name.length > 0, '应用名称不能为空');
  assert.match(String(config.compatibility_date), /^\d{4}-\d{2}-\d{2}$/, 'compatibility_date 必须是 YYYY-MM-DD');
  assert.equal(typeof config.assets, 'object', '必须声明 assets 配置');

  // The publish directory is also the scope of .assetsignore, so the reasoning of the two depends on each other:
  // changing it here means reworking the exclusion list, so pin it down to keep that from happening silently.
  assert.equal(config.assets.directory, './', '发布目录必须就是仓库根');
});

test('Wrangler 配置的取值都在 Wrangler 接受的范围内', async () => {
  const { assets } = await readConfig();
  if (assets.html_handling !== undefined) {
    assert.ok(HTML_HANDLING.includes(assets.html_handling), `html_handling 取值非法：${assets.html_handling}`);
  }
  if (assets.not_found_handling !== undefined) {
    assert.ok(
      NOT_FOUND_HANDLING.includes(assets.not_found_handling),
      `not_found_handling 取值非法：${assets.not_found_handling}`,
    );
  }
  if (assets.run_worker_first !== undefined) {
    const value = assets.run_worker_first;
    assert.ok(
      typeof value === 'boolean' || Array.isArray(value),
      'run_worker_first 只能是布尔值或路由模式数组',
    );
  }

  // A 404 page is declared, so the page must really exist in the publish directory, otherwise unmatched requests only get Wrangler's default response.
  if (assets.not_found_handling === '404-page') {
    assert.equal(existsSync(join(PROJECT_ROOT, NOT_FOUND_PAGE)), true, `未找到处理指向 ${NOT_FOUND_PAGE}，它必须存在`);
  }
});

test('部署形态不是 Pages', async () => {
  const config = await readConfig();
  assert.equal('pages_build_output_dir' in config, false, `${CONFIG_FILE} 不得出现 Pages 专属字段`);

  // These are Pages directory conventions: on Workers they raise no error, they just sit in the upload doing nothing.
  for (const artifact of PAGES_ONLY_ARTIFACTS) {
    assert.equal(existsSync(join(PROJECT_ROOT, artifact)), false, `仓库根不得存在 Pages 约定的 ${artifact}`);
  }
});

test('发布内容存在，且不会被排除清单排除', async () => {
  const patterns = await readPatterns();
  for (const source of PUBLISHED_SOURCES) {
    assert.equal(existsSync(join(PROJECT_ROOT, source)), true, `发布内容不存在：${source}`);
    assert.equal(isExcluded(source, patterns), false, `发布内容不得被 ${IGNORE_FILE} 排除：${source}`);
  }
});

test('排除清单覆盖了全部必须排除的内容', async () => {
  const patterns = await readPatterns();
  const missing = MUST_BE_EXCLUDED.filter((entry) => !patterns.includes(entry));
  assert.deepEqual(missing, [], `以下内容一旦上传就是泄露，必须写进 ${IGNORE_FILE}`);
});

test('排行榜服务的入口、路由与数据库绑定都已声明', async () => {
  const config = await readConfig();
  // The service entry point is not optional: without it the API requests are answered by the asset
  // handler, which is to say by the 404 page.
  assert.equal(typeof config.main, 'string', '必须声明服务端入口 main');
  assert.equal(existsSync(join(PROJECT_ROOT, config.main)), true, `服务端入口不存在：${config.main}`);

  // The API has to be routed to the Worker before the assets, because /api is not a file.
  const first = config.assets?.run_worker_first;
  const apiFirst = first === true || (Array.isArray(first) && first.includes(`${API_PREFIX}/*`));
  assert.equal(apiFirst, true, `assets.run_worker_first 必须让 ${API_PREFIX}/* 先交给 Worker`);

  // One binding, with a name the service agrees about. The id belongs to the account and is filled
  // in at deploy time, so it is not asserted here.
  const databases = config.d1_databases;
  assert.ok(Array.isArray(databases) && databases.length > 0, '必须声明 d1_databases');
  const bound = databases.find((entry) => entry?.binding === D1_BINDING);
  assert.ok(bound, `d1_databases 必须有一个 binding 为 ${D1_BINDING} 的绑定`);
  assert.equal(bound.database_name, D1_DATABASE, '数据库名必须与服务端约定一致');
});

test('页面骨架交给 Worker 时，静态资源绑定必须声明', async () => {
  const config = await readConfig();
  const routes = config.assets?.run_worker_first;
  assert.equal(
    workerServesDocuments(routes),
    true,
    `页面骨架必须先经过 Worker，否则没有补安全头的位置：${DOCUMENT_ROUTES.join('、')}`,
  );

  // The binding is what lets the Worker hand a document back to the asset handler, and Wrangler
  // treats it as optional: `wrangler dev` injects one, a deployment does not. A configuration
  // without it therefore passes every local check and then answers every document request with the
  // Worker's own fallback — the whole site goes down while the deploy reports success.
  assert.equal(
    config.assets.binding,
    ASSETS_BINDING,
    `assets.run_worker_first 把页面骨架交给 Worker，assets.binding 必须声明为 ${ASSETS_BINDING}`,
  );
});

test('判断「Worker 是否负责文档」只看文档路由', () => {
  // A boolean routes everything, documents included; the array routes what it lists, so the API
  // pattern alone leaves the skeleton to the asset handler.
  assert.equal(workerServesDocuments(true), true, '全部交给 Worker 时文档也在其中');
  assert.equal(workerServesDocuments([`${API_PREFIX}/*`]), false, '只让 API 走 Worker 时不涉及文档');
  assert.equal(workerServesDocuments([`${API_PREFIX}/*`, '/']), true, '首页在列时文档由 Worker 处理');
  assert.equal(workerServesDocuments([`${API_PREFIX}/*`, '/*.html']), true, '文档在列时由 Worker 处理');
  assert.equal(workerServesDocuments(undefined), false, '未配置时不涉及文档');
  assert.equal(workerServesDocuments(false), false, '显式关掉时不涉及文档');
});

test('服务端代码不会被当作静态资源上传', async () => {
  const patterns = await readPatterns();
  // The asset directory is the repository root, so the Worker sources would be published as files
  // unless they are excluded — and a published server source is a published map of how to attack it.
  assert.ok(patterns.includes('worker'), `${IGNORE_FILE} 必须排除 worker`);
  assert.equal(isExcluded('worker', patterns), true);
  assert.equal(existsSync(join(PROJECT_ROOT, 'worker/index.js')), true, '服务端入口必须真实存在');
});

test('仓库根的每个顶层条目都已经表态', async () => {
  const patterns = await readPatterns();
  const unclassified = [];
  for (const entry of await readdir(PROJECT_ROOT)) {
    if (PUBLISHED_SOURCES.includes(entry)) continue;
    if (!isExcluded(entry, patterns)) unclassified.push(entry);
  }
  // The publish directory is the repository root, so adding a top level file must also decide whether it is published or excluded.
  // Without this assertion, forgetting to decide is the same as publishing it silently.
  assert.deepEqual(
    unclassified,
    [],
    `以下顶层条目既不是发布内容，也没有写进 ${IGNORE_FILE}：${unclassified.join('、')}`,
  );
});

test('排除模式的匹配遵循 gitignore 语义', () => {
  const patterns = ['.env', 'docs', '.wbapp_*.genie', 'node_modules'];
  assert.equal(isExcluded('.env', patterns), true, '精确模式必须命中');
  assert.equal(isExcluded('.env.example', patterns), false, '精确模式不得波及同前缀的条目');
  assert.equal(isExcluded('docs', patterns), true, '目录名必须命中');
  assert.equal(isExcluded('src', patterns), false, '未列出的条目不得被命中');
  assert.equal(isExcluded('.wbapp_1234.genie', patterns), true, '通配模式必须命中');
  assert.equal(isExcluded('.wbapp_1234.genie.bak', patterns), false, '通配模式只匹配一层且必须整段吻合');
});

test('未找到页面自包含，不依赖界面模块', async () => {
  const path = join(PROJECT_ROOT, NOT_FOUND_PAGE);
  const html = await readFile(path, 'utf8');
  // The most common moment this page appears is exactly when the entry script refuses to load at all because of mixed old and new files,
  // so it must not reference anything under src/ui and its styling has to be self contained.
  assert.equal(/<script/i.test(html), false, '未找到页面不得依赖脚本');
  assert.equal(/(?:href|src)="[^"]*src\/ui\//.test(html), false, '未找到页面不得引用界面样式或脚本');
  assert.match(html, /href="\/"/, '未找到页面必须提供回到游戏的入口');
  assert.match(html, /name="viewport"[^>]*width=device-width/, '未找到页面同样要跟随设备宽度');
});
