/**
 * Layout measurement.
 *
 * The board recomputes its cell size from the stage box, and the stage box only changes once the new
 * device metrics are applied and a frame has been produced. Measuring straight after a viewport
 * override therefore reads the size that belonged to the previous viewport, which is why the probe
 * and the settle wait live together here: a check that measures without settling reports a board
 * that overflows on the smallest viewport.
 */

import { evaluate } from './actions.mjs';
import { MIN_TAP } from './config.mjs';

/**
 * Probe the rendered layout: visibility of the board, what is on top of it, sizes and overflow.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @returns {Promise<object>} Layout probe.
 */
export async function probeLayout(client) {
  return evaluate(client, `
    (() => {
      const box = (node) => {
        const rect = node.getBoundingClientRect();
        return {
          x: Math.round(rect.x), y: Math.round(rect.y),
          w: Math.round(rect.width), h: Math.round(rect.height),
          right: Math.round(rect.right), bottom: Math.round(rect.bottom),
          display: getComputedStyle(node).display,
        };
      };
      const board = document.querySelector('.board');
      const shell = document.querySelector('.board-shell');
      const tiles = [...document.querySelectorAll('.tile')];
      const boardBox = box(board);
      const centre = { x: Math.round(boardBox.x + boardBox.w / 2), y: Math.round(boardBox.y + boardBox.h / 2) };
      const atCentre = document.elementFromPoint(centre.x, centre.y);
      // When the element hit at the centre of the board is the board itself or one of its children,
      // nothing is drawn on top of the board.
      const covered = !(atCentre && (atCentre === board || atCentre.closest?.('.board')));
      // Whether a tile is really visible: hit test the centre of the first tile; the hit has to be
      // that tile itself.
      const firstTile = tiles[0] ?? null;
      let tileHit = null;
      let tileVisible = false;
      if (firstTile) {
        const tileBox = firstTile.getBoundingClientRect();
        tileHit = document.elementFromPoint(
          Math.round(tileBox.x + tileBox.width / 2),
          Math.round(tileBox.y + tileBox.height / 2),
        );
        tileVisible = Boolean(tileHit && tileHit.closest('.tile') === firstTile);
      }
      const banner = document.querySelector('.banner');
      const buttons = [...document.querySelectorAll('button')]
        .filter((node) => node.offsetParent !== null)
        .map((node) => ({ text: node.textContent.trim().slice(0, 6), ...box(node) }));
      return {
        viewport: { w: innerWidth, h: innerHeight },
        document: {
          scrollWidth: document.documentElement.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
        },
        playHidden: document.getElementById('view-play').hidden,
        settingsHidden: document.getElementById('settings-root').hidden,
        board: boardBox,
        shell: box(shell),
        cell: Number.parseFloat(getComputedStyle(board).getPropertyValue('--cell')) || 0,
        gap: Number.parseFloat(getComputedStyle(board).getPropertyValue('--gap')) || 0,
        cells: document.querySelectorAll('.cell').length,
        tiles: tiles.length,
        tileOpacity: tiles[0] ? getComputedStyle(tiles[0]).opacity : null,
        tileFontSize: tiles[0] ? getComputedStyle(tiles[0].querySelector('.formula')).fontSize : null,
        tileText: tiles.map((node) => node.innerText.replace(/\\s+/g, ' ').trim()),
        tileMeta: tiles.map((node) => node.querySelector('.meta')?.textContent.trim() ?? null),
        covered,
        topAtCentre: atCentre ? (atCentre.className || atCentre.tagName) : null,
        tileVisible,
        tileHit: tileHit ? (tileHit.className || tileHit.tagName) : null,
        pointerCoarse: matchMedia('(pointer: coarse)').matches,
        statLabels: [...document.querySelectorAll('.hud .stat')]
          .filter((node) => node.offsetParent !== null)
          .map((node) => node.querySelector('.label')?.textContent.trim() ?? ''),
        overlays: document.querySelectorAll('.board-overlay').length,
        bannerPresent: Boolean(banner),
        toasts: document.querySelectorAll('.toast').length,
        smallButtons: buttons.filter((node) => node.w < ${MIN_TAP} || node.h < ${MIN_TAP})
          .map((node) => \`\${node.text} \${node.w}×\${node.h}\`),
        buttons: buttons.length,
      };
    })()
  `);
}

/** How long a viewport change is given to produce a settled layout, in milliseconds. */
const SETTLE_TIMEOUT_MS = 6000;

/** Delay between two readings while waiting for a viewport change to settle, in milliseconds. */
const SETTLE_INTERVAL_MS = 120;

/** Tolerance, in pixels, when comparing the rendered box with the box the cell size implies. */
const SIZE_TOLERANCE = 1;

/**
 * Apply a viewport override and wait until the board has re-laid out for it.
 *
 * Waiting for "two identical readings" alone is not enough. A viewport change first reflows the
 * containers, and only then does the resize observer recompute the cell size. In between, the board
 * still carries the previous viewport's cell size while its box has already changed, and because the
 * grid overflows its container the box is reported at the container's width — which on the smallest
 * phone is narrower *and* shorter than the viewport, so a naive fit test accepts it. Two such
 * readings 120 ms apart then look "stable" and the check measures a state that has not settled yet.
 *
 * A settled layout therefore has to satisfy four things at once:
 *
 * 1. the cell size is positive;
 * 2. the cell size and the rendered box agree, which is what proves the grid was recomputed for this
 *    viewport — a stale cell size makes the box either overflow its container or disagree with the
 *    cell size it is drawn with;
 * 3. the box is fully inside the viewport *including its position*, not only its width and height;
 * 4. nothing on the board is mid-animation, because tiles enter from zero opacity and a reading taken
 *    during that animation reports an invisible board.
 *
 * The wait gives up after a timeout so a genuinely broken layout still fails the check instead of
 * being hidden by it.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @param {{width: number, height: number, mobile: boolean}} viewport Viewport to apply.
 * @returns {Promise<boolean>} True when the layout settled inside the viewport.
 */
export async function settleViewport(client, viewport) {
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: viewport.mobile ? 3 : 1,
    mobile: viewport.mobile,
  });
  const read = () => evaluate(client, `
    (() => {
      const board = document.querySelector('.board');
      if (!board) return null;
      const rect = board.getBoundingClientRect();
      const columns = getComputedStyle(board).gridTemplateColumns.split(' ').filter(Boolean).length;
      const cells = board.querySelectorAll('.cell').length;
      return {
        cell: Number.parseFloat(getComputedStyle(board).getPropertyValue('--cell')) || 0,
        gap: Number.parseFloat(getComputedStyle(board).getPropertyValue('--gap')) || 0,
        columns,
        rows: columns > 0 ? Math.round(cells / columns) : 0,
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        right: Math.round(rect.right),
        bottom: Math.round(rect.bottom),
        vw: innerWidth,
        vh: innerHeight,
        // Animations still running anywhere under the board: tiles enter from zero opacity and the
        // board itself transitions its own geometry, so a reading taken now is not final.
        busy: board.getAnimations({ subtree: true }).filter((item) => item.playState === 'running').length,
      };
    })()
  `);
  let previous = null;
  const started = Date.now();
  while (Date.now() - started < SETTLE_TIMEOUT_MS) {
    const now = await read();
    if (!now) {
      await new Promise((done) => setTimeout(done, SETTLE_INTERVAL_MS));
      continue;
    }
    const settled = isSettled(now) && previous !== null && sameGeometry(previous, now);
    if (settled) return true;
    previous = now;
    await new Promise((done) => setTimeout(done, SETTLE_INTERVAL_MS));
  }
  return false;
}

/**
 * Judge one reading of the board geometry.
 *
 * Exported so the decision that used to accept an unsettled layout can be unit tested: the browser
 * check itself only runs when a headless browser is installed, and a race that appears once in every
 * few runs cannot be pinned down by a test that drives the browser.
 *
 * @param {object} reading Reading produced by the settle probe.
 * @returns {boolean} True when this reading describes a fully recomputed board inside the viewport.
 */
export function isSettled(reading) {
  if (!(reading.cell > 0) || reading.columns < 1 || reading.rows < 1) return false;
  if (reading.busy > 0) return false;

  // The grid has been recomputed for this viewport only when the box it renders matches the box its
  // cell size implies. A box left over from the previous viewport disagrees in both directions.
  const expectedWidth = reading.cell * reading.columns + reading.gap * (reading.columns - 1);
  const expectedHeight = reading.cell * reading.rows + reading.gap * (reading.rows - 1);
  if (Math.abs(reading.w - expectedWidth) > SIZE_TOLERANCE) return false;
  if (Math.abs(reading.h - expectedHeight) > SIZE_TOLERANCE) return false;

  // Containment has to include the position: measuring only width and height accepts a board that
  // has already been moved below the fold.
  if (reading.x < 0 || reading.y < 0) return false;
  if (reading.right > reading.vw + SIZE_TOLERANCE) return false;
  if (reading.bottom > reading.vh + SIZE_TOLERANCE) return false;
  return true;
}

/**
 * Compare the geometry that identifies a settled layout between two readings.
 *
 * @param {object} before Earlier reading.
 * @param {object} after Later reading.
 * @returns {boolean} True when the two readings describe the same geometry.
 */
export function sameGeometry(before, after) {
  return before.cell === after.cell
    && before.w === after.w
    && before.h === after.h
    && before.x === after.x
    && before.y === after.y;
}

/**
 * Read the centre point of the board.
 *
 * @param {import('./cdp.mjs').CdpClient} client Protocol client.
 * @returns {Promise<object>} Board box.
 */
export async function boardBox(client) {
  return (await probeLayout(client)).board;
}
