/**
 * Static file server for the game.
 *
 * The project has no build step and no runtime dependencies: the browser loads the same ES
 * modules the tests load in Node. This server therefore only needs to map a request path to a
 * file inside the repository, refuse to escape the repository root and send a correct content
 * type. The listening port always comes from .env, never from a literal in the code.
 *
 * The leaderboard API is served from the same port, against an in-memory store. That is what lets
 * the board page, the upload path and the retry behaviour be exercised locally — and by the headless
 * browser checks — without a database, an account or a network. Everything except the storage is the
 * code the Worker runs, so what is tested here is what is deployed.
 *
 * Usage: node scripts/serve.mjs [--ai] [--no-api] [--port <port>] [--root <dir>]
 *   --ai      use FRONTEND_PORT_AI instead of FRONTEND_PORT
 *   --no-api  serve the files only, without the leaderboard API
 *   --port    override the port explicitly
 */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import worker from '../worker/index.js';
import { applySecurityHeaders } from '../worker/headers.js';
import { createMemoryStore } from '../worker/store/memory.js';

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
  const options = { useAi: false, api: true, port: null, root: projectRoot };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--ai') options.useAi = true;
    else if (argument === '--no-api') options.api = false;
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

/** Storage of the local API. It lives in memory: a restart starts from an empty board. */
const apiStore = createMemoryStore();

/**
 * Collect the body of a request.
 *
 * @param {import('node:http').IncomingMessage} request Request.
 * @returns {Promise<Buffer>} Body.
 */
async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

/**
 * Answer one API request with the leaderboard service.
 *
 * The request is rebuilt as a `Request` because that is what the service takes: the same entry point
 * answers here and on Cloudflare, so a route that works locally works deployed.
 *
 * @param {import('node:http').IncomingMessage} request Request.
 * @param {import('node:http').ServerResponse} response Response.
 * @param {URL} url Request URL.
 * @returns {Promise<void>} Resolves when answered.
 */
async function serveApi(request, response, url) {
  const headers = new Headers();
  for (let index = 0; index + 1 < request.rawHeaders.length; index += 2) {
    headers.append(request.rawHeaders[index], request.rawHeaders[index + 1]);
  }
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const apiRequest = new Request(url, {
    method: request.method,
    headers,
    body: hasBody ? await readBody(request) : undefined,
  });
  const apiResponse = await worker.fetch(apiRequest, { LEADERBOARD_STORE: apiStore });
  const payload = Buffer.from(await apiResponse.arrayBuffer());
  const outHeaders = {};
  apiResponse.headers.forEach((value, key) => {
    outHeaders[key] = value;
  });
  response.writeHead(apiResponse.status, outHeaders);
  response.end(payload);
}

const allowedRoot = resolve(args.root);

/**
 * Write a static response with the same security headers the deployment sets.
 *
 * The headers come from the deployed module rather than being restated here, so a policy that breaks
 * the interface breaks it in the local browser checks instead of in production.
 *
 * @param {import('node:http').ServerResponse} response Response.
 * @param {number} status Status code.
 * @param {string} type Content type.
 * @param {Buffer} body Body.
 * @returns {void}
 */
function writeGuarded(response, status, type, body) {
  const guarded = applySecurityHeaders(new Response(body, { headers: { 'content-type': type } }));
  const headers = {};
  guarded.headers.forEach((value, key) => {
    headers[key] = value;
  });
  headers['cache-control'] = 'no-store';
  headers['content-length'] = String(body.length);
  response.writeHead(status, headers);
  response.end(body);
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    if (args.api && url.pathname.startsWith('/api')) {
      await serveApi(request, response, url);
      return;
    }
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
    writeGuarded(response, 200, MIME_TYPES[extname(target)] ?? 'application/octet-stream', body);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      // The deployment answers an unmatched path with 404.html, so the local server does too: the
      // browser checks then see the page a visitor would really get, headers included.
      const page = await readFile(join(allowedRoot, '404.html')).catch(() => Buffer.from('未找到该资源'));
      writeGuarded(response, 404, 'text/html; charset=utf-8', page);
      return;
    }
    console.error('请求处理失败', error);
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('服务器内部错误');
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`CHO-2048 已启动： http://127.0.0.1:${port}/`);
  console.log(`服务端口来自 .env 的 ${envKey}=${port}${args.useAi ? '（AI 专用端口）' : ''}`);
  console.log(args.api
    ? '榜单服务：/api 由本地内存存储提供，服务重启后榜单清空'
    : '榜单服务：已关闭（--no-api），页面会显示读不到榜单');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\n已停止前端服务');
    server.close(() => process.exit(0));
  });
}
