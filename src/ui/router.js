/**
 * Hash router.
 *
 * The interface has five top level surfaces and they are mutually exclusive: `#/home` is the menu,
 * `#/levels` picks a finite level, `#/play` is the round itself, `#/leaderboard` is the boards and
 * this machine's own results, and `#/settings` is everything that configures it. Settings used to be
 * layered over the running board, which hid the board and made the two impossible to tell apart;
 * routing them as separate pages makes it structurally impossible for any two of them to share the
 * screen, and it gives the browser back button the behaviour a player expects on a phone.
 *
 * The leaderboard has an address of its own for the same reason the catalogue has one: it is a place
 * a player goes to, it is reached both from the menu and from the board, and it is where the only
 * thing that leaves this machine is sent from.
 *
 * Choosing a level has an address of its own because it is a real decision rather than a menu item:
 * it has its own depth (a level is described by its supply, its goal and its record), it is reached
 * from the menu and left back to it, and the menu stays a menu while the catalogue grows.
 *
 * The address a fresh visit carries has no route at all, and that lands on the menu: a round is
 * something a player starts by choosing it.
 *
 * The router is a pure parser plus a small shell: `parseRoute`, `routeHash` and `parentRoute` are
 * total functions that can be tested without a document, and `createRouter` only deals with emitting
 * a route once per hash change.
 */

/** Routes of the five surfaces. */
const ROUTES = Object.freeze({
  home: Object.freeze({ name: 'home', section: null }),
  levels: Object.freeze({ name: 'levels', section: null }),
  play: Object.freeze({ name: 'play', section: null }),
  leaderboard: Object.freeze({ name: 'leaderboard', section: null }),
  settings: Object.freeze({ name: 'settings', section: null }),
});

/**
 * Parse a location hash into a route.
 *
 * @param {string} hash Location hash such as "#/settings/substances".
 * @returns {{ name: 'home'|'levels'|'play'|'leaderboard'|'settings', section: string|null }} Parsed route.
 */
export function parseRoute(hash) {
  const text = String(hash ?? '')
    .replace(/^#/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  if (text === '') return { ...ROUTES.home };
  const [head, tail, ...rest] = text.split('/');
  if (rest.length > 0) return { ...ROUTES.home };
  if (head === 'levels') return { ...ROUTES.levels };
  if (head === 'play') return { ...ROUTES.play };
  if (head === 'leaderboard') return { ...ROUTES.leaderboard };
  if (head !== 'settings') return { ...ROUTES.home };
  let section = null;
  if (tail) {
    try {
      section = decodeURIComponent(tail);
    } catch {
      section = tail;
    }
  }
  return { name: 'settings', section: section || null };
}

/**
 * Render a route back into a hash.
 *
 * @param {{ name: string, section?: string|null }} route Route.
 * @returns {string} Hash text.
 */
export function routeHash(route) {
  if (route?.name === 'settings') {
    return route.section ? `#/settings/${encodeURIComponent(route.section)}` : '#/settings';
  }
  if (route?.name === 'levels') return '#/levels';
  if (route?.name === 'play') return '#/play';
  if (route?.name === 'leaderboard') return '#/leaderboard';
  return '#/home';
}

/**
 * Create a router bound to the address bar.
 *
 * The route is emitted once per distinct hash, so a browser that fires `hashchange` after the
 * router already navigated does not render the same view twice. Both the hash accessors and the
 * change subscription can be injected, which is what lets the router be exercised without a
 * document.
 *
 * @param {object} input Router input.
 * @param {(route: { name: string, section: string|null }) => void} input.onRoute Route handler.
 * @param {() => string} [input.readHash] Reads the current hash.
 * @param {(hash: string) => void} [input.writeHash] Writes a hash.
 * @param {(handler: () => void) => void} [input.subscribe] Subscribes to hash changes.
 * @returns {{ start: () => void, go: (route: object) => void, stop: () => void, current: () => object }} Router.
 */
export function createRouter(input) {
  const readHash = input.readHash ?? (() => window.location.hash);
  const writeHash = input.writeHash ?? ((hash) => {
    window.location.hash = hash;
  });
  const subscribe = input.subscribe ?? ((handler) => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    window.addEventListener('hashchange', handler);
  });
  let emitted = null;

  /**
   * Emit a route when it differs from the last emitted one.
   *
   * @param {{ name: string, section: string|null }} route Route.
   * @returns {void}
   */
  function emit(route) {
    const hash = routeHash(route);
    if (hash === emitted) return;
    emitted = hash;
    input.onRoute(route);
  }

  /**
   * Navigate to a route.
   *
   * @param {object|string} route Route object or section name.
   * @returns {void}
   */
  function go(route) {
    const next = typeof route === 'string' ? { name: 'settings', section: route } : route;
    writeHash(routeHash(next));
    emit(next);
  }

  return {
    start() {
      emit(parseRoute(readHash()));
      subscribe(() => emit(parseRoute(readHash())));
    },
    go,
    stop() {
      emitted = null;
    },
    current() {
      return parseRoute(readHash());
    },
  };
}
