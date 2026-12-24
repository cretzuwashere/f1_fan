// Geometry of the reference line: from a place on the ruler to a point and back.
import { END } from './lap.js';

export function makeTrack(circuit) {
  const x = [...circuit.x];
  const y = [...circuit.y];
  let n = Math.min(x.length, y.length);
  // The line is closed. If the file repeats the first point at the end, drop the copy,
  // otherwise that empty step would shift the whole ruler.
  if (n > 2 && Math.hypot(x[0] - x[n - 1], y[0] - y[n - 1]) < 0.5) n -= 1;
  x.length = n;
  y.length = n;
  return {
    n, x, y,
    length: circuit.length,
    minX: Math.min(...x), maxX: Math.max(...x), minY: Math.min(...y), maxY: Math.max(...y),
  };
}

/** The same track turned a quarter clockwise. Places on the ruler do not change. */
export function turnTrack(track) {
  return {
    ...track,
    x: track.y,
    y: track.x.map((value) => -value),
    minX: track.minY, maxX: track.maxY, minY: -track.maxX, maxY: -track.minX,
  };
}

/** Point at place s, in metres, with the unit normal that points to the left of travel. */
export function pointAt(track, s) {
  const { n, x, y } = track;
  const position = ((((s / END) % 1) + 1) % 1) * n;
  const i = Math.floor(position) % n;
  const next = (i + 1) % n;
  const part = position - Math.floor(position);
  // The direction is taken over a few points: raw segments would make offset lines shake.
  const before = (i - 1 + n) % n;
  const after = (i + 2) % n;
  const dx = x[after] - x[before];
  const dy = y[after] - y[before];
  const size = Math.hypot(dx, dy) || 1;
  return {
    x: x[i] + (x[next] - x[i]) * part,
    y: y[i] + (y[next] - y[i]) * part,
    nx: -dy / size,
    ny: dx / size,
  };
}

/** Fits the track into a box of pixels, centred. Screen y points down. */
export function fitTrack(track, width, height, padding) {
  const spanX = track.maxX - track.minX || 1;
  const spanY = track.maxY - track.minY || 1;
  const scale = Math.max(1e-6, Math.min((width - 2 * padding) / spanX, (height - 2 * padding) / spanY));
  const left = (width - spanX * scale) / 2;
  const top = (height - spanY * scale) / 2;
  return {
    scale,
    toScreen: (px, py) => [left + (px - track.minX) * scale, top + (track.maxY - py) * scale],
    toMetres: (sx, sy) => [(sx - left) / scale + track.minX, track.maxY - (sy - top) / scale],
  };
}

/** Screen point at place s, moved `offset` pixels to the left of the direction of travel. */
export function screenPoint(track, view, s, offset = 0) {
  const point = pointAt(track, s);
  const [x, y] = view.toScreen(point.x, point.y);
  return [x + point.nx * offset, y - point.ny * offset];
}

/** SVG path along the track between two places. */
export function trackPath(track, view, from = 0, to = END, offset = 0) {
  const step = END / track.n;
  const places = [from];
  for (let i = Math.floor(from / step) + 1; i * step < to; i += 1) places.push(i * step);
  places.push(to);
  return places
    .map((s, i) => {
      const [x, y] = screenPoint(track, view, s, offset);
      return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join('');
}

/** The place on the track closest to a point given in metres. */
export function nearestPlace(track, px, py) {
  let best = { distance: Infinity, s: 0 };
  for (let i = 0; i < track.n; i += 1) {
    const next = (i + 1) % track.n;
    const dx = track.x[next] - track.x[i];
    const dy = track.y[next] - track.y[i];
    const size = dx * dx + dy * dy;
    const raw = size ? ((px - track.x[i]) * dx + (py - track.y[i]) * dy) / size : 0;
    const part = Math.min(1, Math.max(0, raw));
    const distance = Math.hypot(px - track.x[i] - dx * part, py - track.y[i] - dy * part);
    if (distance < best.distance) best = { distance, s: ((i + part) / track.n) * END };
  }
  return best;
}
