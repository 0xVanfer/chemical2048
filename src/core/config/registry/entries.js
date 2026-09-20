/**
 * The ordered registry.
 *
 * Encoding walks this list from top to bottom and appends the ternary digits of each entry;
 * decoding walks the same list and consumes digits in the same order. That fixed order is what makes
 * a configuration hash reproducible and reversible, so the list is assembled here from group modules
 * purely to keep each file readable — the sequence itself must not change casually.
 *
 * The order is not alphabetical and not grouped by key prefix: a step may only address what an
 * earlier step has already produced. The library build step has to precede every step that refers to
 * substances by index, the reaction table build has to precede the rule states, and the user
 * generated spawn rules have to come after everything that can change the library.
 */

import { FOUNDATION_ENTRIES } from './groups/foundation.js';
import { GAMEPLAY_ENTRIES } from './groups/gameplay.js';
import { LIBRARY_ENTRIES } from './groups/library.js';
import { REACTION_ENTRIES } from './groups/reactions.js';
import { SPAWN_ENTRIES } from './groups/spawn.js';
import { SUBSTANCE_ENTRIES } from './groups/substances.js';
import { SYSTEM_ENTRIES } from './groups/system.js';

/** Ordered registry. The order is part of the hash format and must not change casually. */
export const REGISTRY = [
  ...FOUNDATION_ENTRIES,
  ...LIBRARY_ENTRIES,
  ...SUBSTANCE_ENTRIES,
  ...SPAWN_ENTRIES,
  ...REACTION_ENTRIES,
  ...GAMEPLAY_ENTRIES,
  ...SYSTEM_ENTRIES,
];
