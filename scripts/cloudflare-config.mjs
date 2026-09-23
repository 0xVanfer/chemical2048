/**
 * Cloudflare deployment configuration facts.
 *
 * The deployment shape, the option values Wrangler accepts, and the parsers for wrangler.jsonc and
 * .assetsignore live here so that the deployment check and the tests cannot drift apart about what
 * the configuration means. They answer different questions — the check asks "is this tree safe to
 * deploy right now", the tests ask "has the committed configuration stopped holding" — but they
 * would be useless to each other if they disagreed about the syntax.
 *
 * Nothing in here reads the disk or decides whether something is a problem; it only says what the
 * configuration says.
 */

/** Wrangler configuration file, relative to the project root. */
export const CONFIG_FILE = 'wrangler.jsonc';

/** Upload exclusion list, relative to the project root. */
export const IGNORE_FILE = '.assetsignore';

/** Path prefix of the leaderboard API. The Worker has to see these before the asset handler. */
export const API_PREFIX = '/api';

/** Environment binding the leaderboard database is read from. */
export const D1_BINDING = 'DB';

/** Database the leaderboard expects to be bound. Named here so the check can say what is missing. */
export const D1_DATABASE = 'chemical2048-leaderboard';

/** Page served for unmatched requests when assets.not_found_handling is "404-page". */
export const NOT_FOUND_PAGE = '404.html';

/** Values Wrangler accepts for assets.html_handling. */
export const HTML_HANDLING = ['auto-trailing-slash', 'force-trailing-slash', 'drop-trailing-slash', 'none'];

/** Values Wrangler accepts for assets.not_found_handling. */
export const NOT_FOUND_HANDLING = ['single-page-application', '404-page', 'none'];

/**
 * Entries that must never be uploaded.
 *
 * Each one is a disclosure rather than a cosmetic mistake: the credentials, the local tool state,
 * the project documents and the development scripts. They are listed by name because the check has
 * to name the specific thing that went missing, not merely count that something did.
 */
export const MUST_BE_EXCLUDED = [
  '.env',
  '.git',
  '.workbuddy',
  CONFIG_FILE,
  'AGENTS.md',
  'docs',
  'specs',
  'tests',
  'scripts',
  'worker',
  'raw-prompts',
  'package.json',
];

/**
 * Files and directories that only exist in a Pages project.
 *
 * The deployment target is the unified Workers shape, not Pages. File based routing and the Pages
 * configuration files have no effect there — they would not fail the deploy, they would just sit
 * in the upload doing nothing, which is exactly why they need an explicit guard.
 */
export const PAGES_ONLY_ARTIFACTS = ['functions', '_routes.json', '_headers', '_redirects', '_worker.js'];

/**
 * Parse a JSONC document.
 *
 * Wrangler accepts comments in wrangler.jsonc but JSON.parse does not. The pattern matches strings
 * and comments in a single pass, so a `//` inside a string survives verbatim instead of being cut
 * away with the rest of the line.
 *
 * @param {string} text File content.
 * @returns {object} Parsed document.
 */
export function parseJsonc(text) {
  const withoutComments = text.replace(
    /"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (match) => (match.startsWith('"') ? match : ''),
  );
  return JSON.parse(withoutComments);
}

/**
 * Read the exclusion patterns of a .assetsignore file.
 *
 * The format follows .gitignore: comments, blank lines, and patterns relative to the asset
 * directory.
 *
 * @param {string} text File content.
 * @returns {string[]} Patterns, with any trailing slash removed.
 */
export function readIgnorePatterns(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => line.replace(/\/+$/, ''));
}

/**
 * Turn one pattern into a regular expression matching a single path level.
 *
 * Only the entries directly under the asset directory are ever classified, so a single level `*`
 * is enough, and a pattern deliberately cannot reach into a subdirectory.
 *
 * @param {string} pattern Pattern such as `.wbapp_*.genie`.
 * @returns {RegExp} Single level matcher.
 */
export function patternToRegExp(pattern) {
  const body = pattern
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]*');
  return new RegExp(`^${body}$`);
}

/**
 * Decide whether a top level entry is excluded by the pattern list.
 *
 * @param {string} entry Entry name, relative to the asset directory.
 * @param {string[]} patterns Patterns from .assetsignore.
 * @returns {boolean} True when the entry would not be uploaded.
 */
export function isExcluded(entry, patterns) {
  return patterns.some((pattern) => (
    pattern.includes('*') ? patternToRegExp(pattern).test(entry) : pattern === entry
  ));
}
