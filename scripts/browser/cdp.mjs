/**
 * DevTools protocol plumbing.
 *
 * The check talks to a real Chromium over the DevTools protocol without any third party dependency:
 * Node's global WebSocket is enough. This module owns everything about that connection — locating a
 * browser, starting it in an isolated temporary environment, and the minimal request/response client.
 *
 * The browser is a standalone `chrome-headless-shell` installed under the tool directory by
 * `scripts/install-headless-browser.sh`, never the developer's desktop Chrome: the shell has no
 * window, no profile of its own to migrate, and no component updater writing into the user
 * directory. A system Chrome install is only used as a fallback when the shell is missing.
 */

import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CHROME_CANDIDATES, SHELL_DIR, waitFor } from './config.mjs';

/**
 * Locate the standalone headless shell.
 *
 * The archive unpacks into a platform named directory (`chrome-headless-shell-mac-arm64`), so the
 * executable is looked up one level down instead of being hard coded per architecture.
 *
 * @returns {string|null} Executable path, or null when the shell is not installed.
 */
export function findHeadlessShell() {
  if (process.env.CHO2048_HEADLESS_SHELL && existsSync(process.env.CHO2048_HEADLESS_SHELL)) {
    return process.env.CHO2048_HEADLESS_SHELL;
  }
  if (!existsSync(SHELL_DIR)) return null;
  try {
    for (const entry of readdirSync(SHELL_DIR)) {
      const candidate = join(SHELL_DIR, entry, 'chrome-headless-shell');
      if (existsSync(candidate)) return candidate;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Resolve the browser to drive.
 *
 * @param {string|null} shell Standalone shell path, when installed.
 * @returns {string|null} Browser executable, or null when none is available.
 */
export function resolveBrowser(shell) {
  return shell ?? CHROME_CANDIDATES.find((candidate) => existsSync(candidate)) ?? null;
}

/**
 * Build the command line for the browser process.
 *
 * @param {object} input Launch input.
 * @param {boolean} input.shell True when the standalone shell is used.
 * @param {number} input.debugPort Remote debugging port.
 * @param {string} input.profileDir Profile directory inside the temporary output directory.
 * @returns {string[]} Arguments.
 */
function browserArgs({ shell, debugPort, profileDir }) {
  return [
    // The standalone headless shell has no window to begin with and does not need `--headless`;
    // a desktop browser must be asked explicitly for the new headless mode.
    ...(shell ? [] : ['--headless=new']),
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-crash-reporter',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-client-side-phishing-detection',
    '--disable-sync',
    '--metrics-recording-only',
    // Component updates, crash reporting and domain reliability reporting are all switched off:
    // the browser exists only for this check and must not write into the developer's home directory.
    '--disable-component-update',
    '--disable-domain-reliability',
    '--disable-breakpad',
    '--no-service-autorun',
    '--no-pings',
    '--disable-default-apps',
    // The check always talks to a server on 127.0.0.1, so a proxy inherited from the environment
    // (CI runners and sandboxes often export HTTP_PROXY) must never be used: through a proxy the
    // local page does not load at all and every pass reports a blank document.
    '--no-proxy-server',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profileDir}`,
    '--window-size=1680,1050',
    'about:blank',
  ];
}

/** Minimal DevTools protocol client built on the global WebSocket. */
export class CdpClient {
  /**
   * @param {string} url WebSocket debugger URL.
   */
  constructor(url) {
    this.socket = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = [];
  }

  /**
   * Open the connection.
   *
   * @returns {Promise<void>} Resolves when connected.
   */
  connect() {
    return new Promise((done, fail) => {
      this.socket.addEventListener('open', () => done());
      this.socket.addEventListener('error', (event) => fail(new Error(`WebSocket 连接失败：${event.message ?? ''}`)));
      this.socket.addEventListener('message', (event) => {
        const message = JSON.parse(event.data);
        if (message.id && this.pending.has(message.id)) {
          const { resolve: resolveCall, reject } = this.pending.get(message.id);
          this.pending.delete(message.id);
          if (message.error) reject(new Error(message.error.message));
          else resolveCall(message.result);
          return;
        }
        for (const listener of this.listeners) listener(message);
      });
    });
  }

  /**
   * Send a protocol command.
   *
   * @param {string} method Method name.
   * @param {object} [params] Method parameters.
   * @returns {Promise<object>} Result.
   */
  send(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolveCall, reject) => {
      this.pending.set(id, { resolve: resolveCall, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  /**
   * Register an event listener.
   *
   * @param {(message: object) => void} listener Listener.
   * @returns {void}
   */
  on(listener) {
    this.listeners.push(listener);
  }

  /** Close the connection. */
  close() {
    this.socket.close();
  }
}

/**
 * Start the browser process.
 *
 * The browser runs with its own HOME and TMPDIR inside the temporary output directory, so the check
 * never reads or writes the developer's browser data, preferences, caches or code signing paths.
 *
 * The process is returned immediately, before the debug port is up, so that the caller can kill it
 * from a `finally` block even when the connection never succeeds.
 *
 * @param {object} input Launch input.
 * @param {string} input.chrome Browser executable.
 * @param {boolean} input.shell True when the executable is the standalone headless shell.
 * @param {number} input.debugPort Remote debugging port.
 * @param {string} input.profileDir Profile directory.
 * @param {string} input.homeDir HOME for the browser process.
 * @param {string} input.tmpDir TMPDIR for the browser process.
 * @returns {import('node:child_process').ChildProcess} Browser process.
 */
export function spawnBrowser({ chrome, shell, debugPort, profileDir, homeDir, tmpDir }) {
  return spawn(chrome, browserArgs({ shell, debugPort, profileDir }), {
    stdio: 'ignore',
    // The browser gets its own HOME and TMPDIR inside the temporary output directory, so the check
    // never reads or writes the developer's browser data, preferences, caches or code signing paths.
    env: { ...process.env, HOME: homeDir, TMPDIR: tmpDir },
  });
}

/**
 * Wait for the debug port and connect to the page target.
 *
 * @param {number} debugPort Remote debugging port.
 * @returns {Promise<CdpClient>} Connected client.
 */
export async function connectToPage(debugPort) {
  await waitFor(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      return response.ok;
    } catch {
      return false;
    }
  }, 20000, '浏览器调试端口就绪');

  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const page = targets.find((target) => target.type === 'page');
  if (!page) throw new Error('没有可用的页面目标');

  const client = new CdpClient(page.webSocketDebuggerUrl);
  await client.connect();
  return client;
}
