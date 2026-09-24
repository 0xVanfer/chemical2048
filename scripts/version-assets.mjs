/**
 * Rewrite the version query strings of every local reference.
 *
 * Each reference is written as `?v=<digest of the file it points at>`, so the value cannot fall
 * behind the content the way a hand written date does. Run this after editing any source file and
 * before publishing; `bash scripts/version-assets.sh --check` reports what a run would change
 * without touching anything, which is also how `tests/unit/asset-version.test.js` fails when a
 * reference has been left behind.
 *
 * The digest of a file depends on the digests it cites, so the plan walks the graph from the leaves
 * up. A cycle would make that walk impossible, which is reported rather than papered over: the
 * module graph of a browser cannot have one either, so a cycle here means two modules that cannot
 * both be loaded correctly anyway.
 */

import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { planVersions } from './asset-versions.mjs';

/** Project root, derived from this file's location. */
const ROOT = resolve(new URL('..', import.meta.url).pathname);

/**
 * Report what a rewrite would change, without writing anything.
 *
 * @returns {Promise<number>} Exit code.
 */
async function check() {
  const { plans, mismatches, cycles } = await planVersions(ROOT);
  const stale = plans.filter((item) => item.changed);
  for (const cycle of cycles) {
    console.log(`引用成环：${cycle.join(' → ')}`);
  }
  for (const mismatch of mismatches) {
    console.log(`${mismatch.file}：${mismatch.raw} → ${mismatch.expected}`);
  }
  if (cycles.length > 0 || stale.length > 0) {
    console.log(`共 ${mismatches.length} 条引用需要重写，涉及 ${stale.length} 个文件；运行 bash scripts/version-assets.sh 修复`);
    return 1;
  }
  console.log(`版本串全部与内容一致（检查了 ${plans.length} 个文件）`);
  return 0;
}

/**
 * Apply the version plan.
 *
 * @returns {Promise<number>} Exit code.
 */
async function apply() {
  const { plans, mismatches, cycles } = await planVersions(ROOT);
  for (const cycle of cycles) {
    console.log(`引用成环，无法计算摘要：${cycle.join(' → ')}`);
  }
  if (cycles.length > 0) return 1;
  const stale = plans.filter((item) => item.changed);
  for (const item of stale) await writeFile(item.file, item.after, 'utf8');
  if (stale.length === 0) {
    console.log(`版本串全部与内容一致（检查了 ${plans.length} 个文件）`);
    return 0;
  }
  for (const item of stale) console.log(`重写 ${item.relative}（${item.digest}）`);
  console.log(`共重写 ${stale.length} 个文件里的 ${mismatches.length} 条引用`);
  return 0;
}

process.exitCode = process.argv.includes('--check') ? await check() : await apply();
