// How tyres, flags, teams and drivers look, the same on every page.
import { h, svg } from './dom.js';
import { safeColor } from './format.js';

/** Colours as on television, and always with a letter: colour is never the only sign. */
export const TYRES = {
  SOFT: { letter: 'S', color: '#f0524a', en: 'soft', ro: 'soft' },
  MEDIUM: { letter: 'M', color: '#f2c230', en: 'medium', ro: 'medium' },
  HARD: { letter: 'H', color: '#e8eae6', en: 'hard', ro: 'hard' },
  INTERMEDIATE: { letter: 'I', color: '#3fae49', en: 'intermediate', ro: 'intermediare' },
  WET: { letter: 'W', color: '#3d8bea', en: 'wet', ro: 'de ploaie' },
};
export const NO_TYRE = { letter: '?', color: '#8a9199', en: 'unknown', ro: 'necunoscute' };
export const tyre = (compound) => TYRES[compound] || NO_TYRE;

/** The round tyre sign, inline in text. */
export function tyreMark(compound) {
  const { letter, color } = tyre(compound);
  return svg('svg', { class: 'tyre', viewBox: '0 0 20 20', 'aria-hidden': 'true' },
    svg('circle', { cx: 10, cy: 10, r: 8, fill: 'none', stroke: color, 'stroke-width': 3 }),
    svg('text', { x: 10, y: 10, dy: '0.36em', 'text-anchor': 'middle' }, letter));
}

/** Periods that change a race. `width` of a band on a chart is the length of the period. */
export const FLAGS = {
  SC: { short: 'SC', color: '#e8a33d', en: 'safety car', ro: 'safety car' },
  VSC: { short: 'VSC', color: '#e8a33d', en: 'virtual safety car', ro: 'safety car virtual' },
  RED: { short: 'RED', color: '#e0483f', en: 'red flag', ro: 'steag roșu' },
  YELLOW: { short: 'Y', color: '#f2d64b', en: 'yellow flag', ro: 'steag galben' },
  DOUBLE: { short: 'YY', color: '#f2d64b', en: 'double yellow flag', ro: 'dublu steag galben' },
};

/**
 * Bands behind a chart whose x is in laps. Yellow flags of one sector are left out: there are
 * many, and they do not slow the whole field.
 */
export function flagBands(plot, flags, kinds = ['SC', 'VSC', 'RED']) {
  let free = -Infinity;
  return (flags || []).filter((flag) => kinds.includes(flag.kind) && flag.lap0 != null).flatMap((flag) => {
    const { color, short } = FLAGS[flag.kind];
    const from = plot.x(Math.max(plot.x.from, flag.lap0 - 0.5));
    const to = plot.x(Math.min(plot.x.to, (flag.lap1 ?? flag.lap0) + 0.5));
    if (!(to > from)) return [];
    const middle = (from + to) / 2;
    const named = middle - free > 26;
    if (named) free = middle;
    return [
      svg('rect', { class: `flag-band flag-${flag.kind}`, x: from, width: to - from, y: plot.top, height: plot.height - plot.top - plot.bottom, fill: color }),
      named && svg('text', { class: 'flag-name', x: middle, y: plot.top + 11, 'text-anchor': 'middle' }, short),
    ].filter(Boolean);
  });
}

const channel = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
function luminance(rgb) {
  const [r, g, b] = rgb.map((value) => channel(value / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const GROUND = luminance([0x14, 0x17, 0x1a]);

/** The team's colour, made lighter until a thin line of it can be seen on the dark page (3:1). */
export function lineColor(color) {
  const hex = safeColor(color);
  let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  while ((luminance(rgb) + 0.05) / (GROUND + 0.05) < 3) rgb = rgb.map((value) => Math.min(255, value + 8));
  return `#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * How each driver is drawn: the colour of the team, and a dashed line for the second car of a
 * team, because two team mates have the same colour. Map: driver number -> { color, dash }.
 */
export function driverStyles(drivers) {
  const seen = new Map();
  return new Map(drivers.map((driver) => {
    const before = seen.get(driver.team) || 0;
    seen.set(driver.team, before + 1);
    return [driver.num, { color: lineColor(driver.color), dash: [null, '6 4', '2 4'][Math.min(before, 2)] }];
  }));
}

/** Three letters with the colour of the team beside them. */
export const driverName = (driver, full = false) => h('span', { class: 'who', style: { '--team': safeColor(driver.color) } },
  h('span', { class: 'chip', 'aria-hidden': 'true' }), full ? driver.name : driver.code);
