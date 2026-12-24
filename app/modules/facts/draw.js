// The small drawings next to a fact. Each takes the `draw` of a fact (see app/core/facts/index.js) and
// shows the same numbers as the sentence, so they carry a name for screen readers and nothing more.
import { h, svg } from '../../core/dom.js';
import { lineColor, tyre } from '../../core/marks.js';
import { scale, spread } from '../../core/plot.js';

const WIDE = 320;
const round = (value) => Number(value.toFixed(1));
const image = (height, ...children) => svg('svg', { class: 'fx-svg', viewBox: `0 0 ${WIDE} ${height}`, 'aria-hidden': 'true' }, children);
const text = (x, y, content, props = {}) => svg('text', { x: round(x), y, ...props }, String(content));
/** Names at the edge would be cut in half, so they are written inwards there. */
const anchor = (x) => (x < 24 ? 'start' : x > WIDE - 24 ? 'end' : 'middle');

function bars({ rows }) {
  const top = Math.max(...rows.map((row) => row.value)) || 1;
  const wide = Math.max(...rows.map((row) => row.label.length)) > 4;
  return h('div', { class: `fx-bars${wide ? ' is-wide' : ''}` }, rows.map((row) => h('div', { class: row.strong ? 'is-strong' : null },
    h('span', { class: 'fx-bar-name' }, row.label),
    h('span', { class: 'fx-bar-room' }, h('i', { style: { width: `${Math.max(0, row.value / top) * 100}%`, background: row.color ? lineColor(row.color) : null } })),
    h('span', { class: 'fx-bar-value' }, row.text ?? String(row.value)))));
}

/** One column for each lap (or race). `marks` are counted from 1. */
function laps({ values, marks }) {
  const top = Math.max(...values, 1);
  const step = WIDE / values.length;
  const width = Math.max(1, Math.min(14, step - (step > 4 ? 2 : 0.8)));
  const x = (n) => (n - 0.5) * step;
  const y = scale(0, top, 66, 16);
  const marked = new Set(marks);
  const run = marks.length > 2;
  return image(84,
    svg('line', { class: 'fx-base', x1: 0, x2: WIDE, y1: 67, y2: 67 }),
    run && svg('rect', { class: 'fx-run', x: round(x(marks[0]) - step / 2), width: round(marks.length * step), y: 12, height: 55 }),
    values.map((value, i) => value > 0 && svg('rect', {
      class: marked.has(i + 1) && !run ? 'fx-on' : 'fx-off', x: round(x(i + 1) - width / 2), width: round(width), y: round(y(value)), height: round(66 - y(value)),
    }, svg('title', null, `${i + 1}: ${value}`))),
    !run && marks.map((n) => text(x(n), round(y(values[n - 1])) - 4, values[n - 1], { class: 'fx-strong', 'text-anchor': anchor(x(n)) })),
    text(0, 81, 1), text(WIDE, 81, values.length, { 'text-anchor': 'end' }),
    (run ? [marks[0], marks.at(-1)] : marks).filter((n) => n * step > 22 && n * step < WIDE - 22)
      .map((n) => text(x(n), 81, n, { class: 'fx-strong', 'text-anchor': 'middle' })));
}

/** A line through all laps; places count downwards. The first, the last and the marked values are named. */
function line({ values, marks, up }) {
  const known = values.map((value, i) => ({ value, i })).filter(({ value }) => value !== null && value !== undefined);
  if (known.length < 2) return null;
  const all = known.map(({ value }) => value);
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const x = scale(0, values.length - 1, 26, WIDE - 26);
  const y = up ? scale(low, high, 70, 20) : scale(low, high, 10, 66);
  const show = (value) => (up ? `${value.toFixed(0)}°` : value);
  const path = known.map(({ value, i }, k) => `${k && known[k - 1].i === i - 1 ? 'L' : 'M'}${round(x(i))} ${round(y(value))}`).join('');
  const [first, last] = [known[0], known.at(-1)];
  // A marked lap right after the start with the same value says it already.
  const twice = marks.some((n) => n - 1 > first.i && n - 1 - first.i <= values.length * 0.06 && values[n - 1] === first.value);
  return image(90,
    svg('path', { class: 'fx-line', d: path }),
    [first, last].map(({ value, i }) => svg('circle', { class: 'fx-end', cx: round(x(i)), cy: round(y(value)), r: 4 })),
    !twice && text(x(first.i) - 9, round(y(first.value)) + 4, show(first.value), { 'text-anchor': 'end' }),
    text(x(last.i) + 9, round(y(last.value)) + 4, show(last.value), { class: 'fx-strong' }),
    marks.filter((n) => values[n - 1] !== null && values[n - 1] !== undefined && n - 1 !== first.i && n - 1 !== last.i).map((n) => {
      const at = y(values[n - 1]);
      return [svg('circle', { class: 'fx-ring', cx: round(x(n - 1)), cy: round(at), r: 5 }),
        // Outside of the curve: under a low point of the places, above a high one of the temperature.
        text(x(n - 1), round(up ? at - 10 : at + 20), show(values[n - 1]), { class: 'fx-strong', 'text-anchor': 'middle' })];
    }));
}

/** All places in a row, from the first to the last, and the way from one to the other. */
function places({ n, from, to }) {
  const x = scale(1, n, 12, WIDE - 12);
  const way = Math.sign(to - from);
  return image(48,
    Array.from({ length: n }, (_, i) => svg('circle', { class: 'fx-off', cx: round(x(i + 1)), cy: 18, r: 2.5 })),
    svg('line', { class: 'fx-way', x1: round(x(from)), x2: round(x(to) - way * 9), y1: 18, y2: 18 }),
    svg('circle', { class: 'fx-ring', cx: round(x(from)), cy: 18, r: 6 }),
    svg('circle', { class: 'fx-on', cx: round(x(to)), cy: 18, r: 7 }),
    text(x(from), 42, from, { 'text-anchor': 'middle' }),
    text(x(to), 42, to, { class: 'fx-strong', 'text-anchor': 'middle' }));
}

/** Cars one behind the other, the gaps to scale, the first one on the left. */
function train({ cars }) {
  const last = cars.at(-1).gap || 1;
  const x = scale(0, last, 14, WIDE - 14);
  const at = cars.map((car) => x(car.gap));
  const names = spread(at, 31, 14, WIDE - 14);
  // More names than fit in one row stand in two, every other one above.
  const two = cars.length > 10;
  const own = two ? at.map((_, i) => spread(at.filter((__, k) => k % 2 === i % 2), 31, 14, WIDE - 14)[i >> 1]) : names;
  return image(two ? 84 : 62,
    svg('line', { class: 'fx-base', x1: 0, x2: WIDE, y1: two ? 42 : 20, y2: two ? 42 : 20 }),
    cars.map((car, i) => {
      const y = two ? 42 : 20;
      const above = two && i % 2 === 1;
      return [
        svg('line', { class: 'fx-tie', x1: round(at[i]), x2: round(own[i]), y1: y + (above ? -7 : 7), y2: y + (above ? -20 : 20) }),
        svg('rect', { x: round(at[i] - 4), width: 8, y: y - 7, height: 14, rx: 2, fill: lineColor(car.color) },
          svg('title', null, `${car.label} +${car.gap.toFixed(3)} s`)),
        text(own[i], above ? y - 24 : y + 33, car.label, { 'text-anchor': 'middle' }),
      ];
    }));
}

function stints({ total, rows }) {
  return h('div', { class: 'fx-stints' }, rows.map((row) => h('div', null,
    h('span', { class: 'fx-bar-name' }, row.label),
    h('span', { class: 'fx-stint-room' }, row.stints.map(({ compound, from, to }) => {
      const { letter, color } = tyre(compound);
      return h('i', { style: { left: `${((from - 1) / total) * 100}%`, width: `calc(${((to - from + 1) / total) * 100}% - 2px)`, '--tyre': color }, title: `${letter}: ${from}–${to}` },
        // A stint of a few laps has no room for the letter; its title has it.
        (to - from + 1) / total > 0.05 && h('b', null, letter));
    })))),
  h('div', { class: 'fx-stint-scale' }, h('span'), h('span', null, h('span', null, '1'), h('span', null, String(total)))));
}

/** Days on a line. Only the years at both ends are written, or the days when it is one year. */
function years({ from, to, marks }) {
  // Two days alone are in the sentence already.
  if (marks.length < 3) return null;
  const day = (date) => Date.parse(date);
  const x = scale(day(from), day(to), 8, WIDE - 8);
  const name = (date) => (from.slice(0, 4) === to.slice(0, 4) ? date.split('-').reverse().slice(0, 2).map(Number).join('.') : date.slice(0, 4));
  return image(46,
    svg('line', { class: 'fx-base', x1: 8, x2: WIDE - 8, y1: 16, y2: 16 }),
    marks.map((date) => (marks.length > 12
      ? svg('line', { class: 'fx-tick', x1: round(x(day(date))), x2: round(x(day(date))), y1: 7, y2: 25 }, svg('title', null, date))
      : svg('circle', { class: 'fx-on fx-day', cx: round(x(day(date))), cy: 16, r: 6 }, svg('title', null, date)))),
    text(0, 40, name(from)), text(WIDE, 40, name(to), { 'text-anchor': 'end' }));
}

const dots = ({ dots: list }) => h('div', { class: 'fx-dots' }, list.map((dot) => h('i', { class: dot.on ? 'is-on' : null, title: dot.label })));

const KINDS = { bars, laps, line, places, train, stints, years, dots };

/** The drawing of a fact with a line of words under it, or null. */
export function drawing(draw, t) {
  const made = draw && KINDS[draw.type]?.(draw);
  if (!made) return null;
  const note = draw.note ? t(draw.note) : null;
  return h('figure', { class: `fx-draw is-${draw.type}` }, h('div', { 'aria-hidden': 'true' }, made), note && h('figcaption', null, note));
}
