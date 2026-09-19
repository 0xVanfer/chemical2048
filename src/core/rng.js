/**
 * Deterministic pseudo random number generator.
 *
 * The generator is a small, fast, seedable 32 bit PRNG so that a seed fully determines
 * a game: bag shuffling, spawn picks and any other randomness become reproducible,
 * which is what the mechanical tests rely on. It is not used for anything security
 * related.
 */

/**
 * Hash an arbitrary string into a 32 bit unsigned integer seed.
 *
 * @param {string} text Seed text.
 * @returns {number} Unsigned 32 bit seed.
 */
export function hashSeed(text) {
  let hash = 2166136261 >>> 0;
  const source = String(text);
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

/** Small seedable PRNG with a mulberry32 core. */
export class Rng {
  /**
   * @param {number|string} [seed] Numeric seed or text seed.
   */
  constructor(seed = 1) {
    const numeric = typeof seed === 'number' ? seed : hashSeed(seed);
    this.state = (Number.isFinite(numeric) ? numeric : 1) >>> 0;
    if (this.state === 0) this.state = 0x9e3779b9;
  }

  /**
   * Draw the next raw 32 bit unsigned integer.
   *
   * @returns {number} Unsigned 32 bit integer.
   */
  nextUint32() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let value = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return (value ^ (value >>> 14)) >>> 0;
  }

  /**
   * Draw a float in [0, 1).
   *
   * @returns {number} Uniform float.
   */
  nextFloat() {
    return this.nextUint32() / 4294967296;
  }

  /**
   * Draw an integer in [min, max] inclusive.
   *
   * @param {number} min Lower bound.
   * @param {number} max Upper bound.
   * @returns {number} Random integer.
   */
  nextInt(min, max) {
    if (max <= min) return min;
    return min + Math.floor(this.nextFloat() * (max - min + 1));
  }

  /**
   * In place Fisher-Yates shuffle.
   *
   * @template T
   * @param {T[]} items Array to shuffle.
   * @returns {T[]} The same array instance, shuffled.
   */
  shuffle(items) {
    for (let index = items.length - 1; index > 0; index -= 1) {
      const swap = this.nextInt(0, index);
      const temporary = items[index];
      items[index] = items[swap];
      items[swap] = temporary;
    }
    return items;
  }

  /**
   * Pick an index according to a weight table.
   *
   * @param {number[]} weights Non negative weights.
   * @returns {number} Chosen index, or -1 when all weights are zero.
   */
  pickWeightedIndex(weights) {
    const total = weights.reduce((sum, value) => sum + Math.max(0, value), 0);
    if (total <= 0) return -1;
    let threshold = this.nextFloat() * total;
    for (let index = 0; index < weights.length; index += 1) {
      threshold -= Math.max(0, weights[index]);
      if (threshold < 0) return index;
    }
    return weights.length - 1;
  }
}

/**
 * Serializable snapshot of a generator state.
 *
 * @param {Rng} rng Generator instance.
 * @returns {number} Current internal state.
 */
export function rngState(rng) {
  return rng.state >>> 0;
}

/**
 * Restore a generator from a snapshot.
 *
 * @param {number} state Internal state produced by rngState.
 * @returns {Rng} Restored generator.
 */
export function rngFromState(state) {
  const rng = new Rng(1);
  rng.state = state >>> 0;
  return rng;
}
