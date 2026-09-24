/**
 * Cloudflare deployment configuration check.
 *
 * The project is deployed as a Cloudflare application of the "Workers static assets" shape, where
 * one deployment serves the static files and, optionally, server side code as a single unit.
 *
 * A malformed wrangler.jsonc fails the deploy loudly and immediately, but the dangerous failure is
 * silent: the asset directory is the project root, so every top level entry that .assetsignore
 * forgets to exclude is uploaded and becomes publicly readable — the configuration files, the
 * project documents and the credentials among them.
 *
 * This check therefore validates the configuration values, asserts the project has not drifted back
 * into the Pages layout, and walks the project root to confirm that every entry is accounted for:
 * either it is published content, or it is excluded.
 *
 * Usage: node scripts/check-cloudflare.mjs
 */

import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  API_PREFIX,
  ASSETS_BINDING,
  CONFIG_FILE,
  D1_BINDING,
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
} from './cloudflare-config.mjs';
import { PUBLISHED_SOURCES } from './published-content.mjs';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));

/**
 * Run the check.
 *
 * @returns {Promise<void>} Resolves when the report was printed.
 */
async function main() {
  const problems = [];
  const notes = [];

  console.log('== Cloudflare 部署配置检查 ==');
  console.log(`项目根目录：${projectRoot}`);

  // ---- Configuration file ----
  let config = null;
  if (!existsSync(join(projectRoot, CONFIG_FILE))) {
    problems.push(`缺少 ${CONFIG_FILE}，无法确定部署内容`);
  } else {
    try {
      config = parseJsonc(await readFile(join(projectRoot, CONFIG_FILE), 'utf8'));
    } catch (error) {
      problems.push(`${CONFIG_FILE} 无法解析：${error.message}`);
    }
  }

  if (config) {
    if (typeof config.name !== 'string' || config.name === '') {
      problems.push(`${CONFIG_FILE} 缺少合法的 name`);
    } else {
      notes.push(`应用名称：${config.name}`);
    }

    if (typeof config.compatibility_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(config.compatibility_date)) {
      problems.push(`${CONFIG_FILE} 的 compatibility_date 必须是 YYYY-MM-DD`);
    } else {
      notes.push(`运行时兼容日期：${config.compatibility_date}`);
    }

    if (!config.assets || typeof config.assets !== 'object') {
      problems.push(`${CONFIG_FILE} 缺少 assets 配置`);
    } else {
      const assets = config.assets;
      if (typeof assets.directory !== 'string' || assets.directory === '') {
        problems.push(`${CONFIG_FILE} 缺少 assets.directory`);
      } else if (!existsSync(resolve(projectRoot, assets.directory))) {
        problems.push(`assets.directory 指向的目录不存在：${assets.directory}`);
      } else {
        notes.push(`发布目录：${assets.directory}`);
      }
      if (assets.html_handling !== undefined && !HTML_HANDLING.includes(assets.html_handling)) {
        problems.push(`assets.html_handling 取值非法：${assets.html_handling}`);
      }
      if (assets.not_found_handling !== undefined && !NOT_FOUND_HANDLING.includes(assets.not_found_handling)) {
        problems.push(`assets.not_found_handling 取值非法：${assets.not_found_handling}`);
      }
      if (assets.run_worker_first !== undefined
        && typeof assets.run_worker_first !== 'boolean'
        && !Array.isArray(assets.run_worker_first)) {
        problems.push('assets.run_worker_first 只能是布尔值或路由模式数组');
      }
      // The API has to reach the Worker before the asset handler: /api is not a file, and a request
      // that fell through to the asset handler would be answered with the 404 page instead of by the
      // service.
      const first = assets.run_worker_first;
      const apiFirst = first === true || (Array.isArray(first) && first.includes(`${API_PREFIX}/*`));
      if (!apiFirst) {
        problems.push(`assets.run_worker_first 必须让 ${API_PREFIX}/* 先交给 Worker`);
      } else {
        notes.push(`${API_PREFIX}/* 先由 Worker 处理`);
      }
      // The assets binding is the only way the Worker can hand a document back to the asset handler,
      // and the routing above is what makes the Worker responsible for documents in the first place.
      // Wrangler treats the binding as optional and `wrangler dev` injects one anyway, so a
      // configuration missing it runs perfectly on a laptop and fails in production, where the
      // failure is the whole site: every document request ends at the Worker's own fallback.
      if (workerServesDocuments(first) && assets.binding !== ASSETS_BINDING) {
        problems.push(
          `assets.run_worker_first 把页面骨架交给 Worker，assets.binding 必须声明为 ${ASSETS_BINDING}`,
        );
      } else if (workerServesDocuments(first)) {
        notes.push(`页面骨架先由 Worker 处理，资源绑定：${ASSETS_BINDING}`);
      }
      // A 404 page is only served if the file it names is actually there.
      if (assets.not_found_handling === '404-page' && !existsSync(join(projectRoot, NOT_FOUND_PAGE))) {
        problems.push(`assets.not_found_handling 是 404-page，但仓库根缺少 ${NOT_FOUND_PAGE}`);
      }
    }

    // The service entry point is not optional any more: without it the API is answered by the asset
    // handler, which is to say by the 404 page.
    if (config.main === undefined) {
      problems.push(`${CONFIG_FILE} 缺少 main：排行榜服务没有入口`);
    } else if (typeof config.main !== 'string' || !existsSync(resolve(projectRoot, config.main))) {
      problems.push(`${CONFIG_FILE} 的 main 指向的文件不存在：${config.main}`);
    } else {
      notes.push(`服务端入口：${config.main}`);
    }

    // The database binding. The id itself belongs to the Cloudflare account and cannot be invented
    // here, so a missing one is reported as a reminder rather than as a broken configuration: the
    // check runs on every build, and a build that fails until somebody creates a resource would be
    // one nobody trusts.
    const databases = config.d1_databases;
    if (!Array.isArray(databases) || databases.length === 0) {
      problems.push(`${CONFIG_FILE} 缺少 d1_databases：排行榜没有数据库绑定`);
    } else {
      const bound = databases.find((entry) => entry?.binding === D1_BINDING);
      if (!bound) {
        problems.push(`${CONFIG_FILE} 的 d1_databases 必须有一个 binding 为 ${D1_BINDING} 的绑定`);
      } else if (!bound.database_id) {
        notes.push(`待办：D1 绑定 ${D1_BINDING} 还没有 database_id，部署前用 wrangler d1 create 创建并填入`);
      } else {
        notes.push(`D1 绑定：${D1_BINDING} → ${bound.database_name}`);
      }
    }
    if ('pages_build_output_dir' in config) {
      problems.push(`${CONFIG_FILE} 出现 Pages 专属字段 pages_build_output_dir`);
    }
  }

  // ---- Deployment shape ----
  for (const artifact of PAGES_ONLY_ARTIFACTS) {
    if (existsSync(join(projectRoot, artifact))) {
      problems.push(`仓库根存在 Pages 约定的文件或目录：${artifact}`);
    }
  }

  // ---- Published content ----
  for (const source of PUBLISHED_SOURCES) {
    if (!existsSync(join(projectRoot, source))) {
      problems.push(`发布内容不存在：${source}`);
    }
  }

  // ---- Upload exclusion list ----
  if (!existsSync(join(projectRoot, IGNORE_FILE))) {
    problems.push(`缺少 ${IGNORE_FILE}，发布目录就是仓库根，没有它会把文档与凭据一并上传`);
  } else {
    const patterns = readIgnorePatterns(await readFile(join(projectRoot, IGNORE_FILE), 'utf8'));

    for (const entry of MUST_BE_EXCLUDED) {
      if (!patterns.includes(entry)) {
        problems.push(`${IGNORE_FILE} 必须排除 ${entry}`);
      }
    }

    for (const entry of PUBLISHED_SOURCES) {
      if (patterns.includes(entry)) {
        problems.push(`${IGNORE_FILE} 不得排除发布内容 ${entry}`);
      }
    }

    // Every top level entry must be accounted for. A new root entry that nobody classified fails
    // here, which is the only thing standing between "forgot to exclude it" and "published it to
    // the world".
    for (const entry of await readdir(projectRoot)) {
      if (PUBLISHED_SOURCES.includes(entry)) continue;
      if (!isExcluded(entry, patterns)) {
        problems.push(`仓库根的 ${entry} 既不是发布内容，也没有写进 ${IGNORE_FILE}`);
      }
    }

    notes.push(`排除清单：${patterns.length} 条`);
  }

  // ---- Report ----
  for (const note of notes) console.log(note);
  for (const problem of problems) console.error(`错误：${problem}`);
  if (problems.length > 0) {
    console.error(`Cloudflare 部署配置检查未通过：共 ${problems.length} 条问题`);
    process.exitCode = 1;
    return;
  }
  console.log('Cloudflare 部署配置检查通过：配置取值合法，非发布内容全部已排除');
}

await main();
