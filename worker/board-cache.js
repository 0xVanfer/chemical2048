/**
 * Board read caching.
 *
 * Reading a board is public and repetitive: a reader pages through the same rows, and this is the
 * only part of the service whose cost other people's traffic can multiply. A short lived cache in
 * front of the database is the cheapest way to keep that from being one query per request.
 *
 * Two rules keep it honest. A request that carries an identity token is never cached, because its
 * answer contains that reader's own row and one reader's response must never be handed to another.
 * And the window is short enough that a player who has just uploaded still finds themselves on the
 * board a moment later, which is the only thing a reader would notice if it were longer.
 */

/** How long a board page may be reused, in seconds. */
export const BOARD_CACHE_SECONDS = 30;

/**
 * Find the cache this deployment can use.
 *
 * The Cache API is part of the Workers runtime and absent from the Node test runner, and a
 * deployment may hand in its own cache, which is how the caching path is exercised without it.
 *
 * @param {object} env Worker environment.
 * @returns {object|null} Cache, or null when the runtime has none.
 */
export function cacheFor(env) {
  if (env?.BOARD_CACHE) return env.BOARD_CACHE;
  if (typeof caches !== 'undefined' && caches?.default) return caches.default;
  return null;
}

/**
 * Build the cache key of a request.
 *
 * The parameters are sorted so that two spellings of the same board — the page a link happens to
 * carry and the page the interface asks for — are one entry rather than two.
 *
 * @param {Request} request Request.
 * @returns {Request} Key.
 */
export function boardCacheKey(request) {
  const url = new URL(request.url);
  url.searchParams.sort();
  return new Request(url.toString(), { method: 'GET' });
}

/**
 * Store a board answer for a short while.
 *
 * @param {object} cache Cache.
 * @param {Request} key Cache key.
 * @param {Response} response Response to store.
 * @returns {Promise<void>} Resolves when stored, or immediately when the cache refuses it.
 */
export async function storeBoard(cache, key, response) {
  const copy = response.clone();
  // Every other answer carries `no-store`, because an identity answer must never be reused. A board
  // is the one response that is meant to be, so the copy carries its own policy instead.
  copy.headers.set('cache-control', `public, max-age=${BOARD_CACHE_SECONDS}`);
  try {
    await cache.put(key, copy);
  } catch {
    // A cache that refuses an entry costs a query, not a request: the answer has already been built
    // and is on its way back to the reader.
  }
}
