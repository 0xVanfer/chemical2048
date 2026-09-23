/**
 * Browser level mechanical test.
 *
 * Drives a real Chromium through the DevTools protocol without any third party dependency and checks
 * what this interface is required to guarantee, at every viewport from a small phone to a wide
 * desktop:
 *
 * 1. the board is fully visible — inside the viewport, nothing drawn on top of it, cells large
 *    enough to read, and no translucent layer covering it;
 * 2. a round stays quiet — nothing is announced while playing, and a tile shows its remaining
 *    countdown steps instead of an atom count;
 * 3. settings are a separate page — the board is not displayed at all while settings are open,
 *    the game controls never open a configuration surface, and the settings tables stay readable;
 * 4. the menu is one screen and the round explains itself — the whole menu fits the height it is
 *    given at every viewport, the rules of the running round are one tap away, and the one thing the
 *    board cannot say about itself (a double click opens a lesson) is said once and then stays away
 *    when it has been switched off;
 * 5. the leaderboard is a surface of its own — reachable from the menu, readable on a phone, honest
 *    about what it ranks and what it cannot prove, and it shows a result that was uploaded to it.
 *
 * It then plays the round with a real touch swipe, because a phone player cannot be expected to
 * find a keyboard.
 *
 * This file only sequences the passes and writes the report. The protocol plumbing, the page
 * interactions, the layout measurement and each individual pass live in `scripts/browser/`, so a
 * failing line in the report can be traced to one small module.
 *
 * Usage: node scripts/browser-check.mjs [--port <port>] [--url <base-url>] [--debug-port <port>] [--keep]
 */

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { evaluate } from './browser/actions.mjs';
import { connectToPage, findHeadlessShell, resolveBrowser, spawnBrowser } from './browser/cdp.mjs';
import { VIEWPORTS, outputDir, parseArgs, readAiPort, waitFor } from './browser/config.mjs';
import { checkCountdown } from './browser/checks/countdown.mjs';
import { checkLeaderboard } from './browser/checks/leaderboard.mjs';
import { checkLevels } from './browser/checks/levels.mjs';
import { checkFeedback } from './browser/checks/feedback.mjs';
import { checkGameplay } from './browser/checks/gameplay.mjs';
import { checkHome } from './browser/checks/home.mjs';
import { checkNoticeStaysAway, checkRoundNotice } from './browser/checks/notice.mjs';
import { checkRotation } from './browser/checks/rotation.mjs';
import { checkSettingsIndex } from './browser/checks/settings-index.mjs';
import { checkSettingsTable } from './browser/checks/settings-table.mjs';
import { checkViewports } from './browser/checks/viewports.mjs';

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
  const chrome = resolveBrowser(shell);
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

  const browser = spawnBrowser({
    chrome,
    shell,
    debugPort: args.debugPort,
    profileDir,
    homeDir,
    tmpDir,
  });
  const browserKind = shell ? '独立 headless shell' : '桌面浏览器（无头模式）';

  const problems = [];
  const steps = [];
  const ctx = { problems, steps };
  let client = null;
  try {
    client = await connectToPage(args.debugPort);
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

    // The application starts on the menu, so the round every other pass drives is entered from it.
    await waitFor(
      async () => (await evaluate(client, 'document.querySelectorAll("#view-home .mode-card").length')) >= 2,
      15000,
      '主页渲染',
    );
    steps.push(`页面已加载并渲染主页：${baseUrl}`);
    // The menu is checked before the round is entered, because that is the surface the browser is
    // sitting on and the only pass that runs with nothing else displayed.
    await checkHome(client, ctx);
    const entered = await evaluate(client, `
      (() => {
        const button = [...document.querySelectorAll('#view-home button')]
          .find((node) => node.textContent.includes('无尽'));
        if (!button) return 'missing';
        button.click();
        return document.getElementById('view-play').hidden ? 'stayed' : 'ok';
      })()
    `);
    if (entered !== 'ok') problems.push(`主页上打不开无尽玩法：${entered}`);

    await waitFor(async () => (await evaluate(client, 'document.querySelectorAll(".tile").length')) > 0, 15000, '棋盘渲染');
    steps.push('已从主页进入无尽玩法并渲染棋盘');

    // The notice a round opens with is answered before anything else looks at the surface: it is
    // drawn over the board, and every pass below expects to see the board.
    await checkRoundNotice(client, ctx);
    await checkViewports(client, ctx);
    await checkGameplay(client, ctx);
    // The remaining passes all operate inside settings, so they only run when settings could be
    // opened; otherwise they would each report a knock-on failure with the same root cause.
    if (await checkSettingsIndex(client, ctx)) {
      await checkCountdown(client, ctx);
      await checkFeedback(client, ctx);
      await checkSettingsTable(client, ctx);
      await checkRotation(client, ctx);
      await checkLevels(client, ctx);
    }

    // The leaderboard runs after the other surfaces: it is the only pass that writes to the service,
    // and it starts and ends on the menu.
    await checkLeaderboard(client, ctx);

    // Only a reload can tell whether "do not show this again" was remembered.
    await checkNoticeStaysAway(client, ctx);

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
