/**
 * Local identity: the token that stands for this machine, and the name shown next to its results.
 *
 * There is no account. A player who has never uploaded anything simply plays, and the first time a
 * result is sent, this machine mints a random token, keeps it in local storage and registers it with
 * the service. The token is the whole credential: whoever presents it can upload under that name, so
 * it never leaves the browser except in the request header, and the service stores only its hash.
 *
 * The consequences are stated on the page rather than hidden here: clearing site data, switching
 * browser or switching machine all mean a new identity. Results already uploaded stay on the board,
 * but there is no way to claim them back, because there is nothing but this token to claim them with.
 */

/** Bytes of entropy in a token. */
export const TOKEN_BYTES = 32;

/** Token shape: lowercase hexadecimal. */
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/** Shortest and longest display name a player can set. */
export const NAME_LIMITS = Object.freeze({ min: 2, max: 12 });

/** Characters a display name may contain, after trimming. */
const NAME_PATTERN = /^[\p{Script=Han}A-Za-z0-9 _.-]+$/u;

/**
 * Normalise a display name.
 *
 * The name is the only thing a player chooses about their identity, and it is checked for shape
 * only: two players may pick the same name, because names are not identifiers here — the token is.
 *
 * @param {unknown} name Candidate name.
 * @returns {{ok: boolean, value: string, reason: string}} Verdict.
 */
export function normalizeName(name) {
  const value = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (value.length < NAME_LIMITS.min) return { ok: false, value, reason: `名字至少 ${NAME_LIMITS.min} 个字符` };
  if (value.length > NAME_LIMITS.max) return { ok: false, value, reason: `名字最多 ${NAME_LIMITS.max} 个字符` };
  if (!NAME_PATTERN.test(value)) {
    return { ok: false, value, reason: '名字只能用中文、字母、数字、空格与 _ . -' };
  }
  return { ok: true, value, reason: '' };
}

/**
 * Mint a token.
 *
 * @param {object} [source] Object providing `getRandomValues`, the Web Crypto interface.
 * @returns {string} Token text.
 */
export function createToken(source = globalThis.crypto) {
  if (!source?.getRandomValues) throw new Error('无法生成身份令牌：当前环境没有可用的随机源');
  const bytes = new Uint8Array(TOKEN_BYTES);
  source.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Check a token's shape.
 *
 * @param {unknown} text Candidate token.
 * @returns {boolean} True when the text could be a token.
 */
export function isValidToken(text) {
  return typeof text === 'string' && TOKEN_PATTERN.test(text);
}

/**
 * Derive the name a fresh identity shows up as.
 *
 * The last four digits of the token are used rather than a random word: the name is then stable for
 * a machine, and a player who wants something else changes it once.
 *
 * @param {string} token Token text.
 * @returns {string} Display name.
 */
export function defaultDisplayName(token) {
  return `玩家 ${String(token ?? '').slice(-4)}`;
}

/**
 * Normalise a display name typed by a player.
 *
 * @param {unknown} name Candidate name.
 * @returns {{ok: boolean, value: string, reason: string}} Verdict.
 */
export function checkDisplayName(name) {
  return normalizeName(name);
}
