// What all parts of the page share: the cursor (a lap, or a moment of the session) and the chosen drivers.
import { h, svg } from '../../core/dom.js';
import { makePlot, spread } from '../../core/plot.js';
import { driverName, driverStyles, lineColor } from '../../core/marks.js';

export const MOST = 6; // more chosen lines than this cannot be told apart

export function makePage(ctx, timing, { from, to, step = 1, cursor, chosen, onChange }) {
  const { t, lang } = ctx;
  const styles = driverStyles(timing.drivers);
  const listeners = { cursor: [], chosen: [] };
  const plots = [];
  let frame = 0;

  const page = {
    ctx, t, lang, timing, drivers: timing.drivers, from, to, step, cursor, chosen: new Set(chosen), playing: false, root: null,
    style: (i) => styles.get(timing.drivers[i].num),
    code: (i) => timing.drivers[i].code ?? '?',

    onCursor(listener) { listeners.cursor.push(listener); },
    onChosen(listener) { listeners.chosen.push(listener); },

    setCursor(value, { address = true } = {}) {
      const next = Math.min(to, Math.max(from, Math.round(value / step) * step));
      if (next === page.cursor) return;
      page.cursor = next;
      if (address) onChange();
      // Several moves of the pointer can come between two pictures; only the last one is drawn.
      frame ||= requestAnimationFrame(() => { frame = 0; page.drawCursor(); });
    },
    drawCursor() { for (const listener of listeners.cursor) listener(page.cursor); },

    toggle(i) {
      if (page.chosen.has(i)) page.chosen.delete(i);
      else {
        page.chosen.add(i);
        if (page.chosen.size > MOST) page.chosen.delete(page.chosen.values().next().value);
      }
      page.drawChosen();
      onChange();
    },
    choose(list) {
      page.chosen = new Set(list);
      page.drawChosen();
      onChange();
    },
    drawChosen() {
      for (const node of page.root.querySelectorAll('[data-driver]')) node.setAttribute('aria-pressed', String(page.chosen.has(Number(node.dataset.driver))));
      for (const listener of listeners.chosen) listener(page.chosen);
    },

    /** The name of a driver, which chooses him when it is clicked. */
    who: (i, full = false) => h('button', {
      type: 'button', class: 'pick-driver', 'data-driver': i, 'aria-pressed': String(page.chosen.has(i)),
      title: timing.drivers[i].name, onclick: () => page.toggle(i),
    }, driverName(timing.drivers[i], full)),

    plot(options) {
      const plot = makePlot(options);
      plots.push(plot);
      return plot;
    },

    /** A chart with a row for each driver. `rows` have `i`; `draw(row, y, plot)` returns what to draw. */
    rowPlot({ rows, name, x, axis, draw, label, room = 24, left = 62, right = 16, bands = null, isLaps = false, after = null }) {
      let shown = rows();
      const size = shown.length; // a filter can leave fewer rows, never more
      const top = 8;
      const plot = page.plot({
        name, left, right, top, bottom: 26, height: top + 26 + size * room, step: isLaps ? 1 : (x()[1] - x()[0]) / 400,
        draw(own) {
          shown = rows();
          own.scales({ x: x(), y: [0, size], flip: true });
          if (bands) own.back.append(...bands(own));
          axis(own);
          shown.forEach((row, k) => {
            const y = own.y(k + 0.5);
            const on = page.chosen.has(row.i);
            own.back.append(
              on && svg('rect', { class: 'row-on', x: 0, width: own.width, y: y - room / 2, height: room }),
              svg('rect', { x: 0, y: y - 7, width: 4, height: 14, fill: lineColor(timing.drivers[row.i].color) }),
              svg('text', { class: `row-name${on ? ' is-on' : ''}`, x: 11, y, dy: '0.35em' }, row.name ?? page.code(row.i)),
            );
            own.inside.append(...[draw(row, y, own)].flat(Infinity).filter(Boolean));
          });
          after?.(own, shown);
        },
        hover(value, high) {
          if (isLaps && value !== null) { if (!page.playing) page.setCursor(value); } else plot.show(isLaps ? page.cursor : null);
          if (value === null) return null;
          const row = shown[Math.floor(plot.y.invert(high))];
          return row ? label(row, value) : null;
        },
        pick(value, high) {
          const row = shown[Math.floor(plot.y.invert(high))];
          if (row) page.toggle(row.i);
        },
      });
      page.onChosen(() => plot.redraw());
      if (isLaps) {
        plot.show(page.cursor);
        page.onCursor((value) => plot.show(value));
      }
      return plot;
    },

    destroy() {
      cancelAnimationFrame(frame);
      for (const plot of plots) plot.destroy();
    },
  };
  return page;
}

/** The driver whose line is nearest to the pointer, or -1 when none is near. `lines[i][lap]`. */
export function nearest(plot, lines, value, high, reach = 16) {
  let best = -1;
  let far = reach;
  lines.forEach((line, i) => {
    const own = line?.[Math.round(value)];
    if (own === null || own === undefined) return;
    const distance = Math.abs(plot.y(own) - high);
    if (distance < far) { far = distance; best = i; }
  });
  return best;
}

/** Names at the end of lines, moved apart; a thin line leads back when a name had to move far. */
export function endNames(plot, names) {
  const places = spread(names.map((one) => one.y), 13, plot.top + 5, plot.height - plot.bottom - 5);
  const x = plot.width - plot.right;
  return names.flatMap((one, k) => [
    Math.abs(places[k] - one.y) > 5 && svg('path', { class: 'name-lead', d: `M${x + 1} ${one.y}L${x + 7} ${places[k]}` }),
    svg('text', { class: `line-name${one.on ? ' is-on' : ''}`, x: x + 9, y: places[k], dy: '0.35em' }, one.text),
  ].filter(Boolean));
}

/** A line of a label: the sign of the driver, his letters, a figure. */
export function labelRow(page, i, ...figures) {
  const { color, dash } = page.style(i);
  return h('div', { class: 'label-row' },
    svg('svg', { viewBox: '0 0 16 6', width: 16, height: 6, 'aria-hidden': 'true' }, svg('line', { x1: 0, x2: 16, y1: 3, y2: 3, stroke: color, 'stroke-width': 3, 'stroke-dasharray': dash ? '4 3' : null })),
    h('span', null, page.code(i)), h('b', null, ...figures));
}

export const section = (id, title, lead, ...children) => h('section', { class: `part part-${id}`, id: `race-${id}` },
  h('header', null, h('h2', null, title), lead && h('p', { class: 'lead' }, lead)), ...children);

/** Buttons of which one is on. */
export function choice(label, options, value, onpick) {
  const buttons = options.map(([key, text]) => h('button', {
    type: 'button', 'aria-pressed': String(key === value),
    onclick() {
      for (const button of buttons) button.setAttribute('aria-pressed', String(button === this));
      onpick(key);
    },
  }, text));
  return h('div', { class: 'group small-group', role: 'group', 'aria-label': label }, buttons);
}
