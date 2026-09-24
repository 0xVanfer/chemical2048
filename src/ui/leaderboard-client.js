/**
 * Leaderboard client.
 *
 * Everything that leaves this machine for the leaderboard goes through here, and nothing in here can
 * break the game: every call answers with `{ ok, data, error }` instead of throwing, a failure only
 * leaves a marker behind, and the next visit to the menu tries again. The game is offline first — the
 * local records are the authority, and uploading is a copy.
 *
 * Two things are deliberately not the client's business. It does not decide what a result is worth:
 * the comparison rule is imported from the shared core, and the service applies the same one. And it
 * does not decide what is admissible: the whitelist lives in the shared core too, so the page can
 * show what will be accepted before anything is sent.
 *
 * The identity is minted on first use. There is no account to sign into, which is why the token is
 * created here and kept in local storage, and why the page has to say out loud that clearing this
 * browser's data means losing it.
 */

import { buildResult } from '../core/leaderboard/rules.js?v=7c43712631';
import { boardOf } from '../core/leaderboard/boards.js?v=8ffb0b1ad1';
import { MAX_ITEMS_PER_UPLOAD } from '../core/leaderboard/limits.js?v=a6997c099a';
import { checkDisplayName, createToken, defaultDisplayName } from '../core/leaderboard/token.js?v=2e03c05e3f';
import {
  clearPending,
  readEndlessRecords,
  readIdentity,
  readLevelRecords,
  readPending,
  writeIdentity,
  writePending,
} from './storage.js?v=40a6865ed7';

/** Default location of the service. */
const DEFAULT_BASE = '/api';

/**
 * How long one request may take before it is abandoned, in milliseconds.
 *
 * Every call carries a deadline of its own. A service that accepts the connection and then never
 * answers would otherwise leave the leaderboard page on its loading line for as long as the tab
 * stays open: the page learns that nothing is coming only from the call returning, and a request
 * that never settles never returns. The same deadline covers the upload a cleared level fires.
 */
const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Build the upload payload from the local records.
 *
 * Results whose time cannot be read are dropped: a result with no time cannot be placed in a monthly
 * window and the service would reject it anyway.
 *
 * @param {object} [records] Records to send.
 * @param {Record<string, object>} [records.levels] Level records.
 * @param {Record<string, object>} [records.endless] Endless records.
 * @returns {{levels: object[], endless: object[]}} Payload.
 */
export function buildUploadPayload(records = {}) {
  const levels = records.levels ?? readLevelRecords();
  const endless = records.endless ?? readEndlessRecords();
  const stamp = (iso) => {
    const parsed = Date.parse(String(iso ?? ''));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  return {
    levels: Object.entries(levels)
      .map(([key, record]) => ({
        key,
        configId: record.configId,
        wasted: record.wasted,
        total: record.total,
        steps: record.steps,
        achievedAt: stamp(record.clearedAt),
      }))
      .filter((item) => item.achievedAt > 0),
    endless: Object.entries(endless)
      .map(([key, record]) => ({
        key,
        configId: record.configId,
        familyX: record.familyX,
        wasted: record.wasted,
        total: record.total,
        steps: record.steps,
        achievedAt: stamp(record.achievedAt),
      }))
      .filter((item) => item.achievedAt > 0),
  };
}

/**
 * Read the local result of one board.
 *
 * This is what the leaderboard page shows next to the rows it pulled: the number on this machine,
 * whether or not it has ever been uploaded.
 *
 * @param {object} board Board entry from the whitelist.
 * @returns {{wastePpm: number, wasted: number, total: number, steps: number, familyX: number}|null} Result, or null.
 */
export function localResultOf(board) {
  if (!board) return null;
  if (board.kind === 'level') {
    const record = readLevelRecords()[board.key];
    if (!record) return null;
    return { ...buildResult(record), familyX: 0 };
  }
  const record = readEndlessRecords()[board.key];
  if (!record) return null;
  return { ...buildResult(record), familyX: record.familyX };
}

/**
 * Read the local identity, minting it when there is none.
 *
 * @returns {{token: string, name: string, registeredAt: number}} Identity.
 */
function ensureIdentity() {
  const stored = readIdentity();
  if (stored) return stored;
  const token = createToken();
  const identity = { token, name: defaultDisplayName(token), registeredAt: 0 };
  writeIdentity(identity);
  return identity;
}

/**
 * Create a leaderboard client.
 *
 * @param {object} [input] Client input.
 * @param {string} [input.apiBase] Base path of the service.
 * @param {number} [input.timeoutMs] Deadline of one request, in milliseconds.
 * @param {typeof fetch} [input.fetchImpl] Request implementation, for tests.
 * @returns {object} Client.
 */
export function createLeaderboardClient(input = {}) {
  const base = input.apiBase ?? DEFAULT_BASE;
  const timeoutMs = Number.isFinite(input.timeoutMs) ? Number(input.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const send = input.fetchImpl ?? ((url, init) => globalThis.fetch(url, init));

  /**
   * Await a request, giving up after a deadline.
   *
   * The deadline is enforced around the call rather than inside the request implementation, so it
   * holds whatever that implementation does with an abort signal — and a test double that ignores
   * signals entirely still cannot make the caller wait forever. A real request is also told to give
   * up, so an abandoned call does not keep a connection open behind a page that has moved on.
   *
   * @param {Promise<object>} promise Request in flight.
   * @param {AbortController|null} controller Controller whose signal the request was given.
   * @returns {Promise<object>} Response.
   */
  function withDeadline(promise, controller) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        controller?.abort?.();
        const seconds = Math.max(1, Math.round(timeoutMs / 1000));
        reject(Object.assign(new Error(`榜单服务 ${seconds} 秒没有响应`), { name: 'AbortError' }));
      }, timeoutMs);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  /**
   * Read a JSON body without failing on an empty or malformed one.
   *
   * @param {object} response Response.
   * @returns {Promise<object|null>} Parsed body or null.
   */
  async function readBody(response) {
    try {
      const text = await response.text();
      if (!text) return null;
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  /**
   * Perform one request.
   *
   * @param {string} path Path under the base.
   * @param {object} [options] Request options.
   * @param {string} [options.method] HTTP method.
   * @param {object} [options.body] JSON body.
   * @param {string} [options.token] Identity token.
   * @returns {Promise<{ok: boolean, data?: object|null, status?: number, error?: string}>} Result.
   */
  async function request(path, options = {}) {
    try {
      const init = { method: options.method ?? 'GET', headers: {} };
      if (options.token) init.headers.Authorization = `Bearer ${options.token}`;
      if (options.body !== undefined) {
        init.headers['content-type'] = 'application/json';
        init.body = JSON.stringify(options.body);
      }
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      if (controller) init.signal = controller.signal;
      const response = await withDeadline(send(`${base}${path}`, init), controller);
      if (!response || typeof response.ok !== 'boolean') {
        return { ok: false, error: '榜单服务没有响应' };
      }
      const data = await readBody(response);
      if (!response.ok) {
        return {
          ok: false,
          status: response.status,
          error: data?.error ?? `榜单服务返回 ${response.status}`,
        };
      }
      return { ok: true, status: response.status, data };
    } catch (error) {
      // A deadline that expired already carries the sentence the player should read; anything else
      // is the connection failing, which is a different thing to say.
      if (error?.name === 'AbortError') return { ok: false, error: error.message };
      return { ok: false, error: `连不上榜单服务：${error?.message ?? error}` };
    }
  }

  /**
   * Register this machine's identity, or refresh the name it is registered under.
   *
   * @param {object} [options] Options.
   * @param {string} [options.name] Name to register.
   * @returns {Promise<{ok: boolean, identity?: object, error?: string}>} Result.
   */
  async function register(options = {}) {
    const identity = ensureIdentity();
    const name = options.name ?? identity.name;
    const response = await request('/identity', {
      method: 'POST',
      body: { name },
      token: identity.token,
    });
    if (!response.ok) return { ok: false, error: response.error };
    const stored = {
      token: identity.token,
      name: String(response.data?.name ?? name),
      registeredAt: Date.now(),
    };
    writeIdentity(stored);
    return { ok: true, identity: stored };
  }

  /**
   * Split a payload into batches the service will accept.
   *
   * The whole local record set is sent on every upload, so the payload grows with how much this
   * machine has played. One request carries at most `MAX_ITEMS_PER_UPLOAD` entries and the service
   * refuses a batch that is larger instead of trimming it, so without this split a machine holding
   * more records than that could never upload any of them.
   *
   * @param {{levels: object[], endless: object[]}} payload Payload.
   * @returns {Array<{levels: object[], endless: object[]}>} Batches, each within the limit.
   */
  function splitBatches(payload) {
    const queue = [
      ...payload.levels.map((item) => ({ kind: 'levels', item })),
      ...payload.endless.map((item) => ({ kind: 'endless', item })),
    ];
    const batches = [];
    for (let index = 0; index < queue.length; index += MAX_ITEMS_PER_UPLOAD) {
      const slice = queue.slice(index, index + MAX_ITEMS_PER_UPLOAD);
      batches.push({
        levels: slice.filter((entry) => entry.kind === 'levels').map((entry) => entry.item),
        endless: slice.filter((entry) => entry.kind === 'endless').map((entry) => entry.item),
      });
    }
    return batches;
  }

  /**
   * Upload every local result.
   *
   * The whole record set is sent every time, in as many requests as it takes. Uploading is idempotent
   * — the service keeps the better of the two — so a re-send after a failure cannot do damage, and
   * there is no bookkeeping to get wrong. A batch that fails stops the sequence and leaves the marker
   * behind: the next attempt starts from the beginning, which is the point of sending everything.
   *
   * @param {object} [records] Records to send, defaulting to the stored ones.
   * @returns {Promise<{ok: boolean, data?: object, error?: string}>} Result.
   */
  async function uploadProgress(records = {}) {
    const payload = buildUploadPayload(records);
    if (payload.levels.length === 0 && payload.endless.length === 0) {
      clearPending();
      return { ok: true, data: { levels: [], endless: [], skipped: true } };
    }
    const registration = await register();
    if (!registration.ok) {
      writePending(registration.error);
      return { ok: false, error: registration.error };
    }
    const identity = ensureIdentity();
    const levels = [];
    const endless = [];
    const summary = { accepted: 0, ignored: 0, rejected: 0 };
    for (const batch of splitBatches(payload)) {
      const response = await request('/progress', {
        method: 'POST',
        body: batch,
        token: identity.token,
      });
      if (!response.ok) {
        writePending(response.error);
        return { ok: false, error: response.error };
      }
      levels.push(...(Array.isArray(response.data?.levels) ? response.data.levels : []));
      endless.push(...(Array.isArray(response.data?.endless) ? response.data.endless : []));
      for (const key of Object.keys(summary)) {
        summary[key] += Number(response.data?.summary?.[key] ?? 0);
      }
    }
    clearPending();
    return { ok: true, data: { levels, endless, summary } };
  }

  /**
   * Retry an upload that failed earlier.
   *
   * @returns {Promise<{ok: boolean, skipped?: boolean, error?: string}>} Result.
   */
  async function retryPending() {
    if (!readPending()) return { ok: true, skipped: true };
    return uploadProgress();
  }

  /**
   * Fetch one page of a board.
   *
   * @param {object} query Query.
   * @param {string} query.board Board kind.
   * @param {string} [query.key] Board key, omitted for the overall board.
   * @param {string} [query.window] `all` or a `YYYY-MM` month.
   * @param {number} [query.page] One based page number.
   * @returns {Promise<{ok: boolean, data?: object, error?: string}>} Result.
   */
  async function fetchBoard(query) {
    const params = new URLSearchParams();
    params.set('board', String(query?.board ?? 'level'));
    if (query?.key) params.set('key', String(query.key));
    if (query?.window) params.set('window', String(query.window));
    params.set('page', String(Math.max(1, Math.trunc(Number(query?.page) || 1))));
    const identity = readIdentity();
    return request(`/leaderboard?${params.toString()}`, { token: identity?.token });
  }

  /**
   * Fetch this machine's own results and ranks.
   *
   * The identity is minted on this machine and only a first upload registers it with the service, so
   * a browser that has never uploaded anything asks about a token the service has never seen. That is
   * not an error the player can act on: there is no sign-in to go and do. The refusal is therefore
   * answered here — register the identity, then ask again — which is what turns "my results" into the
   * empty state it should have been from the start.
   *
   * @returns {Promise<{ok: boolean, data?: object, error?: string}>} Result.
   */
  async function fetchMine() {
    const identity = readIdentity();
    if (!identity) return { ok: true, data: { name: '', registered: false, levels: [], endless: [], overall: null } };
    const first = await request('/progress/mine', { token: identity.token });
    if (first.ok || first.status !== 401) return first;
    const registration = await register();
    if (!registration.ok) return first;
    return request('/progress/mine', { token: registration.identity.token });
  }

  /**
   * Set the name this machine uploads under.
   *
   * The name is written locally first: it is a wish until the service confirms it, and a player who
   * is offline should still see their choice kept.
   *
   * @param {string} name Name to use.
   * @returns {Promise<{ok: boolean, name?: string, error?: string}>} Result.
   */
  async function setDisplayName(name) {
    const verdict = checkDisplayName(name);
    if (!verdict.ok) return { ok: false, error: verdict.reason };
    const identity = ensureIdentity();
    writeIdentity({ ...identity, name: verdict.value });
    const response = await register({ name: verdict.value });
    if (response.ok) return { ok: true, name: verdict.value };
    return { ok: true, name: verdict.value, error: response.error };
  }

  /**
   * Describe what this machine has to send and whether the last attempt went through.
   *
   * @returns {{identity: object, pending: object|null, payload: object, hasResults: boolean}} State.
   */
  function uploadState() {
    const identity = ensureIdentity();
    const payload = buildUploadPayload();
    return {
      identity,
      pending: readPending(),
      payload,
      hasResults: payload.levels.length + payload.endless.length > 0,
    };
  }

  return {
    ensureIdentity,
    fetchBoard,
    fetchMine,
    register,
    retryPending,
    setDisplayName,
    uploadProgress,
    uploadState,
  };
}

/**
 * Report whether a local record can still be uploaded.
 *
 * A record that was made before a level's parameters changed belongs to the previous version of that
 * board. It stays valid — the old board keeps its history — but it is not the board the page shows by
 * default, and saying so is better than uploading it under the wrong key.
 *
 * @param {{key: string, configId: string}} record Local record.
 * @param {string} kind Board kind.
 * @returns {boolean} True when the record matches the current version of its board.
 */
export function isCurrentVersion(record, kind) {
  const board = boardOf(kind, record?.key);
  return Boolean(board) && board.configId === record?.configId;
}
