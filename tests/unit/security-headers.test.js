/**
 * Security header tests.
 *
 * The headers are the second line of defence behind an interface that builds no HTML from player
 * input, and they are invisible when they work — which is why they are asserted rather than assumed.
 * Two things are checked beyond their presence: that a document gets the policy while a module does
 * not (a policy about what a document may load says nothing useful about a module, and setting one
 * everywhere would only make the intent harder to read), and that the deployment configuration
 * really routes the documents through the Worker, since a header can only be added by something that
 * sees the response.
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { CONFIG_FILE, parseJsonc } from '../../scripts/cloudflare-config.mjs';
import worker from '../../worker/index.js';
import { SECURITY_HEADERS, applySecurityHeaders } from '../../worker/headers.js';

const PROJECT_ROOT = resolve(new URL('../..', import.meta.url).pathname);

/**
 * Build a response the way the asset handler does, with an unrelated header of its own.
 *
 * @param {string} body Response body.
 * @param {string} type Content type.
 * @returns {Response} Response.
 */
function assetResponse(body, type) {
  return new Response(body, { status: 200, headers: { 'content-type': type, etag: '"abc"' } });
}

test('文档响应带上完整的安全响应头', () => {
  const response = applySecurityHeaders(assetResponse('<!DOCTYPE html>', 'text/html; charset=utf-8'));
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    assert.equal(response.headers.get(name), value, `${name} 必须存在且取值固定`);
  }
  assert.match(
    response.headers.get('content-security-policy'),
    /frame-ancestors 'none'/,
    '禁止被其他站点嵌入',
  );
  assert.equal(response.headers.get('etag'), '"abc"', '原有响应头必须原样保留');
});

test('非文档响应只带 nosniff，不背文档策略', () => {
  const response = applySecurityHeaders(assetResponse('export {};', 'text/javascript'));
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('content-security-policy'), null, '模块不该背文档策略');
  assert.equal(response.headers.get('x-frame-options'), null, '模块不需要禁止嵌入');
});

test('Worker 把页面骨架的响应补上头', async () => {
  const seen = [];
  const env = {
    ASSETS: {
      fetch: async (request) => {
        seen.push(new URL(request.url).pathname);
        return assetResponse('<!DOCTYPE html>', 'text/html');
      },
    },
  };
  const response = await worker.fetch(new Request('https://example.com/'), env);
  assert.deepEqual(seen, ['/'], '页面骨架必须先经过 Worker，否则没有补头的位置');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy') ?? '', /default-src 'self'/);
});

test('API 响应也声明了内容类型与不可缓存', async () => {
  const response = await worker.fetch(new Request('https://example.com/api/nope'), {});
  assert.equal(response.status, 503, '没有绑定时如实说明');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('没有资源绑定时，Worker 如实说明，而不是伪装成页面不存在', async () => {
  // The configuration routes documents here, so this branch is the only thing left when the assets
  // binding is missing — which is what a deployment that forgot `assets.binding` looks like. The
  // answer has to name the deployment, not the page: a 404 called "unknown endpoint" is how a total
  // outage gets read as one missing route.
  const response = await worker.fetch(new Request('https://example.com/'), {});
  assert.equal(response.status, 503, '服务端少绑定是服务不可用，不是页面不存在');
  assert.match(response.headers.get('content-type') ?? '', /text\/plain/, '不该以接口应答的形状回给页面');
  const body = await response.text();
  assert.match(body, /资源绑定/, '必须点名缺失的是资源绑定');
  assert.equal(body.includes('未知的接口'), false, '不得把服务端故障描述成接口不存在');
});

test('部署配置把页面骨架路由到 Worker', async () => {
  const config = parseJsonc(await readFile(join(PROJECT_ROOT, CONFIG_FILE), 'utf8'));
  const routes = config.assets.run_worker_first;
  assert.ok(Array.isArray(routes), 'run_worker_first 必须列出路由，而不是用布尔值放行全部请求');
  for (const route of ['/api/*', '/', '/*.html']) {
    assert.ok(routes.includes(route), `run_worker_first 必须包含 ${route}`);
  }
  assert.equal(routes.includes('/*'), false, '不得把所有请求都交给 Worker：模块访问量远大于文档');
});
