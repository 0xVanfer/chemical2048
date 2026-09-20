/**
 * Browser level mechanical test.
 *
 * Drives a real Chromium through the DevTools protocol without any third party dependency: the
 * global WebSocket of Node is enough to talk to the browser. The test loads the game from the
 * configured AI port and checks what this interface is required to guarantee, at every viewport
 * from a small phone to a wide desktop:
 *
 * 1. the board is fully visible — inside the viewport, nothing drawn on top of it, cells large
 *    enough to read, and no translucent layer covering it;
 * 2. a round stays quiet — nothing is announced while playing, and a tile shows its remaining
 *    countdown steps instead of an atom count;
 * 3. settings are a separate page — the board is not displayed at all while settings are open,
 *    the game controls never open a configuration surface, and the settings tables stay readable.
 *
 * It then plays the round with a real touch swipe, because a phone player cannot be expected to
 * find a keyboard.
 *
 * The browser is a standalone `chrome-headless-shell` installed under the tool directory by
 * `scripts/install-headless-browser.sh`, never the developer's desktop Chrome: the shell has no
 * window, no profile of its own to migrate, and no component updater writing into the user
 * directory. A system Chrome install is only used as a fallback when the shell is missing.
 *
 * Screenshots are deliberately written outside the repository: the frontend guidelines require
 * that visual inspection artefacts are not kept after the check.
 *
 * Usage: node scripts/browser-check.mjs [--port <port>] [--keep]
 */

import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = fileURLToPath(new URL('.', import.meta.url));
const projectRoot = resolve(scriptDir, '..');
const outputDir = '/tmp/cho2048-browser-check';

/** Directory that `scripts/install-headless-browser.sh` installs the standalone shell into. */
const SHELL_DIR = join(homedir(), '.workbuddy', 'tools', 'chrome-headless-shell');

/** Desktop browsers used only when the standalone shell is not installed. */
const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

/**
 * Locate the standalone headless shell.
 *
 * The archive unpacks into a platform named directory (`chrome-headless-shell-mac-arm64`), so the
 * executable is looked up one level down instead of being hard coded per architecture.
 *
 * @returns {string|null} Executable path, or null when the shell is not installed.
 */
function findHeadlessShell() {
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

/** Viewports every build has to survive, narrowest first. */
const VIEWPORTS = Object.freeze([
  { name: 'phone-small', width: 320, height: 568, mobile: true },
  { name: 'phone-portrait', width: 390, height: 844, mobile: true },
  { name: 'phone-landscape-small', width: 568, height: 320, mobile: true },
  { name: 'phone-landscape', width: 844, height: 390, mobile: true },
  { name: 'tablet', width: 768, height: 1024, mobile: true },
  { name: 'desktop', width: 1680, height: 1050, mobile: false },
]);

/** Minimum cell size demanded per viewport class, in pixels. */
const MIN_CELL = Object.freeze({ mobile: 44, desktop: 40 });

/** Minimum touch target demanded on a phone, in pixels. */
const MIN_TAP = 44;

/** Settings sections and a phrase each is expected to show. */
const SECTIONS = Object.freeze([
  ['小课堂', '糖类家族'],
  ['默认配置与预设', '内置预设'],
  ['导入与导出', '导入配置'],
  ['物质库', '物质'],
  ['反应表', '规则总数'],
  ['UGC 内容', '新物质'],
  ['调试面板', '三进制位数'],
]);

/**
 * Parse the command line.
 *
 * @returns {{ port: number|null, url: string|null, keep: boolean, debugPort: number }} Arguments.
 */
function parseArgs() {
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
    await new Promise((done) => setTimeout(done, 200));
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
      const button = [...document.querySelectorAll('button')]
        .find((node) => node.textContent.trim() === ${JSON.stringify(text)});
      if (!button) return false;
      button.click();
      return true;
    })()
  `);
  await new Promise((done) => setTimeout(done, 320));
  return Boolean(clicked);
}

/**
 * Click a settings card by its title.
 *
 * A card contains a title and a summary, so its text content is never equal to the title; the
 * click has to look at the title element inside the card.
 *
 * @param {CdpClient} client Protocol client.
 * @param {string} name Card title.
 * @returns {Promise<boolean>} True when a card was clicked.
 */
async function clickSettingsCard(client, name) {
  const clicked = await evaluate(client, `
    (() => {
      const card = [...document.querySelectorAll('.settings-card')]
        .find((node) => node.querySelector('.name')?.textContent.trim() === ${JSON.stringify(name)});
      if (!card) return false;
      card.click();
      return true;
    })()
  `);
  await new Promise((done) => setTimeout(done, 320));
  return Boolean(clicked);
}

/**
 * Drag from one point to another with real touch events.
 *
 * @param {CdpClient} client Protocol client.
 * @param {{x: number, y: number}} from Start point.
 * @param {{x: number, y: number}} to End point.
 * @returns {Promise<void>} Resolves after the gesture.
 */
async function touchSwipe(client, from, to) {
  const point = (x, y) => [{ x, y, radiusX: 12, radiusY: 12, force: 1 }];
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from.x, from.y) });
  for (let step = 1; step <= 5; step += 1) {
    const ratio = step / 5;
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: point(
        Math.round(from.x + (to.x - from.x) * ratio),
        Math.round(from.y + (to.y - from.y) * ratio),
      ),
    });
    await new Promise((done) => setTimeout(done, 16));
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await new Promise((done) => setTimeout(done, 240));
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
 * Read the step counter from the page.
 *
 * @param {CdpClient} client Protocol client.
 * @returns {Promise<number>} Step count, or -1 when unavailable.
 */
async function readStep(client) {
  return evaluate(client, `
    (() => {
      const stat = [...document.querySelectorAll('#hud .stat')]
        .find((node) => node.querySelector('.label')?.textContent === '步数');
      return stat ? Number.parseInt(stat.querySelector('.value').textContent.replace(/[^0-9]/g, ''), 10) : -1;
    })()
  `);
}

/**
 * Probe the rendered layout: visibility of the board, what is on top of it, sizes and overflow.
 *
 * @param {CdpClient} client Protocol client.
 * @returns {Promise<object>} Layout probe.
 */
async function probeLayout(client) {
  return evaluate(client, `
    (() => {
      const box = (node) => {
        const rect = node.getBoundingClientRect();
        return {
          x: Math.round(rect.x), y: Math.round(rect.y),
          w: Math.round(rect.width), h: Math.round(rect.height),
          right: Math.round(rect.right), bottom: Math.round(rect.bottom),
          display: getComputedStyle(node).display,
        };
      };
      const board = document.querySelector('.board');
      const shell = document.querySelector('.board-shell');
      const tiles = [...document.querySelectorAll('.tile')];
      const boardBox = box(board);
      const centre = { x: Math.round(boardBox.x + boardBox.w / 2), y: Math.round(boardBox.y + boardBox.h / 2) };
      const atCentre = document.elementFromPoint(centre.x, centre.y);
      // 棋盘中心命中的元素如果是棋盘自身或它的子元素，说明棋盘没有被任何浮层压住。
      const covered = !(atCentre && (atCentre === board || atCentre.closest?.('.board')));
      // 方块是否真的可见：拿第一个方块的中心点做命中测试，命中的必须是这个方块本身。
      const firstTile = tiles[0] ?? null;
      let tileHit = null;
      let tileVisible = false;
      if (firstTile) {
        const tileBox = firstTile.getBoundingClientRect();
        tileHit = document.elementFromPoint(
          Math.round(tileBox.x + tileBox.width / 2),
          Math.round(tileBox.y + tileBox.height / 2),
        );
        tileVisible = Boolean(tileHit && tileHit.closest('.tile') === firstTile);
      }
      const banner = document.querySelector('.banner');
      const buttons = [...document.querySelectorAll('button')]
        .filter((node) => node.offsetParent !== null)
        .map((node) => ({ text: node.textContent.trim().slice(0, 6), ...box(node) }));
      return {
        viewport: { w: innerWidth, h: innerHeight },
        document: {
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
        },
        playHidden: document.getElementById('view-play').hidden,
        settingsHidden: document.getElementById('settings-root').hidden,
        board: boardBox,
        shell: box(shell),
        cell: Number.parseFloat(getComputedStyle(board).getPropertyValue('--cell')) || 0,
        gap: Number.parseFloat(getComputedStyle(board).getPropertyValue('--gap')) || 0,
        cells: document.querySelectorAll('.cell').length,
        tiles: tiles.length,
        tileOpacity: tiles[0] ? getComputedStyle(tiles[0]).opacity : null,
        tileFontSize: tiles[0] ? getComputedStyle(tiles[0].querySelector('.formula')).fontSize : null,
        tileText: tiles.map((node) => node.innerText.replace(/\\s+/g, ' ').trim()),
        tileMeta: tiles.map((node) => node.querySelector('.meta')?.textContent.trim() ?? null),
        covered,
        topAtCentre: atCentre ? (atCentre.className || atCentre.tagName) : null,
        tileVisible,
        tileHit: tileHit ? (tileHit.className || tileHit.tagName) : null,
        pointerCoarse: matchMedia('(pointer: coarse)').matches,
        statLabels: [...document.querySelectorAll('.hud .stat')]
          .filter((node) => node.offsetParent !== null)
          .map((node) => node.querySelector('.label')?.textContent.trim() ?? ''),
        overlays: document.querySelectorAll('.board-overlay').length,
        bannerPresent: Boolean(banner),
        toasts: document.querySelectorAll('.toast').length,
        smallButtons: buttons.filter((node) => node.w < ${MIN_TAP} || node.h < ${MIN_TAP})
          .map((node) => \`\${node.text} \${node.w}×\${node.h}\`),
        buttons: buttons.length,
      };
    })()
  `);
}

/**
 * Apply a viewport override and wait until the board has re-laid out for it.
 *
 * The board recomputes its cell size from the stage box, and the stage box only changes once the
 * new metrics are applied and a frame has been produced. Measuring straight after the override
 * therefore reads the size that belonged to the previous viewport, which shows up as a board that
 * overflows on the smallest one. This waits for two consecutive identical readings that already
 * fit the viewport, and gives up after a timeout so a genuinely broken layout still fails the
 * check instead of being hidden by the wait.
 *
 * @param {CdpClient} client Protocol client.
 * @param {{width: number, height: number, mobile: boolean}} viewport Viewport to apply.
 * @returns {Promise<boolean>} True when the layout settled inside the viewport.
 */
async function settleViewport(client, viewport) {
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: viewport.mobile ? 3 : 1,
    mobile: viewport.mobile,
  });
  const read = () => evaluate(client, `
    (() => {
      const board = document.querySelector('.board');
      if (!board) return null;
      const rect = board.getBoundingClientRect();
      return {
        cell: Number.parseFloat(getComputedStyle(board).getPropertyValue('--cell')) || 0,
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        vw: innerWidth,
        vh: innerHeight,
      };
    })()
  `);
  let previous = null;
  const started = Date.now();
  while (Date.now() - started < 6000) {
    const now = await read();
    if (!now) {
      await new Promise((done) => setTimeout(done, 120));
      continue;
    }
    const stable = previous !== null
      && previous.cell === now.cell && previous.w === now.w && previous.h === now.h;
    const fits = now.w <= now.vw + 1 && now.h <= now.vh + 1;
    if (stable && fits && now.cell > 0) return true;
    previous = now;
    await new Promise((done) => setTimeout(done, 120));
  }
  return false;
}

/**
 * Run the browser check.
 *
 * @returns {Promise<void>} Resolves when the check finished.
 */
async function main() {
  const args = parseArgs();
  // --url lets the same check run against a published site, which is the only way to verify the
  // remote runtime rather than the local files.
  const port = args.url ? null : (args.port ?? (await readAiPort()));
  const baseUrl = args.url ?? `http://127.0.0.1:${port}/`;
  const shell = findHeadlessShell();
  const chrome = shell ?? CHROME_CANDIDATES.find((candidate) => existsSync(candidate));
  if (!chrome) {
    throw new Error('找不到可用的无头浏览器：先运行 scripts/install-headless-browser.sh 安装独立 headless shell');
  }
  if (typeof WebSocket !== 'function') throw new Error('当前 Node 不提供全局 WebSocket，无法连接 DevTools 协议');

  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  const profileDir = join(outputDir, 'profile');
  const homeDir = join(outputDir, 'home');
  const tmpDir = join(outputDir, 'tmp');
  await mkdir(homeDir, { recursive: true });
  await mkdir(tmpDir, { recursive: true });
  // 独立 headless shell 天生无窗口，不需要 `--headless`；桌面浏览器则必须显式要求新版无头模式。
  const browserArgs = [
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
    // 关闭组件的自动更新、崩溃上报与域名可靠性上报：浏览器只做本次检查，不应写开发者的个人目录。
    '--disable-component-update',
    '--disable-domain-reliability',
    '--disable-breakpad',
    '--no-service-autorun',
    '--no-pings',
    '--disable-default-apps',
    `--remote-debugging-port=${args.debugPort}`,
    `--user-data-dir=${profileDir}`,
    '--window-size=1680,1050',
    'about:blank',
  ];
  const browser = spawn(chrome, browserArgs, {
    stdio: 'ignore',
    // 浏览器只在临时目录下使用自己的 HOME 与 TMPDIR，检查过程不会读写开发者本机的浏览器数据，
    // 也不需要访问系统级的偏好、缓存与签名校验路径。
    env: { ...process.env, HOME: homeDir, TMPDIR: tmpDir },
  });
  const browserKind = shell ? '独立 headless shell' : '桌面浏览器（无头模式）';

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
    await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await client.send('Page.navigate', { url: baseUrl });

    await waitFor(async () => (await evaluate(client, 'document.querySelectorAll(".tile").length')) > 0, 15000, '棋盘渲染');
    steps.push(`页面已加载并渲染棋盘：${baseUrl}`);

    // ---------- 每个视口都必须满足的硬性要求 ----------
    for (const viewport of VIEWPORTS) {
      const settled = await settleViewport(client, viewport);
      const label = `${viewport.name} ${viewport.width}×${viewport.height}`;
      if (!settled) problems.push(`${label}：棋盘在 6 秒内没有按新视口重新计算尺寸`);
      const layout = await probeLayout(client);

      if (layout.playHidden) problems.push(`${label}：游戏视图没有显示`);
      if (layout.cells < 16) problems.push(`${label}：棋盘格子只有 ${layout.cells} 个`);
      if (layout.overlays !== 0) problems.push(`${label}：棋盘点上存在 ${layout.overlays} 个覆盖层`);
      if (layout.covered) problems.push(`${label}：棋盘中心被「${layout.topAtCentre}」遮住`);
      if (layout.tiles < 1) problems.push(`${label}：棋盘上没有方块`);
      if (!layout.tileVisible) problems.push(`${label}：方块被遮挡或没有渲染（命中 ${layout.tileHit ?? '无'}）`);
      if (layout.tileOpacity === '0') problems.push(`${label}：方块完全透明`);

      const minCell = viewport.mobile ? MIN_CELL.mobile : MIN_CELL.desktop;
      if (layout.cell < minCell) problems.push(`${label}：格子仅 ${layout.cell}px，小于要求的 ${minCell}px`);

      if (layout.board.w > layout.shell.w || layout.board.h > layout.shell.h) {
        problems.push(`${label}：棋盘溢出容器，棋盘 ${layout.board.w}×${layout.board.h}，容器 ${layout.shell.w}×${layout.shell.h}`);
      }
      if (layout.board.x < 0 || layout.board.y < 0
        || layout.board.right > viewport.width || layout.board.bottom > viewport.height) {
        problems.push(`${label}：棋盘超出可视区域 ${JSON.stringify(layout.board)}`);
      }
      if (layout.document.scrollHeight > viewport.height + 1) {
        problems.push(`${label}：页面自身出现纵向滚动 ${layout.document.scrollHeight} > ${viewport.height}`);
      }
      if (layout.document.scrollWidth > viewport.width + 1) {
        problems.push(`${label}：页面出现横向滚动 ${layout.document.scrollWidth} > ${viewport.width}`);
      }
      if (layout.bannerPresent) problems.push(`${label}：页面上仍然存在对局结果提示元素`);
      if (layout.toasts !== 0) problems.push(`${label}：对局界面出现了 ${layout.toasts} 条通知`);
      for (const text of layout.tileText) {
        if (/原子/.test(text)) problems.push(`${label}：方块显示了原子数量「${text}」`);
      }
      for (const meta of layout.tileMeta) {
        if (meta === null) problems.push(`${label}：方块缺少次行元素`);
        else if (!/^(?:|剩 \d+ 步)$/.test(meta)) problems.push(`${label}：方块次行只能是「剩 N 步」或留空，实际「${meta}」`);
      }
      // 四项统计在任何视口下都必须齐全：手机上只剩「步数」和「最高产物」时，玩家看不到阶梯进度。
      const expectedStats = ['步数', '最高产物', '最高 x', '棋盘占用'];
      if (layout.statLabels.join('|') !== expectedStats.join('|')) {
        problems.push(`${label}：信息区统计不完整，实际 ${JSON.stringify(layout.statLabels)}`);
      }
      if (viewport.mobile && layout.smallButtons.length > 0) {
        problems.push(`${label}：触控目标小于 ${MIN_TAP}px → ${layout.smallButtons.join('、')}`);
      }

      steps.push(`${label}：格子 ${layout.cell}px，棋盘 ${layout.board.w}×${layout.board.h}，方块 ${layout.tiles} 个，页内滚动 ${layout.document.scrollHeight}/${viewport.height}${layout.pointerCoarse ? '（触摸指针）' : ''}`);
      await screenshot(client, `viewport-${viewport.name}`);
    }

    // ---------- 手机视口下的实际操作 ----------
    await settleViewport(client, { width: 390, height: 844, mobile: true });

    const stepBefore = await readStep(client);
    for (const [key, code] of [['ArrowLeft', 37], ['ArrowDown', 40], ['ArrowRight', 39], ['ArrowUp', 38]]) {
      await pressKey(client, key, code);
    }
    const stepAfterKeys = await readStep(client);
    if (stepAfterKeys <= stepBefore) problems.push(`方向键没有推进步数：${stepBefore} → ${stepAfterKeys}`);
    steps.push(`方向键：步数 ${stepBefore} → ${stepAfterKeys}`);

    await clickButton(client, '撤销');
    const stepUndo = await readStep(client);
    if (stepUndo >= stepAfterKeys) problems.push(`撤销没有回退步数：${stepAfterKeys} → ${stepUndo}`);
    steps.push(`撤销：步数 ${stepAfterKeys} → ${stepUndo}`);

    // 触摸滑动：手机玩家没有键盘，四个方向里至少有一个必须生效。
    const boardBox = (await probeLayout(client)).board;
    let swiped = false;
    let stepAfterSwipe = stepUndo;
    for (const [dx, dy] of [[-1, 0], [0, -1], [1, 0], [0, 1]]) {
      const origin = { x: Math.round(boardBox.x + boardBox.w / 2), y: Math.round(boardBox.y + boardBox.h / 2) };
      await touchSwipe(client, origin, {
        x: origin.x + dx * Math.round(boardBox.w * 0.3),
        y: origin.y + dy * Math.round(boardBox.h * 0.3),
      });
      stepAfterSwipe = await readStep(client);
      if (stepAfterSwipe > stepUndo) {
        swiped = true;
        break;
      }
    }
    if (!swiped) problems.push(`触摸滑动没有推进步数，停在 ${stepUndo}`);
    steps.push(`触摸滑动：步数 ${stepUndo} → ${stepAfterSwipe}`);
    await screenshot(client, 'phone-after-swipe');

    // 对局本身应当安静：滑动、合并、撤销、重开都不产生任何通知气泡。
    for (const [key, code] of [['ArrowLeft', 37], ['ArrowDown', 40], ['ArrowRight', 39], ['ArrowUp', 38]]) {
      await pressKey(client, key, code);
    }
    for (const label of ['撤销', '重开', '新的一局']) {
      await clickButton(client, label);
    }
    const noisy = await evaluate(client, `document.querySelectorAll('.toast').length`);
    if (noisy !== 0) problems.push(`对局操作产生了 ${noisy} 条通知，对局过程中不得出现信息提示`);
    steps.push('对局操作后的通知数量：0');

    // 双击方块应当打开小课堂讲解。用真实鼠标事件走完整的指针链路。
    const tilePoint = await evaluate(client, `
      (() => {
        const tiles = [...document.querySelectorAll('.tile')].filter((node) => !node.classList.contains('leave'));
        if (tiles.length === 0) return null;
        const rect = tiles[0].getBoundingClientRect();
        return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
      })()
    `);
    if (!tilePoint) {
      problems.push('棋盘上没有可双击的方块');
    } else {
      for (const clickCount of [1, 2]) {
        await client.send('Input.dispatchMouseEvent', {
          type: 'mousePressed', x: tilePoint.x, y: tilePoint.y, button: 'left', clickCount,
        });
        await client.send('Input.dispatchMouseEvent', {
          type: 'mouseReleased', x: tilePoint.x, y: tilePoint.y, button: 'left', clickCount,
        });
      }
      await new Promise((done) => setTimeout(done, 260));
      const lesson = await evaluate(client, `
        (() => {
          const dialog = document.querySelector('#dialog-root .dialog');
          if (!dialog) return { open: false };
          return {
            open: true,
            lessons: dialog.querySelectorAll('.lesson').length,
            text: dialog.innerText.replace(/\\s+/g, ' ').trim().slice(0, 160),
            title: dialog.querySelector('h2')?.textContent ?? '',
          };
        })()
      `);
      if (!lesson.open) problems.push('双击方块没有打开小课堂讲解');
      else {
        if (lesson.lessons !== 1) problems.push(`讲解弹层里应当恰好有一篇讲解，实际 ${lesson.lessons}`);
        if (lesson.text.length < 40) problems.push(`讲解内容过短：${lesson.text}`);
        if (!lesson.text.includes('个原子')) problems.push(`讲解没有给出原子数：${lesson.text}`);
        steps.push(`双击方块：${lesson.title} → ${lesson.text.slice(0, 60)}…`);
        await screenshot(client, 'phone-lesson');
      }
      if (!await clickButton(client, '知道了')) problems.push('讲解弹层上没有「知道了」按钮');
      const leftover = await evaluate(client, `document.getElementById('dialog-root').children.length`);
      if (leftover !== 0) problems.push(`关闭讲解后弹层没有清空（${leftover} 个子节点）`);
    }

    // ---------- 设置必须与游戏分开 ----------
    if (!await clickButton(client, '设置')) {
      problems.push('找不到「设置」入口');
    } else {
      const settingsOpen = await evaluate(client, `
        (() => {
          const play = document.getElementById('view-play');
          const settings = document.getElementById('settings-root');
          return {
            playHidden: play.hidden,
            settingsHidden: settings.hidden,
            boardHeight: Math.round(document.querySelector('.board-shell').getBoundingClientRect().height),
            cards: [...settings.querySelectorAll('.settings-card')].map((node) => node.querySelector('.name').textContent),
            bodyScroll: document.documentElement.scrollHeight,
            viewportHeight: innerHeight,
          };
        })()
      `);
      if (!settingsOpen.playHidden) problems.push('进入设置后游戏视图仍然参与显示');
      if (settingsOpen.settingsHidden) problems.push('设置视图没有显示');
      if (settingsOpen.boardHeight !== 0) problems.push(`进入设置后棋盘仍然占据 ${settingsOpen.boardHeight}px`);
      if (settingsOpen.cards.length !== 7) problems.push(`设置分区应当是 7 项，实际 ${settingsOpen.cards.length}`);
      if (settingsOpen.bodyScroll > settingsOpen.viewportHeight + 1) {
        problems.push(`设置页把整页撑出滚动 ${settingsOpen.bodyScroll} > ${settingsOpen.viewportHeight}`);
      }
      steps.push(`设置页：分区 ${settingsOpen.cards.join('、')}`);
      await screenshot(client, 'settings-index');

      for (const [name, expected] of SECTIONS) {
        const opened = await clickSettingsCard(client, name);
        if (!opened) {
          problems.push(`设置索引里找不到「${name}」`);
          continue;
        }
        await new Promise((done) => setTimeout(done, 260));
        const section = await evaluate(client, `
          (() => {
            const settings = document.getElementById('settings-root');
            const board = document.querySelector('.board-shell').getBoundingClientRect().height;
            return {
              text: settings.innerText.slice(0, 600),
              rows: settings.querySelectorAll('table.grid tbody tr').length,
              boardHeight: Math.round(board),
              playHidden: document.getElementById('view-play').hidden,
            };
          })()
        `);
        if (!section.text.includes(expected)) problems.push(`「${name}」分区内容异常，未包含「${expected}」`);
        if (section.boardHeight !== 0) problems.push(`「${name}」分区下棋盘仍然占据 ${section.boardHeight}px`);
        if (!section.playHidden) problems.push(`「${name}」分区下游戏视图仍然显示`);
        steps.push(`${name}：表格 ${section.rows} 行`);
        await screenshot(client, `settings-${name.replace(/[^\w]/g, '')}`);
        // 返回索引，准备打开下一项。
        await clickButton(client, '返回设置');
      }

      await clickButton(client, '回到对局');
      const backToList = await evaluate(client, `
        (() => ({
          playHidden: document.getElementById('view-play').hidden,
          settingsHidden: document.getElementById('settings-root').hidden,
          tiles: document.querySelectorAll('.tile').length,
          cell: Number.parseFloat(getComputedStyle(document.querySelector('.board')).getPropertyValue('--cell')) || 0,
        }))()
      `);
      if (backToList.playHidden || !backToList.settingsHidden) problems.push('返回对局后视图切换不正确');
      if (backToList.tiles < 1) problems.push('返回对局后棋盘上没有方块');
      if (backToList.cell < MIN_CELL.mobile) problems.push(`返回对局后格子缩水到 ${backToList.cell}px`);
      steps.push(`返回对局：棋盘重新渲染 ${backToList.tiles} 个方块，格子 ${backToList.cell}px`);
      await screenshot(client, 'phone-back-to-game');

      // ---------- 不稳定方块必须显示剩余步数 ----------
      // 把三个单原子的状态都改成不稳定 3 步：无论开局抽到哪几个原子，棋盘上的方块都必须立刻显示
      // 「剩 3 步」，走一步之后减少到「剩 2 步」。这是「不稳定态必须展示步数」这条规则的端到端检查。
      await clickButton(client, '设置');
      if (!await clickSettingsCard(client, '物质库')) {
        problems.push('设置索引上打不开「物质库」');
      } else {
        for (const formula of ['C', 'H', 'O']) {
          const changed = await evaluate(client, `
            (() => {
              const rows = [...document.querySelectorAll('#settings-root table.grid tbody tr')];
              const row = rows.find((item) => item.cells[0].textContent.trim() === '${formula}');
              if (!row) return '找不到单原子 ${formula} 这一行';
              const select = row.querySelector('select');
              if (!select) return '${formula} 这一行没有状态下拉框';
              select.value = '3';
              select.dispatchEvent(new Event('change', { bubbles: true }));
              return 'ok';
            })()
          `);
          if (changed !== 'ok') problems.push(`改物质状态失败：${changed}`);
        }
        await clickButton(client, '返回设置');
        await clickButton(client, '回到对局');
        await new Promise((done) => setTimeout(done, 260));

        const metas = () => evaluate(client, `
          [...document.querySelectorAll('.tile')]
            .filter((node) => !node.classList.contains('leave'))
            .map((node) => node.querySelector('.meta')?.textContent.trim() ?? null)
        `);
        const before = await metas();
        if (before.length === 0) problems.push('把单原子改为不稳定后棋盘上没有方块');
        for (const text of before) {
          if (text !== '剩 3 步') problems.push(`不稳定方块没有显示完整剩余步数，实际「${text}」`);
        }
        await pressKey(client, 'ArrowLeft', 37);
        const after = await metas();
        if (!after.includes('剩 2 步')) {
          problems.push(`走一步之后剩余步数没有减少，实际 ${JSON.stringify(after)}`);
        }
        for (const text of after) {
          if (!/^剩 [123] 步$/.test(String(text))) problems.push(`不稳定方块的次行异常：「${text}」`);
        }
        steps.push(`不稳定方块：改状态后 ${JSON.stringify(before)}，走一步后 ${JSON.stringify(after)}`);
        await screenshot(client, 'phone-countdown');

        // 改回稳定，避免影响后面的检查。
        await clickButton(client, '设置');
        if (await clickSettingsCard(client, '物质库')) {
          for (const formula of ['C', 'H', 'O']) {
            await evaluate(client, `
              (() => {
                const rows = [...document.querySelectorAll('#settings-root table.grid tbody tr')];
                const row = rows.find((item) => item.cells[0].textContent.trim() === '${formula}');
                const select = row?.querySelector('select');
                if (!select) return false;
                select.value = '1';
                select.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
              })()
            `);
          }
          await clickButton(client, '返回设置');
          await clickButton(client, '回到对局');
        }
      }

      // 配置反馈可以出现在设置页，但不得越出视口，也不得拦截指针事件。
      // 用载入预设触发反馈：它必定成功，因此不会因为浏览器拒绝剪贴板而在控制台留下噪声。
      await clickButton(client, '设置');
      if (!await clickSettingsCard(client, '默认配置与预设')) {
        problems.push('设置索引上打不开「默认配置与预设」');
      } else {
        const loaded = await evaluate(client, `
          (() => {
            const card = document.querySelector('.preset-card');
            if (!card) return false;
            card.click();
            return true;
          })()
        `);
        if (!loaded) problems.push('预设分区里没有可载入的预设卡片');
        await new Promise((done) => setTimeout(done, 320));
        const toast = await evaluate(client, `
          (() => {
            const node = document.querySelector('.toast');
            if (!node) return { present: false };
            const box = node.getBoundingClientRect();
            return {
              present: true,
              inside: box.left >= -1 && box.top >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1,
              pointerEvents: getComputedStyle(node).pointerEvents,
              box: { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) },
            };
          })()
        `);
        if (!toast.present) problems.push('配置反馈没有出现通知，无法确认反馈通道仍然可用');
        else {
          if (!toast.inside) problems.push(`通知越出视口：${JSON.stringify(toast.box)}`);
          if (toast.pointerEvents !== 'none') problems.push(`通知会拦截指针事件（pointer-events: ${toast.pointerEvents}）`);
          steps.push(`配置反馈通知：${JSON.stringify(toast.box)}，指针事件 ${toast.pointerEvents}`);
        }
      }
      await clickButton(client, '回到对局');

      // 桌面宽屏下的设置表格：字号、行高与列宽都要实测，不能只凭猜测定尺寸。
      await settleViewport(client, { width: 1680, height: 1050, mobile: false });
      await clickButton(client, '设置');
      if (await clickSettingsCard(client, '物质库')) {
        const table = await evaluate(client, `
          (() => {
            const wrap = document.querySelector('.table-wrap');
            const grid = document.querySelector('table.grid');
            if (!wrap || !grid) return { present: false };
            const head = grid.querySelector('th');
            const cell = grid.querySelector('tbody td');
            const headStyle = getComputedStyle(head);
            const cellStyle = getComputedStyle(cell);
            const row = grid.querySelector('tbody tr');
            return {
              present: true,
              fontSize: Number.parseFloat(cellStyle.fontSize),
              lineHeight: Number.parseFloat(cellStyle.lineHeight),
              headFontSize: Number.parseFloat(headStyle.fontSize),
              rowHeight: Math.round(row.getBoundingClientRect().height),
              cellPadding: cellStyle.padding,
              numbersRight: [...grid.querySelectorAll('th.num, td.num')]
                .every((node) => getComputedStyle(node).textAlign === 'right'),
              bodyWidth: Math.round(document.getElementById('settings-root').getBoundingClientRect().width),
              gridWidth: Math.round(grid.getBoundingClientRect().width),
              scrollWidth: Math.round(wrap.scrollWidth),
              clientWidth: Math.round(wrap.clientWidth),
              pointerCoarse: matchMedia('(pointer: coarse)').matches,
            };
          })()
        `);
        if (!table.present) problems.push('桌面宽屏下物质库表格没有渲染');
        else {
          if (table.fontSize < 13) problems.push(`设置表格字号只有 ${table.fontSize}px`);
          if (table.rowHeight < 30) problems.push(`设置表格行高只有 ${table.rowHeight}px，行与行太挤`);
          // 触摸指针下控件必须保留 44px 的触控高度，行高上限因此按指针类型区分。
          const maxRow = table.pointerCoarse ? 68 : 56;
          if (table.rowHeight > maxRow) problems.push(`设置表格行高达到 ${table.rowHeight}px，超过 ${maxRow}px 的宽松上限`);
          if (!table.numbersRight) problems.push('设置表格的数值列没有右对齐');
          steps.push(`桌面设置表格：字号 ${table.fontSize}px／表头 ${table.headFontSize}px，行高 ${table.rowHeight}px，内边距 ${table.cellPadding}，表格宽 ${table.gridWidth}px／内容区 ${table.bodyWidth}px，横向溢出 ${Math.max(0, table.scrollWidth - table.clientWidth)}px`);
        }
        await screenshot(client, 'settings-desktop-substances');
      } else {
        problems.push('桌面宽屏下打不开物质库分区');
      }
      await clickButton(client, '回到对局');

      // 旋转手机：竖屏与横屏来回切换，棋盘每次都必须在两秒内重新贴合新的可用空间。
      const portrait = { width: 390, height: 844, mobile: true };
      const landscape = { width: 844, height: 390, mobile: true };
      const rotation = [];
      for (const step of [landscape, portrait, landscape]) {
        const ok = await settleViewport(client, step);
        const now = await evaluate(client, `
          (() => {
            const board = document.querySelector('.board').getBoundingClientRect();
            const shell = document.querySelector('.board-shell');
            const stage = document.querySelector('.stage').getBoundingClientRect();
            const padding = Number.parseFloat(getComputedStyle(shell).paddingLeft) || 0;
            return {
              cell: Number.parseFloat(getComputedStyle(document.querySelector('.board')).getPropertyValue('--cell')) || 0,
              gap: Number.parseFloat(getComputedStyle(document.querySelector('.board')).getPropertyValue('--gap')) || 0,
              w: Math.round(board.width),
              h: Math.round(board.height),
              vh: innerHeight,
              stage: { w: Math.round(stage.width), h: Math.round(stage.height) },
              padding,
            };
          })()
        `);
        // 棋盘必须按新空间重算：外壳与棋盘一起塞进舞台，且至少有一边贴到极限。
        // 只检查「装得下」会漏掉「旋转后棋盘缩在角落」这种情况。
        const usedW = now.w + now.padding * 2;
        const usedH = now.h + now.padding * 2;
        const slackW = now.stage.w - usedW;
        const slackH = now.stage.h - usedH;
        const slack = Math.min(slackW, slackH);
        const stepSize = now.cell + now.gap;
        rotation.push(`${step.width}×${step.height} → 格子 ${now.cell}px，棋盘 ${now.w}×${now.h}，舞台 ${now.stage.w}×${now.stage.h}，剩余 ${slackW}×${slackH}`);
        if (!ok) problems.push(`旋转到 ${step.width}×${step.height} 后棋盘没有重新贴合可用空间`);
        if (now.h > now.vh + 1) problems.push(`旋转到 ${step.width}×${step.height} 后棋盘高度 ${now.h} 超出视口 ${now.vh}`);
        if (slack < -1) problems.push(`旋转到 ${step.width}×${step.height} 后棋盘溢出舞台：舞台 ${now.stage.w}×${now.stage.h}，占用 ${usedW}×${usedH}`);
        else if (slack >= stepSize + 1) problems.push(`旋转到 ${step.width}×${step.height} 后棋盘没有贴合舞台：剩余 ${slack}px，一个格子加间距才 ${stepSize}px`);
      }
      await settleViewport(client, portrait);
      steps.push(`旋转手机：${rotation.join('；')}`);
    }

    await client.send('Emulation.clearDeviceMetricsOverride');

    const report = {
      url: baseUrl,
      browser: `${browserKind}：${chrome}`,
      viewports: VIEWPORTS.map((viewport) => `${viewport.width}×${viewport.height}${viewport.mobile ? ' mobile' : ''}`),
      steps,
      problems,
      screenshots: outputDir,
    };
    await writeFile(join(outputDir, 'report.json'), JSON.stringify(report, null, 2));
    console.log('== 浏览器机械测试 ==');
    console.log(`· 浏览器：${report.browser}`);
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
    if (!args.keep) {
      await rm(profileDir, { recursive: true, force: true });
      await rm(homeDir, { recursive: true, force: true });
      await rm(tmpDir, { recursive: true, force: true });
    }
  }
}

try {
  await main();
} catch (error) {
  console.error('浏览器机械测试无法完成：', error instanceof Error ? error.message : error);
  if (error instanceof Error) console.error(error.stack);
  process.exitCode = 1;
}
