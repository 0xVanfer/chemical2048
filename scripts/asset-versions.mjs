/**
 * Asset version query strings.
 *
 * Every local module reference carries a `?v=<digest>` query string whose value is the digest of the
 * content of the file it points at. The string is what changes the cache key of a URL, which is what
 * keeps a replica of a published site from pairing a new entry point with an old module: the kind of
 * mixed old and new files that makes a browser refuse the whole module graph and show a blank page.
 *
 * Deriving the value from the content instead of a hand written date is the point of this module.
 * A hand written version number is only correct while somebody remembers to bump every reference
 * after every edit, and the repository shows what happens when that memory fails: five references
 * were left behind by a single commit, and two modules ended up loaded twice under two different
 * URLs. A digest cannot be behind, and it makes the same file always cite the same URL — which is
 * also what stops a module from being instantiated twice.
 *
 * The graph is a DAG in this project, so the plan is a post-order walk: a file is rewritten after
 * everything it points at has been digested. The script and the tests both call in here, so there is
 * one implementation of "what the version of this file is" rather than two that can drift.
 */

import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';

/** Query parameter that carries the digest. */
export const VERSION_PARAM = 'v';

/** Characters of the digest used in the query string. */
export const DIGEST_LENGTH = 10;

/** Page skeleton, relative to the project root. It is a referencing file, not a referenced one. */
export const ENTRY_PAGE = 'index.html';

/** Directory holding the published sources, relative to the project root. */
export const SOURCE_DIR = 'src';

/** Extensions that are walked under the source directory. */
const SOURCE_EXTENSIONS = ['.js', '.css'];

/** Files that may be rewritten, and the extensions each one accepts. */
const REFERENCING_EXTENSIONS = ['.js', '.html', '.css'];

/**
 * Compute the digest of a file's content.
 *
 * @param {string} content File content.
 * @returns {string} Lowercase hexadecimal digest, `DIGEST_LENGTH` characters long.
 */
export function digestOf(content) {
  return createHash('sha256').update(content, 'utf8').digest('hex').slice(0, DIGEST_LENGTH);
}

/**
 * Split a specifier into its path and its version value.
 *
 * @param {string} specifier Specifier as written in the source.
 * @returns {{path: string, version: string|null}} Path without any query string, and the version value.
 */
export function splitSpecifier(specifier) {
  const index = specifier.indexOf('?');
  if (index < 0) return { path: specifier, version: null };
  const query = new URLSearchParams(specifier.slice(index + 1));
  return { path: specifier.slice(0, index), version: query.get(VERSION_PARAM) };
}

/**
 * List every file the version plan covers, in a stable order.
 *
 * The entry page is included because it cites the stylesheet and the entry script; the sources below
 * are included because they cite each other. Nothing else in the repository is published as a
 * referencing document, so nothing else needs a plan.
 *
 * @param {string} root Project root.
 * @returns {Promise<string[]>} Absolute file paths.
 */
export async function collectReferencingFiles(root) {
  const walk = async (directory) => {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) files.push(...await walk(full));
      else if (SOURCE_EXTENSIONS.includes(extname(entry.name))) files.push(full);
    }
    return files;
  };
  const sources = await walk(join(root, SOURCE_DIR));
  return [join(root, ENTRY_PAGE), ...sources.sort()];
}

/**
 * Extract every local reference of a file.
 *
 * Only relative specifiers are returned: a bare specifier is a package and is not published, and an
 * absolute URL is somebody else's file. Both are reported by other checks, not by this one.
 *
 * @param {string} content File content.
 * @param {string} file Absolute path of the file the content belongs to.
 * @returns {Array<{raw: string, path: string, target: string|null}>} References, in source order.
 */
export function referencesOf(content, file) {
  const patterns = file.endsWith('.html')
    ? [/(?:src|href)=["']([^"']+)["']/g]
    : [/(?:from|import)\s*\(?\s*["']([^"']+)["']/g];
  const seen = new Set();
  const references = [];
  for (const pattern of patterns) {
    for (const match of content.matchAll(pattern)) {
      const raw = match[1];
      if (!raw.startsWith('.')) continue;
      const { path } = splitSpecifier(raw);
      if (seen.has(raw)) continue;
      seen.add(raw);
      const target = resolve(dirname(file), path);
      references.push({ raw, path, target });
    }
  }
  return references;
}

/**
 * Replace one specifier with its versioned form, keeping the quoting it was written with.
 *
 * The replacement is anchored on the quotes around the specifier rather than on the statement that
 * contains it, so every form the project uses is covered by one rule: a static import, a re-export,
 * a dynamic import, and a `src` or `href` attribute in the page skeleton.
 *
 * @param {string} content File content.
 * @param {string} raw Specifier as written.
 * @param {string} next Specifier to write.
 * @returns {string} Content with every occurrence of the specifier rewritten.
 */
export function replaceSpecifier(content, raw, next) {
  const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return content.replace(new RegExp(`(["'])${escaped}\\1`, 'g'), (match, quote) => `${quote}${next}${quote}`);
}

/**
 * Order the files of the graph so that a file is planned after everything it points at.
 *
 * @param {Map<string, Array<{target: string|null}>>} graph Reference graph.
 * @returns {{order: string[], cycles: string[][]}} Post-order and the reference cycles found.
 */
function postOrder(graph) {
  const state = new Map();
  const order = [];
  const cycles = [];

  /** Depth first walk that records children before their parent. */
  const visit = (file, trail) => {
    const seen = state.get(file) ?? 0;
    if (seen === 2) return;
    if (seen === 1) {
      cycles.push([...trail.slice(trail.indexOf(file)), file]);
      return;
    }
    state.set(file, 1);
    for (const reference of graph.get(file) ?? []) {
      if (reference.target && graph.has(reference.target)) visit(reference.target, [...trail, file]);
    }
    state.set(file, 2);
    order.push(file);
  };

  for (const file of graph.keys()) visit(file, []);
  return { order, cycles };
}

/**
 * Plan the version of every referencing file.
 *
 * @param {string} root Project root.
 * @returns {Promise<{
 *   plans: Array<{file: string, relative: string, before: string, after: string, changed: boolean, digest: string}>,
 *   mismatches: Array<{file: string, raw: string, expected: string}>,
 *   cycles: string[][]
 * }>} Plan.
 */
export async function planVersions(root) {
  const files = await collectReferencingFiles(root);
  const contents = new Map();
  for (const file of files) contents.set(file, await readFile(file, 'utf8'));

  const graph = new Map();
  const mismatches = [];
  for (const file of files) {
    // A reference to a file that is not published (or not present yet) is another check's problem;
    // leaving it out of the graph keeps this plan from inventing a version for something it cannot read.
    graph.set(file, referencesOf(contents.get(file), file)
      .filter((reference) => reference.target && contents.has(reference.target)));
  }

  const { order, cycles } = postOrder(graph);
  const digest = new Map();
  const plans = [];
  for (const file of order) {
    const before = contents.get(file);
    let after = before;
    for (const reference of graph.get(file) ?? []) {
      if (!digest.has(reference.target)) continue;
      const expected = `${reference.path}?${VERSION_PARAM}=${digest.get(reference.target)}`;
      after = replaceSpecifier(after, reference.raw, expected);
      // Every reference that is not already the digest of its target is reported: one that carries
      // no version at all and one left on an older value are the same defect, and both are what the
      // script exists to remove.
      if (reference.raw !== expected) {
        mismatches.push({ file: relative(root, file), raw: reference.raw, expected });
      }
    }
    const value = digestOf(after);
    digest.set(file, value);
    plans.push({
      file,
      relative: relative(root, file),
      before,
      after,
      changed: after !== before,
      digest: value,
    });
  }
  return { plans, mismatches, cycles };
}

/**
 * Report every version string that a write would have to change.
 *
 * A clean plan means the committed files already cite the digest of what they point at, which is the
 * state the tests require and the script enforces.
 *
 * @param {string} root Project root.
 * @returns {Promise<{problems: string[], plan: object}>} Human readable problems and the full plan.
 */
export async function verifyVersions(root) {
  const plan = await planVersions(root);
  const problems = [];
  for (const cycle of plan.cycles) {
    problems.push(`引用成环，版本摘要无法收敛：${cycle.join(' → ')}`);
  }
  const reported = new Set(plan.mismatches.map((mismatch) => mismatch.file));
  for (const mismatch of plan.mismatches) {
    problems.push(`${mismatch.file} 里的 ${mismatch.raw} 不是目标内容的摘要，应为 ${mismatch.expected}`);
  }
  for (const item of plan.plans) {
    if (!item.changed || reported.has(item.relative)) continue;
    // A file that would change without a reference to point at means the plan rewrote something the
    // reference parser does not describe. Failing is the useful answer: silently writing it would
    // hide a reference form that the check cannot see.
    problems.push(`${item.relative} 的内容会被重写，但没有定位到对应的引用`);
  }
  return { problems, plan };
}

/** Extensions the plan is allowed to rewrite, exported for the tests. */
export const REWRITABLE_EXTENSIONS = REFERENCING_EXTENSIONS;
