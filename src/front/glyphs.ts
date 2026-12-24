// The small drawn signs of the interface: line art on a grid of 24.
const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const GLYPH = {
  /** a crate */
  supplies: svg('<path d="M3 8l9-4 9 4v9l-9 4-9-4z"/><path d="M3 8l9 4 9-4M12 12v9M7.5 6l9 4v4"/>'),
  /** a jerrycan */
  fuel: svg('<path d="M5 8l3-4h8l3 3v13H5z"/><path d="M8.5 11l7 6M15.5 11l-7 6M9.5 4v3h5V4"/>'),
  /** a helmet */
  army: svg(
    '<path d="M3.5 15a8.5 8.5 0 0 1 17 0"/><path d="M2.5 15h19v2.5h-6l-1.5 2.5H10l-1.5-2.5h-6z"/>',
  ),
  menu: svg('<path d="M4 8h16M4 16h16"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  stop: svg('<path d="M6 6h12v12H6z"/>'),
  bin: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
};
/** So many supplies and so much fuel, each with its sign. */
export const gives = (o: { supplies: number; fuel: number }, plus = '+') =>
  (o.supplies ? `<span class="sup">${GLYPH.supplies}${plus}${o.supplies}</span>` : '') +
  (o.fuel ? `<span class="fuel">${GLYPH.fuel}${plus}${o.fuel}</span>` : '');
