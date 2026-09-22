/**
 * Shared configuration for the browser check.
 *
 * Everything that describes *what* is checked lives here: the viewports, the minimum sizes, the
 * settings sections and the command line. Keeping it separate from the driving code means the
 * thresholds can be read and adjusted without touching the protocol plumbing.
 */

import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root, derived from this file's own location. */
export const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)), '..');

/**
 * Where screenshots and the report are written.
 *
 * Deliberately outside the repository: the frontend guidelines require that visual inspection
 * artefacts are not kept after the check.
 */
export const outputDir = '/tmp/cho2048-browser-check';

/** Directory that `scripts/install-headless-browser.sh` installs the standalone shell into. */
export const SHELL_DIR = join(homedir(), '.workbuddy', 'tools', 'chrome-headless-shell');

/** Desktop browsers used only when the standalone shell is not installed. */
export const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

/** Viewports every build has to survive, narrowest first. */
export const VIEWPORTS = Object.freeze([
  { name: 'phone-small', width: 320, height: 568, mobile: true },
  { name: 'phone-portrait', width: 390, height: 844, mobile: true },
  { name: 'phone-landscape-small', width: 568, height: 320, mobile: true },
  { name: 'phone-landscape', width: 844, height: 390, mobile: true },
  { name: 'tablet', width: 768, height: 1024, mobile: true },
  { name: 'desktop', width: 1680, height: 1050, mobile: false },
]);

/** Minimum cell size demanded per viewport class, in pixels. */
export const MIN_CELL = Object.freeze({ mobile: 44, desktop: 40 });

/** Minimum touch target demanded on a phone, in pixels. */
export const MIN_TAP = 44;

/**
 * Settings sections and a phrase each is expected to show inside its own body.
 *
 * The phrase has to come from the panel the section opens, not from the line that describes the
 * section: that description is drawn in the application bar, which is not part of the settings view,
 * so a phrase taken from it would pass even when the section rendered nothing at all.
 */
export const SECTIONS = Object.freeze([
  ['小课堂', '糖类家族'],
  ['默认配置与预设', '内置预设'],
  ['导入与导出', '导入配置'],
  ['物质库', '物质'],
  ['UGC 内容', '自定义物质'],
  ['调试面板', '三进制位数'],
]);

/** The phone viewport the interaction checks run at. */
export const PHONE_VIEWPORT = Object.freeze({ width: 390, height: 844, mobile: true });

/** The landscape phone viewport used by the rotation check. */
export const PHONE_LANDSCAPE = Object.freeze({ width: 844, height: 390, mobile: true });

/** The desktop viewport used by the settings table check. */
export const DESKTOP_VIEWPORT = Object.freeze({ width: 1680, height: 1050, mobile: false });

/**
 * Parse the command line.
 *
 * @returns {{ port: number|null, url: string|null, keep: boolean, debugPort: number }} Arguments.
 */
export function parseArgs() {
  const argv = process.argv.slice(2);
  const options = { port: null, url: null, keep: false, debugPort: 9333 };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--port') options.port = Number.parseInt(argv[index + 1], 10);
    else if (argv[index] === '--url') options.url = argv[index + 1];
    else if (argv[index] === '--debug-port') options.debugPort = Number.parseInt(argv[index + 1], 10);
    else if (argv[index] === '--keep') options.keep = true;
  }
  return options;
}

/**
 * Read the frontend AI port from .env.
 *
 * @returns {Promise<number>} Port number.
 */
export async function readAiPort() {
  const text = await readFile(join(projectRoot, '.env'), 'utf8');
  const match = text.match(/^FRONTEND_PORT_AI=(\d+)$/m);
  if (!match) throw new Error('.env 中缺少 FRONTEND_PORT_AI');
  return Number.parseInt(match[1], 10);
}

/**
 * Wait until a predicate holds.
 *
 * @param {() => Promise<boolean>} predicate Condition.
 * @param {number} timeoutMs Timeout in milliseconds.
 * @param {string} label Description used in the error message.
 * @returns {Promise<void>} Resolves when the condition holds.
 */
export async function waitFor(predicate, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`等待超时：${label}`);
}
