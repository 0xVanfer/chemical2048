/**
 * Static file server for the game.
 *
 * The project has no build step and no runtime dependencies: the browser loads the same ES
 * modules the tests load in Node. This server therefore only needs to map a request path to a
 * file inside the repository, refuse to escape the repository root and send a correct content
 * type. The listening port always comes from .env, never from a literal in the code.
 *
 * Usage: node scripts/serve.mjs [--ai] [--port <port>] [--root <dir>]
 *   --ai     use FRONTEND_PORT_AI instead of FRONTEND_PORT
 *   --port   override the port explicitly
 */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = fileURLToPath(new URL('.', import.meta.url));
const projectRoot = resolve(scriptDir, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

/**
 * Parse a .env file into a key value map.
 *
 * @param {string} text File content.
 * @returns {Record<string, string>} Parsed values.
 */
function parseEnv(text) {
  const result = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 0) continue;
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, '');
    result[key] = value;
  }
  return result;
}

/**
 * Read the repository .env file.
 *
 * @returns {Promise<Record<string, string>>} Environment values, empty when the file is absent.
 */
async function readEnv() {
  try {
    const text = await readFile(join(projectRoot, '.env'), 'utf8');
    return parseEnv(text);
  } catch {
    return {};
  }
}

/**
 * Resolve the command line arguments.
 *
 * @returns {{ useAi: boolean, port: number|null, root: string }} Arguments.
 */
function parseArgs() {
  const argv = process.argv.slice(2);
  const options = { useAi: false, port: null, root: projectRoot };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--ai') options.useAi = true;
    else if (argument === '--port') options.port = Number.parseInt(argv[index + 1], 10);
    else if (argument === '--root') options.root = resolve(argv[index + 1]);
  }
  return options;
}

const args = parseArgs();
const env = await readEnv();
const envKey = args.useAi ? 'FRONTEND_PORT_AI' : 'FRONTEND_PORT';
const port = args.port ?? Number.parseInt(env[envKey] ?? '', 10);
if (!Number.isInteger(port) || port <= 0) {
  console.error(`无法从 .env 读取 ${envKey}，请先创建 .env（可参考 .env.example）`);
  process.exit(1);
}

const allowedRoot = resolve(args.root);

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const candidate = normalize(join(allowedRoot, pathname));
    if (!candidate.startsWith(allowedRoot)) {
      response.writeHead(403).end('禁止访问仓库以外的路径');
      return;
    }
    let target = candidate;
    const info = await stat(target).catch(() => null);
    if (info?.isDirectory()) target = join(target, 'index.html');
    const body = await readFile(target);
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[extname(target)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Length': body.length,
    });
    response.end(body);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('未找到该资源');
      return;
    }
    console.error('请求处理失败', error);
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('服务器内部错误');
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`CHO-2048 已启动： http://127.0.0.1:${port}/`);
  console.log(`服务端口来自 .env 的 ${envKey}=${port}${args.useAi ? '（AI 专用端口）' : ''}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\n已停止前端服务');
    server.close(() => process.exit(0));
  });
}
