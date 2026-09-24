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
 * substances by index, and the user generated spawn rules have to come after everything that can
 * change the library.
 */

import { FOUNDATION_ENTRIES } from './groups/foundation.js?v=04175fa1dd';
import { GAMEPLAY_ENTRIES } from './groups/gameplay.js?v=2eaa5d6c41';
import { LIBRARY_ENTRIES } from './groups/library.js?v=8ca113a00f';
import { SPAWN_ENTRIES } from './groups/spawn.js?v=90a98386f3';
import { SUBSTANCE_ENTRIES } from './groups/substances.js?v=4a7e8d4573';
import { SYSTEM_ENTRIES } from './groups/system.js?v=46fdea98ea';
import { WORLD_ENTRIES } from './groups/world.js?v=be3d76a922';

/** Ordered registry. The order is part of the hash format and must not change casually. */
export const REGISTRY = [
  ...FOUNDATION_ENTRIES,
  ...LIBRARY_ENTRIES,
  ...SUBSTANCE_ENTRIES,
  ...SPAWN_ENTRIES,
  ...GAMEPLAY_ENTRIES,
  ...SYSTEM_ENTRIES,
  ...WORLD_ENTRIES,
];
