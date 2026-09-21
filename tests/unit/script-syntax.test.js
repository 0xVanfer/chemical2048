/**
 * Script syntax test.
 *
 * Everything under `scripts/` is an entry point: a file is run by a shell script or by hand, and
 * nothing imports it. That makes the directory the one place where a syntax error has no other
 * check behind it — `tests/unit/module-link.test.js` loads the sources under `src/` as modules, so
 * a broken import or a redeclared identifier there fails a test, while the same mistake in a script
 * only shows up when somebody happens to run that exact script.
 *
 * That is not hypothetical: `scripts/check-published.mjs` ended up declaring `listPublishedFiles`
 * twice after the published inventory was moved into `published-content.mjs`, and the result was a
 * check that could not start at all. It went unnoticed because a check that exits non-zero is read
 * as "the site has problems", and because the shell wrapper's output was piped, so the pipeline
 * reported the exit status of the pager rather than of Node.
 *
 * Every script is therefore parsed here with `node --check`. Parsing rather than importing is the
 * point: these files have top level side effects, and running them would deploy, serve or delete
 * something. A parse is enough to catch a redeclaration, an unbalanced brace or a stray keyword,
 * which is exactly the class of failure this test exists for.
 */

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);

const PROJECT_ROOT = resolve(new URL('../..', import.meta.url).pathname);

/** Directory whose entry point scripts are parsed. */
const SCRIPT_DIRECTORY = join(PROJECT_ROOT, 'scripts');

/**
 * Recursively collect every module under a directory.
 *
 * @param {string} directory Directory to walk.
 * @returns {Promise<string[]>} Absolute file paths, sorted.
 */
async function listModules(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listModules(full));
    else if (entry.name.endsWith('.mjs')) files.push(full);
  }
  return files.sort();
}

test('每个脚本都能被解析', async () => {
  const files = await listModules(SCRIPT_DIRECTORY);
  assert.ok(files.length > 0, 'scripts/ 下没有找到任何 .mjs 脚本');

  for (const file of files) {
    const name = relative(PROJECT_ROOT, file);
    let failure = null;
    try {
      // The running interpreter parses the file, so this checks the Node the tests run on.
      await run(process.execPath, ['--check', file]);
    } catch (error) {
      failure = error;
    }
    assert.equal(failure, null, `${name} 无法解析：\n${failure?.stderr ?? failure?.message ?? ''}`);
  }
});
