/**
 * Limits the client and the service have to agree about.
 *
 * These are not rules of the game and not settings: they describe the shape of one request on the
 * wire. Both ends read the number from here rather than each keeping a copy, because a limit only
 * one side knows about is a limit the other side violates — the client splits an upload to fit, and
 * the service refuses anything larger, so the two have to be the same number.
 */

/** How many results one upload request may carry. */
export const MAX_ITEMS_PER_UPLOAD = 100;
