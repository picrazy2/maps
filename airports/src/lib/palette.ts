/** Ordered categorical palette; the values are --cat-* in index.css, per theme. */
const N = 10;

export function seriesColor(i: number): string {
  return `var(--cat-${i % N})`;
}

/** The band that rolls up everything too small to name. */
export const OTHER_COLOR = "var(--cat-other)";

/**
 * A stable colour for a country.
 *
 * On the movement chart, colouring by rank means a line's colour is a property
 * of where it happens to sit this year — it changes as things overtake, and it
 * tells you nothing. Colouring by country makes the American cluster or the
 * Chinese one legible as a group, and the colour still means the same thing
 * after the slider moves.
 *
 * Hashed rather than assigned, so it needs no registry and never runs out.
 */
export function countryColor(cc: string): string {
  let h = 0;
  for (let i = 0; i < cc.length; i++) h = (h * 31 + cc.charCodeAt(i)) >>> 0;
  return seriesColor(h);
}
