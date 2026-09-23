/**
 * Ranking rules of the leaderboard.
 *
 * One result is compared with another by exactly one rule, and that rule is the same everywhere: a
 * round that wasted less is the better round; between two rounds that wasted the same, the shorter
 * one is better; between two rounds that agree on both numbers, neither is better and the two share
 * a rank. This module is the single definition of that rule, and it is deliberately free of any
 * browser or database dependency so the page, the local record store and the service all compare
 * results the same way. Two implementations of "who is first" would eventually disagree, and a
 * disagreement here is invisible: the board would simply show a different order than the game
 * recorded.
 *
 * The waste ratio is carried as an integer in parts per million rather than as a float. A float
 * ratio cannot answer "are these two exactly equal", which is the question the shared-rank rule asks,
 * and two machines that compute the same ratio in floating point are not guaranteed to produce the
 * same sum. The integer is computed from the two raw atom counts once, by whoever receives them.
 */

/** Scale of the integer waste ratio stored and compared everywhere. */
export const WASTE_SCALE = 1000000;

/** Kinds of board the leaderboard offers. */
export const BOARD_KINDS = Object.freeze({
  LEVEL: 'level',
  ENDLESS: 'endless',
  OVERALL: 'overall',
});

/** Rejection codes the service returns for a result it will not accept. */
export const REJECT_CODES = Object.freeze({
  UNKNOWN_LEVEL: 'unknown-level',
  CONFIG_MISMATCH: 'config-mismatch',
  IMPLAUSIBLE: 'implausible',
  // An endless result below the board's admission depth is not a bad result, it is a result the board
  // is not about: endless has no target of its own, and without a floor a board would rank players on
  // how long they played rather than on how little they wasted.
  BELOW_THRESHOLD: 'below-threshold',
});

/** Outcomes of one uploaded result. */
export const REPORT_RESULTS = Object.freeze({
  ACCEPTED: 'accepted',
  IGNORED: 'ignored',
  REJECTED: 'rejected',
});

/**
 * Bound a value to a non negative integer.
 *
 * @param {unknown} value Candidate value.
 * @returns {number} Truncated integer, zero when the value is not a finite number.
 */
function toCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.trunc(number);
}

/**
 * Turn a pair of atom counts into the integer waste ratio.
 *
 * The denominator is every atom the round ever put into play, which is the definition the level lab
 * measures with. A round that never placed an atom has nothing to waste, so its ratio is zero.
 *
 * @param {number} wasted Atoms that disappeared with a tile.
 * @param {number} total Atoms the round placed in total.
 * @returns {number} Waste ratio in parts per million.
 */
export function wastePpm(wasted, total) {
  const denominator = toCount(total);
  if (denominator === 0) return 0;
  // Half up, on integers only: rounding must be a pure function of the two counts, otherwise the
  // same round could be stored with two different ratios by two different machines.
  return Math.floor((toCount(wasted) * WASTE_SCALE * 2 + denominator) / (denominator * 2));
}

/**
 * Compare two results by the ranking rule.
 *
 * @param {{wastePpm: number, steps: number}} left First result.
 * @param {{wastePpm: number, steps: number}} right Second result.
 * @returns {number} Negative when the first ranks higher, positive when the second does, zero for a tie.
 */
export function compareResults(left, right) {
  const leftWaste = Math.max(0, Math.trunc(Number(left?.wastePpm) || 0));
  const rightWaste = Math.max(0, Math.trunc(Number(right?.wastePpm) || 0));
  if (leftWaste !== rightWaste) return leftWaste < rightWaste ? -1 : 1;
  const leftSteps = toCount(left?.steps);
  const rightSteps = toCount(right?.steps);
  if (leftSteps !== rightSteps) return leftSteps < rightSteps ? -1 : 1;
  return 0;
}

/**
 * Whether a new result beats a stored one.
 *
 * A result that ties is not better: storing it would rewrite the achievement time without telling
 * anyone anything new, and the two rounds already share a rank.
 *
 * @param {{wastePpm: number, steps: number}} next Candidate result.
 * @param {{wastePpm: number, steps: number}|null} current Stored result.
 * @returns {boolean} True when the candidate is strictly better.
 */
export function isBetterResult(next, current) {
  if (!current) return true;
  return compareResults(next, current) < 0;
}

/**
 * Give every row in ranking order its rank.
 *
 * Rows must already be in ranking order. Ranks are shared: two rows the comparison calls equal carry
 * the same number, and the next distinct result skips the numbers that were shared (1, 1, 3). This is
 * the whole reason a board's rule has only the keys it has — an extra key such as the achievement
 * time would make ties impossible by construction and quietly turn "the same result" into "the
 * earlier one is better".
 *
 * @param {Array<object>} rows Rows in ranking order.
 * @param {(left: object, right: object) => number} compare Ranking comparison.
 * @returns {Array<object>} The rows with a `rank` field.
 */
export function rankRows(rows, compare) {
  let rank = 0;
  let previous = null;
  return rows.map((row, index) => {
    if (index === 0 || compare(row, previous) !== 0) rank = index + 1;
    previous = row;
    return { ...row, rank };
  });
}

/**
 * Give every row of a board its rank.
 *
 * @param {Array<{wastePpm: number, steps: number}>} rows Rows in ranking order.
 * @returns {Array<object>} The rows with a `rank` field.
 */
export function rankResults(rows) {
  return rankRows(rows, compareResults);
}

/**
 * Count how many rows would rank above another row.
 *
 * The rank of a row is one more than the number of strictly better rows, which is what makes this
 * work for a row that is not on the page it is looked up from. Shared ranks fall out of it: nothing is
 * strictly better than a tied row, so both tied rows report the same number.
 *
 * @param {Array<object>} rows Rows to compare against.
 * @param {object} row Row to place.
 * @param {(left: object, right: object) => number} compare Ranking comparison.
 * @returns {number} One based rank.
 */
export function rankOfRow(rows, row, compare) {
  let better = 0;
  for (const candidate of rows) {
    if (compare(candidate, row) < 0) better += 1;
  }
  return better + 1;
}

/**
 * Count how many rows would rank above a result of a two-key board.
 *
 * @param {Array<{wastePpm: number, steps: number}>} rows Rows to compare against.
 * @param {{wastePpm: number, steps: number}} result Result to place.
 * @returns {number} One based rank.
 */
export function rankOfResult(rows, result) {
  return rankOfRow(rows, result, compareResults);
}

/**
 * Compare two overall rows by their average waste ratio.
 *
 * The average is carried as a sum and a count rather than as a decimal, so the comparison is exact:
 * two players whose averages only look equal are then really equal, and they share a rank. Multiplying
 * across is how a fraction is compared without ever dividing.
 *
 * @param {object} left First row.
 * @param {object} right Second row.
 * @returns {number} Negative when the first wastes less, positive when the second does, zero for a tie.
 */
function compareAverageWaste(left, right) {
  const leftSum = Math.max(0, Math.trunc(Number(left?.wasteSum) || 0));
  const leftCount = Math.max(1, Math.trunc(Number(left?.wasteCount) || 1));
  const rightSum = Math.max(0, Math.trunc(Number(right?.wasteSum) || 0));
  const rightCount = Math.max(1, Math.trunc(Number(right?.wasteCount) || 1));
  const leftScaled = leftSum * rightCount;
  const rightScaled = rightSum * leftCount;
  if (leftScaled === rightScaled) return 0;
  return leftScaled < rightScaled ? -1 : 1;
}

/**
 * Compare two rows of the overall board.
 *
 * The overall board answers "how far has this player got": levels cleared first, then how clean those
 * levels were on average, then the total step count. No difficulty weight is applied — the difficulty
 * score is a measurement taken in the level lab, and it changes whenever the levels are re-measured,
 * so a board built on it would move for reasons that have nothing to do with the players.
 *
 * @param {object} left First row.
 * @param {object} right Second row.
 * @returns {number} Negative when the first ranks higher, positive when the second does, zero for a tie.
 */
export function compareOverall(left, right) {
  const leftCleared = Math.max(0, Math.trunc(Number(left?.cleared) || 0));
  const rightCleared = Math.max(0, Math.trunc(Number(right?.cleared) || 0));
  if (leftCleared !== rightCleared) return leftCleared > rightCleared ? -1 : 1;
  const waste = compareAverageWaste(left, right);
  if (waste !== 0) return waste;
  const leftSteps = Math.max(0, Math.trunc(Number(left?.steps) || 0));
  const rightSteps = Math.max(0, Math.trunc(Number(right?.steps) || 0));
  if (leftSteps !== rightSteps) return leftSteps < rightSteps ? -1 : 1;
  return 0;
}

/**
 * Give every row of the overall board its rank.
 *
 * @param {Array<object>} rows Rows in ranking order.
 * @returns {Array<object>} The rows with a `rank` field.
 */
export function rankOverall(rows) {
  return rankRows(rows, compareOverall);
}

/**
 * Count how many overall rows would rank above another row.
 *
 * @param {Array<object>} rows Rows to compare against.
 * @param {object} row Row to place.
 * @returns {number} One based rank.
 */
export function rankOfOverall(rows, row) {
  return rankOfRow(rows, row, compareOverall);
}

/**
 * Normalise a time window and its row ceiling.
 *
 * @param {object} [range] Range.
 * @param {number|null} [range.from] Inclusive lower bound, null for no bound.
 * @param {number|null} [range.to] Inclusive upper bound, null for no bound.
 * @param {number} [range.maxRows] Upper bound on the rows returned.
 * @returns {{from: number|null, to: number|null, maxRows: number}} Normalised range.
 */
export function normalizeRange(range) {
  const from = Number.isFinite(range?.from) ? Math.trunc(range.from) : null;
  const to = Number.isFinite(range?.to) ? Math.trunc(range.to) : null;
  const maxRows = Math.max(1, Math.trunc(Number(range?.maxRows) || 1));
  return { from, to, maxRows };
}

/**
 * Whether a timestamp falls inside a window.
 *
 * @param {number} achievedAt Timestamp.
 * @param {number|null} from Inclusive lower bound.
 * @param {number|null} to Inclusive upper bound.
 * @returns {boolean} True when inside.
 */
export function inWindow(achievedAt, from, to) {
  const at = Math.trunc(Number(achievedAt) || 0);
  if (from !== null && at < from) return false;
  if (to !== null && at > to) return false;
  return true;
}

/**
 * Format a waste ratio for display.
 *
 * @param {number} ppm Waste ratio in parts per million.
 * @returns {string} Text such as "0%" or "4.17%".
 */
export function formatWasteRatio(ppm) {
  const value = Math.max(0, Number(ppm) || 0) / 10000;
  const text = value.toFixed(2).replace(/\.?0+$/, '');
  return `${text === '' ? '0' : text}%`;
}

/**
 * Build the result a round reports.
 *
 * @param {{wasted: number, total: number, steps: number, achievedAt?: number}} input Raw numbers.
 * @returns {{wastePpm: number, wasted: number, total: number, steps: number, achievedAt: number}} Report.
 */
export function buildResult(input) {
  const wasted = toCount(input?.wasted);
  const total = toCount(input?.total);
  return {
    wastePpm: wastePpm(wasted, total),
    wasted,
    total,
    steps: toCount(input?.steps),
    achievedAt: Math.trunc(Number(input?.achievedAt) || 0),
  };
}

/**
 * Check a reported result against the shape the service accepts.
 *
 * Only the shape is checked. Whether a time was really played is not something the service can
 * establish, and a step floor would need a measurement of how the engine actually merges before it
 * could be trusted, so neither is attempted here: the board is a community board, and its rules say
 * so out loud.
 *
 * @param {object} report Report to check.
 * @param {number} [now] Current timestamp, in milliseconds.
 * @returns {{ok: boolean, code: string|null, reason: string}} Verdict.
 */
export function validateReport(report, now = Date.now()) {
  const reject = (reason) => ({ ok: false, code: REJECT_CODES.IMPLAUSIBLE, reason });
  const wasted = Number(report?.wasted);
  const total = Number(report?.total);
  const steps = Number(report?.steps);
  const achievedAt = Number(report?.achievedAt);
  if (!Number.isInteger(wasted) || wasted < 0) return reject('浪费原子数必须是不小于 0 的整数');
  if (!Number.isInteger(total) || total < 0) return reject('总原子数必须是不小于 0 的整数');
  if (wasted > total) return reject('浪费原子数不能大于总原子数');
  if (!Number.isInteger(steps) || steps < 1) return reject('步数必须是不小于 1 的整数');
  if (!Number.isInteger(achievedAt) || achievedAt <= 0) return reject('达成时间必须是正整数时间戳');
  // A clock that runs ahead of the server is normal; a result from the future is not.
  if (achievedAt > now + 3600000) return reject('达成时间不能是未来');
  return { ok: true, code: null, reason: '' };
}

/**
 * Read the depth of a result that carries one.
 *
 * The endless board stores the depth that was reached, but no ranking rule reads it: the threshold
 * decides whether a round is admitted to the board at all, and the waste ratio decides where it
 * lands. The depth is kept so a reader can see what was built.
 *
 * @param {object} report Report.
 * @returns {number} Depth, zero when the report has none.
 */
export function depthOf(report) {
  return toCount(report?.familyX);
}
