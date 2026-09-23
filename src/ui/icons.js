/**
 * Inline SVG icon set.
 *
 * The interface ships no icon font and no image assets, so the handful of pictograms the menu and
 * the settings index need are kept here as stroke paths drawn in the current text colour. Every
 * icon is decorative: the control it sits in always carries a real text label, so the markup is
 * hidden from assistive technology and a missing glyph can never remove a feature.
 *
 * Icons are injected with innerHTML rather than built node by node: an SVG subtree is a dozen
 * elements that never change, and a string is both shorter and easier to compare with the source
 * the paths were taken from.
 */

/** Viewbox shared by every glyph. */
const VIEW_BOX = '0 0 24 24';

/**
 * Stroke paths of the set, one entry per icon.
 *
 * Coordinates live on a 24 by 24 grid with a 1.8 stroke and round joins, which is the weight the
 * surrounding text is set in; anything heavier reads as a button inside the button.
 */
const GLYPHS = Object.freeze({
  // Endless mode: a lemniscate.
  infinity: '<path d="M6.5 15.5a3.5 3.5 0 1 1 0-7c3.5 0 7.5 7 11 7a3.5 3.5 0 1 0 0-7c-3.5 0-7.5 7-11 7z"/>',
  // Finite mode: a target the supply is spent against.
  target: '<circle cx="12" cy="12" r="7.6"/><circle cx="12" cy="12" r="3.6"/><circle cx="12" cy="12" r="0.6" fill="currentColor" stroke="none"/>',
  // Mini lessons: an open book.
  book: '<path d="M12 6.2C10.4 4.4 7.9 3.7 4.5 3.7v14.8c3.4 0 5.9.7 7.5 2.5 1.6-1.8 4.1-2.5 7.5-2.5V3.7c-3.4 0-5.9.7-7.5 2.5z"/><path d="M12 6.2V21"/>',
  // Presets: stacked layers.
  layers: '<path d="M3.6 8.2L12 3.8l8.4 4.4L12 12.6z"/><path d="M4.2 12.7l7.8 4.1 7.8-4.1"/><path d="M4.2 16.7l7.8 4.1 7.8-4.1"/>',
  // Import and export: two opposing arrows.
  exchange: '<path d="M7 4.5L3.5 8 7 11.5"/><path d="M3.5 8h12.5"/><path d="M17 12.5l3.5 3.5-3.5 3.5"/><path d="M20.5 16H8"/>',
  // Substance library: three bonded atoms.
  molecule: '<circle cx="7" cy="7.4" r="3"/><circle cx="16.9" cy="9.2" r="2.4"/><circle cx="10.8" cy="16.9" r="2.8"/><path d="M9.9 8.1l4.5.7"/><path d="M8.4 10.2l1.3 4"/><path d="M14.9 11.3l-2.3 3.3"/>',
  // UGC: sparkles.
  sparkles: '<path d="M12 3.8l1.6 4.4 4.4 1.6-4.4 1.6L12 15.8l-1.6-4.4-4.4-1.6 4.4-1.6z"/><path d="M18.6 15.2l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/><path d="M5.4 15.8l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>',
  // Debug panel: a terminal window.
  terminal: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M7 10.3l2.4 1.9-2.4 1.9"/><path d="M11.6 14.5h4.4"/>',
  // Chevron that marks a card as navigable.
  chevron: '<path d="M9.5 6.5l5.5 5.5-5.5 5.5"/>',
  // The round itself: the play control of the shell and of the resume panel.
  play: '<path d="M8.4 5.6l9.4 6.4-9.4 6.4z"/>',
  // Settings entry of the bar: a gear.
  gear: '<circle cx="12" cy="12" r="3.1"/><path d="M12 3.6l1.2 2.2 2.5-.5.4 2.5 2.3 1.1-1.5 2 1.5 2-2.3 1.1-.4 2.5-2.5-.5-1.2 2.2-1.2-2.2-2.5.5-.4-2.5-2.3-1.1 1.5-2-1.5-2 2.3-1.1.4-2.5 2.5.5z"/>',
  // The leaderboard is the only place that re-reads something a player cannot change, so the bar
  // needs a way to ask again without leaving the page.
  refresh: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20.2 4.6V10h-5.4"/>',
  // Menu entry of the bar: a house.
  home: '<path d="M4.4 10.6L12 4.4l7.6 6.2"/><path d="M6.2 10v9.6h11.6V10"/>',
  // A cleared level: a flag.
  flag: '<path d="M6.6 20.4V4.4"/><path d="M6.6 5.2h10.2l-2.1 3.4 2.1 3.4H6.6"/>',
});

/**
 * Render one icon as an SVG document fragment.
 *
 * @param {keyof typeof GLYPHS} name Icon name.
 * @returns {string} SVG markup.
 */
export function iconSvg(name) {
  const glyph = GLYPHS[name] ?? '';
  return `<svg viewBox="${VIEW_BOX}" fill="none" stroke="currentColor" stroke-width="1.8"`
    + ` stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${glyph}</svg>`;
}

/**
 * Wrap one icon in the element the stylesheet sizes.
 *
 * @param {keyof typeof GLYPHS} name Icon name.
 * @param {string} [className] Extra class on the wrapper.
 * @returns {HTMLSpanElement} Icon element.
 */
export function icon(name, className = '') {
  const span = document.createElement('span');
  span.className = ['icon', className].filter(Boolean).join(' ');
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = iconSvg(name);
  return span;
}
