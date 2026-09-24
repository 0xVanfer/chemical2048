/**
 * The leaderboard service.
 *
 * One Worker serves the API and the page skeleton, and nothing else: the game is static, and the
 * documents are routed through here only so that they can be handed back with the security headers a
 * browser needs to be told about (see headers.js and wrangler.jsonc). Everything else is served by
 * the asset handler, so a deployment that loses this Worker loses the boards and the headers, not the
 * game.
 *
 * The routing is deliberately a chain of small checks rather than a table of patterns: there are five
 * routes, they are read once here, and a request that matches none of them is answered as an unknown
 * endpoint instead of falling through to the asset handler and returning the 404 page.
 *
 * The store is chosen from the environment. A deployment binds D1; the local development server hands
 * in the in-memory store instead, so the whole service — routing, authentication, rules and reading —
 * runs on a laptop with no database and no network.
 *
 * The assets binding is not optional here even though Wrangler treats it as such: the documents are
 * routed to this Worker, so this Worker is what has to hand them back (see wrangler.jsonc).
 */

import { boardCacheKey, cacheFor, storeBoard } from './board-cache.js';
import { applySecurityHeaders } from './headers.js';
import { extractToken, hashToken, json, readJson, respond, text } from './http.js';
import { handleBoard, handleMine } from './service/boards.js';
import { handleIdentity } from './service/identity.js';
import { handleProgress } from './service/progress.js';
import { readSettings } from './service/settings.js';
import { createD1Store } from './store/d1.js';
import { createMemoryStore } from './store/memory.js';

/** Path prefix of the API. */
export const API_PREFIX = '/api';

/**
 * Choose a store for this request.
 *
 * @param {object} env Worker environment.
 * @returns {object|null} Store, or null when the deployment has no database.
 */
function storeFor(env) {
  if (env?.DB) return createD1Store(env.DB);
  if (env?.LEADERBOARD_STORE) return env.LEADERBOARD_STORE;
  if (env?.LEADERBOARD_MEMORY === 'true') return createMemoryStore();
  return null;
}

/**
 * Resolve the caller's identity.
 *
 * A request with no token, or with a token nobody registered, is not an error by itself: the boards
 * are readable without one. The routes that need an identity check the result themselves.
 *
 * @param {object} store Store.
 * @param {Request} request Request.
 * @returns {Promise<object|null>} Subject, or null.
 */
async function authenticate(store, request) {
  const token = extractToken(request);
  if (!token) return null;
  return store.findSubjectByTokenHash(await hashToken(token));
}

/**
 * Dispatch one request to its handler.
 *
 * @param {object} input Input.
 * @param {Request} input.request Request.
 * @param {object} input.env Worker environment.
 * @param {object} input.store Store.
 * @param {string} input.route Path with the prefix removed.
 * @param {string} input.method Upper case method.
 * @param {URL} input.url Request URL.
 * @returns {Promise<Response>} Response.
 */
async function handleRequest(input) {
  const { request, env, store, route, method, url } = input;
  const now = Date.now();

  if (route === '/identity' && method === 'POST') {
    const token = extractToken(request);
    if (!token) return json({ error: '缺少身份令牌' }, 401);
    const body = await readJson(request);
    // Registration is the one place a new row is created out of nothing, so it is the one place that
    // has to know how many rows already exist.
    return respond(await handleIdentity({
      store,
      tokenHash: await hashToken(token),
      body,
      now,
      settings: await readSettings(store),
    }));
  }

  if (route === '/progress' && method === 'POST') {
    const subject = await authenticate(store, request);
    if (!subject) return json({ error: '身份令牌无效，请重新登记' }, 401);
    const body = await readJson(request);
    return respond(await handleProgress({ store, subject, body, now }));
  }

  if (route === '/progress/mine' && method === 'GET') {
    const subject = await authenticate(store, request);
    if (!subject) return json({ error: '身份令牌无效，请重新登记' }, 401);
    return respond(await handleMine({ store, subject, settings: await readSettings(store) }));
  }

  // Reading a board needs no identity: the boards are what makes the game worth comparing, and asking
  // a reader to register before they may look would keep the very people the boards are for away.
  if (route === '/leaderboard' && method === 'GET') {
    const settings = await readSettings(store);
    // A reader without a token gets the board and nothing about anybody's own row, so that answer is
    // the same for every such reader and can be reused for a moment. A reader with a token gets their
    // own row inside it, and must therefore never share an entry with anyone else.
    const cache = extractToken(request) ? null : cacheFor(env);
    const key = cache ? boardCacheKey(request) : null;
    if (cache) {
      const hit = await cache.match(key);
      if (hit) return hit;
    }
    const subject = await authenticate(store, request);
    const query = Object.fromEntries(url.searchParams.entries());
    const response = respond(await handleBoard({ store, query, subject, settings }));
    if (cache) await storeBoard(cache, key, response);
    return response;
  }

  if (route === '/me' && method === 'GET') {
    const subject = await authenticate(store, request);
    if (!subject) return json({ error: '身份令牌无效，请重新登记' }, 401);
    return json({ name: subject.name, createdAt: subject.createdAt, registered: true });
  }

  return json({ error: `未知的接口：${method} ${route}` }, 404);
}

export default {
  /**
   * Serve one request.
   *
   * @param {Request} request Request.
   * @param {object} env Environment.
   * @returns {Promise<Response>} Response.
   */
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) : null;
    if (route === null || (route !== '' && !route.startsWith('/'))) {
      // Not an API path: the asset handler serves it, and what comes back is handed on with the
      // security headers a document needs (see headers.js). The 404 page arrives through here too,
      // because only the asset handler can produce it.
      //
      // The binding to those assets is the one thing this branch cannot work without. A deployment
      // that arrives without it cannot answer a document at all — the configuration routes documents
      // here, so every one of them would end on this line — and it therefore says exactly that. An
      // earlier version answered a missing binding with "unknown endpoint" and a 404, which describes
      // a broken deployment as a missing page and sends the operator looking for a route that was
      // never wrong.
      if (!env?.ASSETS) {
        console.error('静态资源绑定缺失：assets.binding 未声明为 ASSETS，页面无法返回');
        return text('静态资源绑定缺失，页面无法返回', 503);
      }
      return applySecurityHeaders(await env.ASSETS.fetch(request));
    }
    const store = storeFor(env);
    if (!store) return json({ error: '榜单服务没有数据库绑定' }, 503);
    try {
      return await handleRequest({
        request,
        env,
        store,
        route: route || '/',
        method: request.method.toUpperCase(),
        url,
      });
    } catch (error) {
      // The message stays here instead of travelling to the page. An internal failure names tables
      // and statements — `D1_ERROR: no such table: …` is what a broken migration produces — and a
      // public page is not the place to publish the shape of the database. The operator reads the
      // Worker log, which is where a single-operator service should be looking anyway.
      console.error('榜单服务内部错误', error);
      return json({ error: '榜单服务内部错误' }, 500);
    }
  },
};
