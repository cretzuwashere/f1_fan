// One chart for all pages: axes, a cursor with a label, and layers to draw into. A page gives
// the scales and draws its own marks; size, pointer and keyboard are handled here.
import { h, svg } from './dom.js';
import { niceStep, ticks } from './format.js';

const KEYS = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10 };
let count = 0;

/** A straight scale from values to pixels. `invert` goes back. */
export function scale(from, to, start, end) {
  const width = to - from || 1;
  const at = (value) => start + ((value - from) / width) * (end - start);
  at.invert = (px) => from + ((px - start) / ((end - start) || 1)) * width;
  at.from = from;
  at.to = to;
  return at;
}

/** A path through (xs[i], ys[i]) that is broken wherever a value is missing. */
export function linePath(xs, ys, x, y) {
  let path = '';
  let open = false;
  for (let i = 0; i < xs.length; i += 1) {
    if (xs[i] == null || ys[i] == null) { open = false; continue; }
    path += `${open ? 'L' : 'M'}${x(xs[i]).toFixed(1)} ${y(ys[i]).toFixed(1)}`;
    open = true;
  }
  return path;
}

/** Moves labels apart so that none cover each other: takes wanted heights, gives possible ones. */
export function spread(wanted, room, low, high) {
  const order = wanted.map((at, i) => ({ at, i })).sort((p, q) => p.at - q.at);
  let last = low - room;
  for (const item of order) { item.at = Math.max(item.at, last + room); last = item.at; }
  last = high + room;
  for (const item of [...order].reverse()) { item.at = Math.min(item.at, last - room); last = item.at; }
  const placed = [];
  for (const { at, i } of order) placed[i] = at;
  return placed;
}

/**
 * A chart. `draw(plot)` is called now, on every change of width and by `plot.redraw()`; it sets
 * `plot.x` and `plot.y` with `plot.scales(...)`, then fills the layers `back`, `inside` (cut at
 * the edges) and `front`.
 *
 * `hover(value)` is called with the value of x under the pointer, rounded to `step`. It returns
 * the content of the label, or null for none. The arrow keys do the same as the pointer.
 * `tight` cuts `inside` above and below as well, for lines that leave the scale.
 */
export function makePlot({
  height = 260, left = 44, right = 14, top = 10, bottom = 26, name = '', step = 1, tight = false, draw, hover, pick,
}) {
  const id = `plot-${count += 1}`;
  const cut = svg('rect', { x: left, y: tight ? top : 0, height: tight ? height - top - bottom : height });
  const back = svg('g');
  const inside = svg('g', { 'clip-path': `url(#${id})` });
  const front = svg('g');
  const line = svg('line', { class: 'plot-cursor', y1: top, y2: height - bottom, style: { display: 'none' } });
  const image = svg('svg', { class: 'plot-image', height, 'aria-hidden': 'true' },
    svg('defs', null, svg('clipPath', { id }, cut)), back, inside, line, front);
  const label = h('div', { class: 'plot-label', role: 'status', hidden: true });
  const root = h('div', {
    class: 'plot-box', role: 'group', 'aria-label': name, tabindex: hover ? 0 : null,
  }, image, label);

  const plot = {
    root, back, inside, front, height, left, right, top, bottom, width: 0, x: null, y: null, cursor: null,

    /** `flip` puts the small values on top, as in a list of places. */
    scales({ x, y, flip = false }) {
      plot.x = scale(x[0], x[1], left, plot.width - right);
      plot.y = flip ? scale(y[0], y[1], top, height - bottom) : scale(y[0], y[1], height - bottom, top);
    },

    /** Horizontal grid lines with their values. */
    axisY(values = ticks(plot.y.from, plot.y.to, 5), format = String) {
      back.append(...values.flatMap((value) => [
        svg('line', { class: 'plot-grid', x1: left, x2: plot.width - right, y1: plot.y(value), y2: plot.y(value) }),
        svg('text', { class: 'plot-tick', x: left - 7, y: plot.y(value), dy: '0.33em', 'text-anchor': 'end' }, format(value)),
      ]));
    },

    axisX(values = ticks(plot.x.from, plot.x.to, plot.width / 70), format = String) {
      back.append(...values.map((value) => svg('text', {
        class: 'plot-tick', x: plot.x(value), y: height - bottom + 17, 'text-anchor': 'middle',
      }, format(value))));
    },

    /** Moves the cursor from outside, so that several charts can share one. No label. */
    show(value) {
      plot.cursor = value;
      const visible = value != null && plot.x && value >= plot.x.from && value <= plot.x.to;
      line.style.display = visible ? '' : 'none';
      if (visible) line.setAttribute('transform', `translate(${plot.x(value).toFixed(1)} 0)`);
    },

    redraw() {
      plot.width = root.clientWidth;
      if (!plot.width) return;
      image.setAttribute('width', plot.width);
      cut.setAttribute('width', Math.max(0, plot.width - left - right));
      for (const layer of [back, inside, front]) layer.replaceChildren();
      draw(plot);
      plot.show(plot.cursor);
    },

    destroy() { observer.disconnect(); },
  };

  function point(value, high = top) {
    if (value === null || !plot.x) { label.hidden = true; plot.show(null); hover?.(null); return; }
    const inRange = Math.min(plot.x.to, Math.max(plot.x.from, Math.round(value / step) * step));
    plot.show(inRange);
    const content = hover(inRange, high);
    label.hidden = !content;
    if (!content) return;
    label.replaceChildren(...[content].flat(Infinity).filter(Boolean));
    const px = plot.x(inRange);
    const wide = label.offsetWidth;
    // On the side with more room, so that the label never covers what is being looked at.
    label.style.left = `${Math.max(0, px + 14 + wide > plot.width ? px - 14 - wide : px + 14)}px`;
    label.style.top = `${Math.max(0, Math.min(high - 20, height - label.offsetHeight))}px`;
  }

  if (hover) {
    const place = (event) => {
      const box = image.getBoundingClientRect();
      return [plot.x.invert(event.clientX - box.left), event.clientY - box.top];
    };
    image.addEventListener('pointermove', (event) => plot.x && point(...place(event)));
    image.addEventListener('pointerleave', () => point(null));
    if (pick) image.addEventListener('click', (event) => plot.x && pick(...place(event)));
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { point(null); return; }
      if (!plot.x || (!KEYS[event.key] && !['Home', 'End'].includes(event.key))) return;
      event.preventDefault();
      if (event.key === 'Home') point(plot.x.from);
      else if (event.key === 'End') point(plot.x.to);
      else point((plot.cursor ?? plot.x.from) + KEYS[event.key] * step);
    });
    root.addEventListener('blur', () => point(null));
  }

  const observer = new ResizeObserver(() => { if (root.clientWidth !== plot.width) plot.redraw(); });
  observer.observe(root);
  return plot;
}

/** Whole numbers for an axis of laps or rounds: always the first one, then round steps. */
export function lapTicks(from, to, room) {
  const step = Math.max(1, niceStep(to - from, room));
  const found = [from];
  for (let value = Math.ceil((from + step * 0.6) / step) * step; value <= to; value += step) found.push(value);
  return found;
}
