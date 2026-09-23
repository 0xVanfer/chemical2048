/**
 * Board paging.
 *
 * A board is answered in one shape whatever it ranks: the rows are put in ranking order, given their
 * shared ranks, cut to a page, and the viewer's own row is looked up among all of them rather than on
 * the page — a player who is on page 7 of the board should still be told where they stand. The `total`
 * is the number of ranked rows, which is the number of players on the board, not the number of rows
 * the page shows.
 *
 * The order used to cut a page has one extra key after the ranking one: the subject id. It never
 * affects a rank — two rows it separates are tied by every ranked key and therefore share a rank — it
 * only makes the sequence of rows stable, so that paging through a board cannot repeat or skip a row.
 * A tie broken differently on two requests would show the same player twice and hide another.
 */

/**
 * Parse the window query parameter.
 *
 * @param {unknown} value Query value.
 * @returns {{key: string, from: number|null, to: number|null}|null} Window, or null when malformed.
 */
export function parseWindow(value) {
  const text = String(value ?? 'all');
  if (text === 'all' || text === '') return { key: 'all', from: null, to: null };
  const match = /^(\d{4})-(\d{2})$/.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return {
    key: `${match[1]}-${match[2]}`,
    // Windows are UTC calendar months: a board is read by players in every time zone, and a boundary
    // that moves with the reader would give two readers two different boards from one dataset.
    from: Date.UTC(year, month - 1, 1),
    to: Date.UTC(year, month, 1) - 1,
  };
}

/**
 * Build one page of a board.
 *
 * @param {object} input Input.
 * @param {object[]} input.rows Candidate rows.
 * @param {(left: object, right: object) => number} input.compare Ranking comparison.
 * @param {(rows: object[], compare: Function) => object[]} input.rank Ranks the rows.
 * @param {number} input.page Requested page, one based.
 * @param {number} input.pageSize Rows per page.
 * @param {number|null} [input.subjectId] Viewer, for their own rank.
 * @param {(row: object) => object} [input.present] Turns a ranked row into what is sent to the client.
 * @returns {{rows: object[], total: number, page: number, pageCount: number, pageSize: number, own: object|null}} Page.
 */
export function buildPage(input) {
  const pageSize = Math.max(1, Math.trunc(Number(input.pageSize) || 1));
  const sorted = [...input.rows].sort((left, right) => {
    const verdict = input.compare(left, right);
    if (verdict !== 0) return verdict;
    return Math.trunc(left.subjectId) - Math.trunc(right.subjectId);
  });
  const ranked = input.rank(sorted, input.compare);
  const total = ranked.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.trunc(Number(input.page) || 1)), pageCount);
  const present = input.present ?? ((row) => ({ ...row }));
  const slice = ranked.slice((page - 1) * pageSize, page * pageSize).map(present);
  const ownRow = input.subjectId ? ranked.find((row) => row.subjectId === input.subjectId) ?? null : null;
  return {
    rows: slice,
    total,
    page,
    pageCount,
    pageSize,
    own: ownRow ? { ...present(ownRow), rank: ownRow.rank } : null,
  };
}
