/**
 * Identity registration.
 *
 * A player has no account and no password: the first upload this machine makes carries a token it
 * minted itself, and registering it is what turns that token into a name on the board. Registering
 * again with the same token is how a player renames themselves, which is why this is one endpoint
 * rather than a create and an update.
 *
 * The name is checked for shape only. Two players may share a name, because the name is not an
 * identifier here — the token is — and a service that refused duplicates would be inventing a
 * namespace problem the design does not have.
 */

import { checkDisplayName, defaultDisplayName } from '../../src/core/leaderboard/index.js';
import { DEFAULT_SETTINGS } from './settings.js';

/**
 * Handle registration and renaming.
 *
 * @param {object} input Input.
 * @param {object} input.store Store.
 * @param {string} input.tokenHash Hash of the presented token.
 * @param {object} input.body Request body.
 * @param {number} input.now Current timestamp.
 * @param {{maxSubjects: number}} [input.settings] Service settings.
 * @returns {Promise<{status: number, body: object}>} Response.
 */
export async function handleIdentity(input) {
  const { store, tokenHash, now, settings } = input;
  const verdict = checkDisplayName(input.body?.name);
  const existing = await store.findSubjectByTokenHash(tokenHash);

  if (!existing) {
    // Registering is the only call that creates a row out of nothing, so it is the only call that has
    // to be bounded: a token is free to mint, which means an anonymous caller could otherwise add
    // rows without limit. A machine that already has an identity never reaches this check —
    // renaming and touching can only happen for a row that exists.
    const limit = Math.max(
      1,
      Math.trunc(Number(settings?.maxSubjects ?? DEFAULT_SETTINGS.maxSubjects) || 0),
    );
    const total = await store.countSubjects();
    if (total >= limit) {
      return {
        status: 503,
        body: { error: '榜单身份数量已达上限，暂时无法登记新的身份（已登记的成绩不受影响）' },
      };
    }
    // A machine that sends no name, or a name that is not usable, still gets on the board: the
    // fallback is derived from the token, so it is stable for this machine and nobody else's.
    const name = verdict.ok ? verdict.value : defaultDisplayName(tokenHash);
    const subject = await store.createSubject({ tokenHash, name, createdAt: now });
    return {
      status: 201,
      body: { name: subject.name, createdAt: subject.createdAt, registered: true },
    };
  }

  if (verdict.ok && verdict.value !== existing.name) {
    await store.renameSubject(existing.id, verdict.value, now);
  }
  await store.touchSubject(existing.id, now);
  return {
    status: 200,
    body: {
      name: verdict.ok ? verdict.value : existing.name,
      createdAt: existing.createdAt,
      registered: true,
    },
  };
}
