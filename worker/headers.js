/**
 * Security response headers.
 *
 * The site is static and self-contained, so the policy can be strict at no cost: every script and
 * stylesheet is same origin, there is no inline script, no form, no frame and no third party
 * request. Two of these headers are worth spelling out, because their absence is invisible:
 *
 * - `content-security-policy` is the second line of defence behind the interface. Nothing in this
 *   codebase builds HTML out of player input, and the policy is what keeps that fact from being the
 *   only thing between a future mistake and the identity token in local storage — a token is as good
 *   as an account here, since presenting it is all it takes to upload under that name.
 * - `frame-ancestors` (plus `x-frame-options` for browsers that predate it) stops any other site from
 *   embedding the game, where a click on the board can be made to land on something else.
 *
 * They are applied to documents. A module or a stylesheet gains nothing from a policy about what a
 * document may load; `nosniff`, the one header that does matter for a script, goes on everything.
 *
 * The Worker only sees the requests `assets.run_worker_first` routes to it, which is the API and the
 * documents — see wrangler.jsonc for why modules and stylesheets are deliberately not in that list.
 */

/** Policy for documents. Everything the interface loads is same origin. */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Headers every response carries. */
const COMMON_HEADERS = Object.freeze({
  'x-content-type-options': 'nosniff',
});

/** Headers a document carries on top of those. */
const DOCUMENT_HEADERS = Object.freeze({
  'content-security-policy': CONTENT_SECURITY_POLICY,
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), geolocation=(), microphone=(), payment=(), usb=()',
  // The site is only reachable over HTTPS, and saying so for a year keeps the first plain request of
  // a returning visitor from being the one that can be intercepted.
  'strict-transport-security': 'max-age=31536000',
  'x-frame-options': 'DENY',
});

/**
 * Add the security headers to a response, keeping everything it already carried.
 *
 * @param {Response} response Response from the asset handler.
 * @returns {Response} Response with the headers applied.
 */
export function applySecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(COMMON_HEADERS)) headers.set(name, value);
  if ((headers.get('content-type') ?? '').includes('text/html')) {
    for (const [name, value] of Object.entries(DOCUMENT_HEADERS)) headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Every header this module sets, exported for the tests and the deployment check. */
export const SECURITY_HEADERS = Object.freeze({
  ...COMMON_HEADERS,
  ...DOCUMENT_HEADERS,
});
