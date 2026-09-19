/**
 * Browser level mechanical test.
 *
 * Drives a real Chromium through the DevTools protocol without any third party dependency:
 * the global WebSocket of Node is enough to talk to the browser. The test loads the game from
 * the configured AI port, plays a handful of moves, opens every panel, records console errors
 * and writes screenshots to a temporary directory.
 *
 * Screenshots are deliberately written outside the repository: the frontend guidelines require
 * that visual inspection artefacts are not kept after the check.
 *
 * Usage: node scripts/browser-check.mjs [--port <port>] [--keep]
 */

import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = fileURLToPath(new URL('.', import.meta.url));
const projectRoot = resolve(scriptDir, '..');
const outputDir = '/tmp/cho2048-browser-check';

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

/**
 * Parse the command line.
 *
 * @returns {{ port: number|null, keep: boolean, debugPort: number }} Arguments.
 */
function parseArgs() {
  const argv = process.argv.slice(2);
  const options = { port: null, keep: false, debugPort: 9333 };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--port') options.port = Number.parseInt(argv[index + 1], 10);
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
async function readAiPort() {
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
async function waitFor(predicate, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`等待超时：${label}`);
}

/** Minimal DevTools protocol client built on the global WebSocket. */
class CdpClient {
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
 * Evaluate an expression in the page and return its value.
 *
 * @param {CdpClient} client Protocol client.
 * @param {string} expression JavaScript expression.
 * @returns {Promise<unknown>} Evaluation result.
 */
async function evaluate(client, expression) {
  const result = await client.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(`页面表达式异常：${result.exceptionDetails.exception?.description ?? '未知错误'}`);
  }
  return result.result.value;
}

/**
 * Press a key through the input domain.
 *
 * @param {CdpClient} client Protocol client.
 * @param {string} key Key name such as "ArrowLeft".
 * @param {number} [code] Virtual key code.
 * @returns {Promise<void>} Resolves after the key was pressed and released.
 */
async function pressKey(client, key, code) {
  const common = { key, code: key, windowsVirtualKeyCode: code ?? 0, nativeVirtualKeyCode: code ?? 0 };
  await client.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...common });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', ...common });
  await new Promise((done) => setTimeout(done, 160));
}

/**
 * Click an element selected by text content.
 *
 * @param {CdpClient} client Protocol client.
 * @param {string} text Button text.
 * @returns {Promise<boolean>} True when a button was clicked.
 */
async function clickButton(client, text) {
  const clicked = await evaluate(client, `
    (() => {
      const button = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === ${JSON.stringify(text)});
      if (!button) return false;
      button.click();
      return true;
    })()
  `);
  await new Promise((done) => setTimeout(done, 420));
  return Boolean(clicked);
}

/**
 * Capture a screenshot.
 *
 * @param {CdpClient} client Protocol client.
 * @param {string} name File name without extension.
 * @returns {Promise<string>} Written file path.
 */
async function screenshot(client, name) {
  const result = await client.send('Page.captureScreenshot', { format: 'png' });
  const file = join(outputDir, `${name}.png`);
  await writeFile(file, Buffer.from(result.data, 'base64'));
  return file;
}

/**
 * Run the browser check.
 *
 * @returns {Promise<void>} Resolves when the check finished.
 */
async function main() {
  const args = parseArgs();
  const port = args.port ?? (await readAiPort());
  const baseUrl = `http://127.0.0.1:${port}/`;
  const chrome = CHROME_CANDIDATES.find((candidate) => existsSync(candidate));
  if (!chrome) throw new Error('找不到可用的 Chromium 内核浏览器');
  if (typeof WebSocket !== 'function') throw new Error('当前 Node 不提供全局 WebSocket，无法连接 DevTools 协议');

  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  const profileDir = join(outputDir, 'profile');
  const browser = spawn(chrome, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--disable-crash-reporter',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `--remote-debugging-port=${args.debugPort}`,
    `--user-data-dir=${profileDir}`,
    '--window-size=1680,1050',
    'about:blank',
  ], { stdio: 'ignore' });

  const problems = [];
  const steps = [];
  let client = null;
  try {
    await waitFor(async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${args.debugPort}/json/version`);
        return response.ok;
      } catch {
        return false;
      }
    }, 20000, '浏览器调试端口就绪');

    const targets = await (await fetch(`http://127.0.0.1:${args.debugPort}/json/list`)).json();
    const page = targets.find((target) => target.type === 'page');
    if (!page) throw new Error('没有可用的页面目标');

    client = new CdpClient(page.webSocketDebuggerUrl);
    await client.connect();
    client.on((message) => {
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        problems.push(`控制台错误：${message.params.args.map((argument) => argument.value ?? argument.description).join(' ')}`);
      }
      if (message.method === 'Runtime.exceptionThrown') {
        problems.push(`未捕获异常：${message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text}`);
      }
    });

    await client.send('Runtime.enable');
    await client.send('Page.enable');
    await client.send('Log.enable');
    await client.send('Page.navigate', { url: baseUrl });

    await waitFor(async () => (await evaluate(client, 'document.querySelectorAll(".tile").length')) > 0, 15000, '棋盘渲染');
    steps.push(`页面已加载并渲染棋盘：${baseUrl}`);
    await screenshot(client, '01-initial');

    const initial = await evaluate(client, `
      (() => {
        const stats = [...document.querySelectorAll('.stat')].map((node) => ({
          label: node.querySelector('.label').textContent,
          value: node.querySelector('.value').textContent,
        }));
        return {
          tiles: document.querySelectorAll('.tile').length,
          cells: document.querySelectorAll('.cell').length,
          stats,
          hash: document.querySelector('.hash-row .hash')?.textContent?.length ?? 0,
          buttons: [...document.querySelectorAll('.toolbar button')].map((node) => node.textContent.trim()),
        };
      })()
    `);
    if (initial.cells === 0) problems.push('棋盘格子没有渲染');
    if (initial.hash < 20) problems.push(`顶部配置 ID 显示异常：${initial.hash}`);
    steps.push(`初始：方块 ${initial.tiles} 个，格子 ${initial.cells} 个，配置 ID 缩略显示 ${initial.hash} 字符`);
    steps.push(`工具栏按钮：${initial.buttons.join('、')}`);

    // 键盘滑动：连续四次方向键必须让步数增加
    const readStep = async () => {
      const value = await evaluate(client, `
        (() => {
          const stat = [...document.querySelectorAll('.stat')].find((node) => node.querySelector('.label').textContent === '步数');
          return stat ? Number.parseInt(stat.querySelector('.value').textContent.replace(/[^0-9]/g, ''), 10) : -1;
        })()
      `);
      return value;
    };
    const stepBefore = await readStep();
    for (const [key, code] of [['ArrowLeft', 37], ['ArrowDown', 40], ['ArrowRight', 39], ['ArrowUp', 38]]) {
      await pressKey(client, key, code);
    }
    const stepAfter = await readStep();
    if (stepAfter <= stepBefore) problems.push(`方向键滑动没有推进步数：${stepBefore} → ${stepAfter}`);
    steps.push(`方向键滑动：步数 ${stepBefore} → ${stepAfter}`);
    await screenshot(client, '02-after-moves');

    // 撤销按钮
    await clickButton(client, '撤销');
    const stepUndo = await readStep();
    if (stepUndo >= stepAfter) problems.push(`撤销按钮没有回退步数：${stepAfter} → ${stepUndo}`);
    steps.push(`撤销：步数 ${stepAfter} → ${stepUndo}`);

    // 依次打开各面板
    const panels = [
      ['调试面板', '03-debug', '配置 ID'],
      ['物质库', '04-substances', '物质库编辑器'],
      ['反应表', '05-reactions', '反应表编辑器'],
      ['UGC', '06-ugc', 'UGC 编辑器'],
      ['导入导出', '07-io', '导入与导出配置'],
      ['默认配置', '08-presets', '默认配置与本地预设'],
    ];
    for (const [button, fileName, expected] of panels) {
      const clicked = await clickButton(client, button);
      if (!clicked) {
        problems.push(`找不到工具栏按钮：${button}`);
        continue;
      }
      await waitFor(async () => (await evaluate(client, '!!document.querySelector(".modal")')), 8000, `${button} 面板打开`);
      const content = await evaluate(client, 'document.querySelector(".modal")?.innerText?.slice(0, 400) ?? ""');
      if (!content.includes(expected)) problems.push(`${button} 面板内容异常，未包含「${expected}」`);
      const rows = await evaluate(client, 'document.querySelectorAll(".modal table.grid tbody tr").length');
      steps.push(`${button} 面板：表格 ${rows} 行`);
      await screenshot(client, fileName);
      await evaluate(client, 'document.querySelector(".modal .close")?.click(); true');
      await new Promise((done) => setTimeout(done, 260));
    }

    // 移动端/宽屏适配抽查：窄窗口下棋盘不应溢出
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 820,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await new Promise((done) => setTimeout(done, 320));
    const layout = await evaluate(client, `
      (() => {
        const board = document.querySelector('.board').getBoundingClientRect();
        const shell = document.querySelector('.board-shell').getBoundingClientRect();
        return { board: { w: Math.round(board.width), h: Math.round(board.height) }, shell: { w: Math.round(shell.width), h: Math.round(shell.height) } };
      })()
    `);
    if (layout.board.h > layout.shell.h + 2 || layout.board.w > layout.shell.w + 2) {
      problems.push(`棋盘溢出容器：棋盘 ${JSON.stringify(layout.board)} 容器 ${JSON.stringify(layout.shell)}`);
    }
    steps.push(`宽屏适配：棋盘 ${layout.board.w}×${layout.board.h}，容器 ${layout.shell.w}×${layout.shell.h}`);
    await screenshot(client, '09-responsive');
    await client.send('Emulation.clearDeviceMetricsOverride');

    const report = {
      url: baseUrl,
      steps,
      problems,
      screenshots: outputDir,
    };
    await writeFile(join(outputDir, 'report.json'), JSON.stringify(report, null, 2));
    console.log('== 浏览器机械测试 ==');
    for (const step of steps) console.log(`· ${step}`);
    if (problems.length === 0) {
      console.log('浏览器机械测试通过，没有发现问题');
      console.log(`截图与报告：${outputDir}`);
    } else {
      console.log('发现问题：');
      for (const problem of problems) console.log(`× ${problem}`);
      process.exitCode = 1;
    }
  } finally {
    client?.close();
    browser.kill('SIGKILL');
    if (!args.keep) await rm(profileDir, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  console.error('浏览器机械测试无法完成：', error instanceof Error ? error.message : error);
  if (error instanceof Error) console.error(error.stack);
  process.exitCode = 1;
}
