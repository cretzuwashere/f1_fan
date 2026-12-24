// Which two years are compared. No DOM here, so it is tested with Node.

/** All years with key points, oldest first. */
export const yearsOf = (rows) => [...new Set(rows.map((row) => row.year))].sort((p, q) => p - q);

/**
 * The older year `a` and the newer year `b`: what the address asks for where it makes sense,
 * else the newest year and the one before it. When the two do not fit together, the one that
 * was just chosen (`keep`) stays and the other one moves next to it.
 */
export function pickYears(years, a, b, keep = 'b') {
  const newest = years[years.length - 1];
  if (years.length < 2) return { a: newest - 1, b: newest };
  let from = years.indexOf(Number(a));
  let to = years.indexOf(Number(b));
  if (keep === 'a' && from >= 0) {
    from = Math.min(from, years.length - 2);
    if (to <= from) to = from + 1;
  } else {
    to = to < 0 ? years.length - 1 : Math.max(to, 1);
    if (from < 0 || from >= to) from = to - 1;
  }
  return { a: years[from], b: years[to] };
}

/** The row of the same circuit in another year, or null. */
export const sameCircuit = (rows, row, year) =>
  rows.find((other) => other.year === year && other.circuit === row.circuit) || null;
