/**
 * Double tap detection.
 *
 * A double click is the desktop way to ask a tile what it is, and a phone has no double click:
 * two quick taps in the same place is the gesture a player actually makes. The board owns the
 * whole touch surface, so the browser does not synthesise a double click there either. This
 * module holds the timing rule on its own so both the mouse and the touch path can share it, and
 * so the rule can be tested without a browser.
 *
 * Only deliberate taps count. A gesture that turned into a slide settles as a slide, and its
 * release must not be mistaken for a tap, otherwise a quick pair of swipes would open a lesson.
 */

/**
 * Create a double tap detector.
 *
 * @param {object} [options] Detector options.
 * @param {number} [options.interval] Longest gap between two taps, in milliseconds.
 * @param {number} [options.distance] Longest distance between the two taps, in pixels.
 * @param {() => number} [options.now] Clock, injected for tests.
 * @returns {{ tap: (point: {x: number, y: number}) => boolean, reset: () => void }} Detector.
 */
export function createDoubleTapDetector(options = {}) {
  const interval = options.interval ?? 320;
  const distance = options.distance ?? 44;
  const now = options.now ?? (() => Date.now());
  let last = null;

  return {
    tap(point) {
      const time = now();
      const matched = last !== null
        && time - last.time <= interval
        && Math.abs(point.x - last.x) <= distance
        && Math.abs(point.y - last.y) <= distance;
      // A matched pair is consumed: three taps are one lesson, not two.
      last = matched ? null : { x: point.x, y: point.y, time };
      return matched;
    },
    reset() {
      last = null;
    },
  };
}
