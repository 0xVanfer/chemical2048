/**
 * HTTP helpers of the leaderboard service.
 *
 * Three things are small enough to be shared here: how a response is written, how the identity token
 * is read off a request, and how that token is turned into the hash the database stores. Nothing else
 * — routing and the rules live in the service layer.
 *
 * The token is hashed with a plain SHA-256 and no salt. That is a deliberate difference from a
 * password: the token is 32 random bytes minted by the browser, so there is nothing to guess and
 * nothing to reuse, and a slow derivation on every request would only make the boards slower. What
 * the hash buys is that a copy of the database does not contain anything that can be presented as a
 * credential.
 */

/** Prefix mixed into the token before hashing, so a hash from here is not a plain digest. */
const HASH_PREFIX = 'cho2048-token:';

/**
 * Write a JSON response.
 *
 * @param {object} body Response body.
 * @param {number} [status] Status code.
 * @returns {Response} Response.
 */
export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      // Boards and identities are per request and must never be cached by anything in between.
      'cache-control': 'no-store',
      // The body is always JSON; letting a browser decide otherwise is how a JSON document ends up
      // treated as something that can run.
      'x-content-type-options': 'nosniff',
    },
  });
}

/**
 * Write a plain text response.
 *
 * A failure of the service itself still travels as JSON, because the client reads it: the page shows
 * the sentence the service wrote. This one is for the requests that are not the service's to answer
 * at all — a document, which the interface never parses — so the body stays a plain sentence instead
 * of being shaped like an API answer the reader was not expecting.
 *
 * @param {string} body Response body.
 * @param {number} [status] Status code.
 * @returns {Response} Response.
 */
export function text(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      // Never cache a statement about this deployment's health.
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

/**
 * Read the identity token of a request.
 *
 * @param {Request} request Request.
 * @returns {string|null} Token, or null when the header is absent or malformed.
 */
export function extractToken(request) {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+([0-9a-fA-F]{64})$/.exec(header.trim());
  return match ? match[1].toLowerCase() : null;
}

/**
 * Hash a token for storage.
 *
 * @param {string} token Token.
 * @returns {Promise<string>} Hash.
 */
export async function hashToken(token) {
  const data = new TextEncoder().encode(`${HASH_PREFIX}${token}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Read a JSON request body.
 *
 * A body that is absent or malformed reads as an empty object: the handlers validate what they are
 * given, and one shape of failure is easier to reason about than two.
 *
 * @param {Request} request Request.
 * @returns {Promise<object>} Body.
 */
export async function readJson(request) {
  try {
    const text = await request.text();
    if (!text) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Turn a handler result into a response.
 *
 * @param {{status: number, body: object}} result Handler result.
 * @returns {Response} Response.
 */
export function respond(result) {
  return json(result.body, result.status);
}
