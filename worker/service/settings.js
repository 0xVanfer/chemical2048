/**
 * Service settings, read from the database rather than from the environment.
 *
 * These are game rules that an operator changes while the service runs: whether the boards are open,
 * how many rows a page shows, and how many rows one board may be read from. They live in a table
 * because changing them should not require a deployment — the same reason the game keeps its
 * configuration in a shareable ID rather than in a build.
 *
 * A malformed value is a broken deployment, not a reason to fail a request: every value is clamped
 * into a range that keeps the service working, and the defaults are the values the service was
 * designed around.
 */

/** Settings as they are when the table holds nothing. */
export const DEFAULT_SETTINGS = Object.freeze({
  boardOpen: 'true',
  pageSize: '50',
  maxRows: '5000',
  maxSubjects: '20000',
});

/**
 * Read one integer setting within bounds.
 *
 * @param {object} store Store.
 * @param {string} key Setting key.
 * @param {number} min Lower bound.
 * @param {number} max Upper bound.
 * @returns {Promise<number>} Value.
 */
async function readInteger(store, key, min, max) {
  const raw = await store.readSetting(key, DEFAULT_SETTINGS[key]);
  const value = Math.trunc(Number(raw));
  if (!Number.isFinite(value)) return Math.trunc(Number(DEFAULT_SETTINGS[key]));
  return Math.min(Math.max(value, min), max);
}

/**
 * Read every setting the service needs for one request.
 *
 * @param {object} store Store.
 * @returns {Promise<{boardOpen: boolean, pageSize: number, maxRows: number, maxSubjects: number}>} Settings.
 */
export async function readSettings(store) {
  const boardOpen = await store.readSetting('boardOpen', DEFAULT_SETTINGS.boardOpen);
  return {
    boardOpen: String(boardOpen) !== 'false',
    pageSize: await readInteger(store, 'pageSize', 1, 200),
    maxRows: await readInteger(store, 'maxRows', 100, 100000),
    // The ceiling on identities is the cost control that needs no other infrastructure: registering
    // is the only thing an anonymous caller can create, and this bounds how much of it they can. The
    // lower bound is one rather than a "sensible" number, because an operator who wants to close
    // registration without going dark sets it to what is already there.
    maxSubjects: await readInteger(store, 'maxSubjects', 1, 1000000),
  };
}
