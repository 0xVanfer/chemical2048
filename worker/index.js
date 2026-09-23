/**
 * The leaderboard service.
 *
 * One Worker serves the API and nothing else: the game itself is static, and this entry point is only
 * reached for `/api`. The static assets keep working without it — a deployment that loses the binding
 * loses the boards, not the game.
 *
 * The routing is deliberately a chain of small checks rather than a table of patterns: there are five
 * routes, they are read once here, and a request that matches none of them is answered as an unknown
 * endpoint instead of falling through to the asset handler and returning the 404 page.
 *
 * The store is chosen from the environment. A deployment binds D1; the local development server hands
 * in the in-memory store instead, so the whole service — routing, authentication, rules and reading —
 * runs on a laptop with no database and no network.
 */

import { extractToken, hashToken, json, readJson, respond } from './http.js';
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
 * @param {object} input.store Store.
 * @param {string} input.route Path with the prefix removed.
 * @param {string} input.method Upper case method.
 * @param {URL} input.url Request URL.
 * @returns {Promise<Response>} Response.
 */
async function handleRequest(input) {
  const { request, store, route, method, url } = input;
  const now = Date.now();

  if (route === '/identity' && method === 'POST') {
    const token = extractToken(request);
    if (!token) return json({ error: '缺少身份令牌' }, 401);
    const body = await readJson(request);
    return respond(await handleIdentity({ store, tokenHash: await hashToken(token), body, now }));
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
    const subject = await authenticate(store, request);
    const query = Object.fromEntries(url.searchParams.entries());
    return respond(await handleBoard({ store, query, subject, settings: await readSettings(store) }));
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
   * Serve one API request.
   *
   * @param {Request} request Request.
   * @param {object} env Environment.
   * @returns {Promise<Response>} Response.
   */
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) : null;
    if (route === null || (route !== '' && !route.startsWith('/'))) {
      // Not an API path. The request is handed back to the static assets, so the site behaves exactly
      // as it did without a Worker — including its 404 page, which only the asset handler can serve.
      if (env?.ASSETS) return env.ASSETS.fetch(request);
      return json({ error: '未知的接口' }, 404);
    }
    const store = storeFor(env);
    if (!store) return json({ error: '榜单服务没有数据库绑定' }, 503);
    try {
      return await handleRequest({
        request,
        store,
        route: route || '/',
        method: request.method.toUpperCase(),
        url,
      });
    } catch (error) {
      // The message is passed on because this service has one operator and no secrets in its errors:
      // a board that fails silently is much harder to fix than one that says what broke.
      return json({ error: `榜单服务内部错误：${error?.message ?? error}` }, 500);
    }
  },
};
