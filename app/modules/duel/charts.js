// Speed, gap and pedals along the track, with one cursor through all of them.
import { h, mark, markShape, setText, svg } from '../../core/dom.js';
import { fixed, put, ticks } from '../../core/format.js';
import {
  END, brakeStretches, gapAt, gapSeries, isMissing, missingStretches, sectorEnds, telemetryAt, worstFade,
} from '../../core/lap.js';
import texts from './texts.js';

const LEFT = 42;
const RIGHT = 10;
const HEIGHTS = { speed: 244, gap: 110, pedals: 112 };
const CORNERS = 20; // the row above the speed that holds the numbers of the corners
const CORNER_ROOM = 17; // two numbers closer than this become one, "4–6"
const SIDES = ['a', 'b'];

export function makeCharts({ t, onPlace, onPart }) {
  const plots = {};
  const values = {};
  const legend = h('div', { class: 'legend' });
  const parts = h('div', { class: 'group', role: 'group', 'aria-label': t(texts.zoom) });
  const body = h('div', { class: 'plots' });

  for (const id of Object.keys(HEIGHTS)) {
    const clipBox = svg('rect', { x: LEFT, y: 0, height: HEIGHTS[id] });
    const back = svg('g');
    const inside = svg('g', { 'clip-path': `url(#clip-${id})` });
    const line = svg('line', { class: 'cursor', y1: 0 });
    const dots = svg('g');
    // Hidden from screen readers: the panels give the values at the cursor as text.
    const root = svg('svg', { class: 'plot', 'aria-hidden': 'true', height: HEIGHTS[id] },
      svg('defs', null, svg('clipPath', { id: `clip-${id}` }, clipBox)), back, inside, line, dots);
    plots[id] = { root, clipBox, back, inside, line, dots };
    values[id] = { a: h('span', { class: 'figures' }), b: h('span', { class: 'figures' }) };
    const title = id === 'pedals' ? `${t(texts.throttle)}, ${t(texts.brake).toLowerCase()}` : t(texts[id]);
    const unit = { speed: 'km/h', gap: 's', pedals: '%' }[id];
    body.append(
      h('div', { class: 'plot-head' },
        h('h2', null, title, ' ', h('span', { class: 'unit' }, unit)),
        h('p', { class: 'plot-now', 'aria-hidden': 'true' },
          id === 'gap' ? values.gap.a : [mark('a'), values[id].a, mark('b'), values[id].b])),
      root);
  }
  // The brushed pattern that means "nothing was sent here".
  plots.speed.root.querySelector('defs').append(
    svg('pattern', { id: 'no-signal', width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      svg('line', { x1: 0, y1: 0, x2: 0, y2: 7, class: 'hatch' })));

  const dot = {
    a: svg('g', { class: 'dot dot-a' }, markShape('a', 4.5)),
    b: svg('g', { class: 'dot dot-b' }, markShape('b', 4.5)),
    gap: svg('g', { class: 'dot dot-gap' }, svg('circle', { r: 4 })),
  };
  plots.speed.dots.append(dot.a, dot.b);
  plots.gap.dots.append(dot.gap);

  let laps = null; // { a, b, names: { a, b }, length, corners }
  let part = 0; // 0 is the whole lap, 1 to 3 a sector
  let ends = [];
  let from = 0;
  let to = END;
  let cursor = 0;
  let width = 0;
  const scales = {};

  function setLimits() {
    ends = sectorEnds(laps.a);
    if (!ends.length) ends = sectorEnds(laps.b);
    [from, to] = part && ends.length ? [[0, ends[0]], ends, [ends[1], END]][part - 1] : [0, END];
  }

  const x = (s) => LEFT + ((s - from) / (to - from)) * (width - LEFT - RIGHT);
  const spot = (px, py) => `${px.toFixed(1)} ${py.toFixed(1)}`;
  const scaleY = (low, high, top, bottom) => (value) => bottom - ((value - low) / (high - low || 1)) * (bottom - top);

  /** A line through the samples of one lap, broken wherever telemetry is missing. */
  function line(lap, list, y) {
    let path = '';
    let open = false;
    for (let i = 0; i < lap.n - 1; i += 1) {
      if (isMissing(lap, i) || list[i] == null || list[i + 1] == null) { open = false; continue; }
      if (!open) path += `M${spot(x(lap.s[i]), y(list[i]))}`;
      path += `L${spot(x(lap.s[i + 1]), y(list[i + 1]))}`;
      open = true;
    }
    return path;
  }

  const inView = () => (laps.corners || []).filter(({ s }) => s > from && s < to);

  /** Corner numbers above the speed. Neighbours without room share one label. */
  function cornerNames() {
    const groups = [];
    for (const { n, letter, s } of inView()) {
      const last = groups[groups.length - 1];
      const name = `${n}${letter || ''}`;
      if (last && x(s) - last.to < CORNER_ROOM + (last.names.length > 1 ? 6 : 0)) {
        last.names.push(name);
        last.to = x(s);
      } else groups.push({ names: [name], from: x(s), to: x(s) });
    }
    return groups.map((group) => svg('text', { class: 'tick', x: (group.from + group.to) / 2, y: 12, 'text-anchor': 'middle' },
      group.names.length > 1 ? `${group.names[0]}–${group.names[group.names.length - 1]}` : group.names[0]));
  }

  function grid(plot, y, steps, format, bottom, withKm, top = 0) {
    const perKm = END / (laps.length / 1000);
    plot.back.replaceChildren(
      ...inView().map(({ s }) => svg('line', { class: 'corner', x1: x(s), x2: x(s), y1: top, y2: bottom })),
      ...steps.flatMap((value) => [
        svg('line', { class: 'grid', x1: LEFT, x2: width - RIGHT, y1: y(value), y2: y(value) }),
        svg('text', { class: 'tick', x: LEFT - 7, y: y(value), dy: '0.33em', 'text-anchor': 'end' }, format(value)),
      ]),
      ...ends.filter((s) => s > from && s < to).map((s) => svg('line', { class: 'sector', x1: x(s), x2: x(s), y1: 0, y2: bottom })),
      ...(withKm ? ticks(from / perKm, to / perKm, width / 80) : [])
        .filter((value) => x(value * perKm) < width - 20)
        .map((value) => svg('text', { class: 'tick', x: x(value * perKm), y: bottom + 16, 'text-anchor': 'middle' }, `${value} km`)),
    );
  }

  /** The area between the speed at the start of a fade and the speed that was left. */
  function fadeArea(lap, side, fade, y) {
    const points = [[fade.s0, fade.v0]];
    for (let i = 0; i < lap.n; i += 1) {
      if (lap.s[i] > fade.s0 && lap.s[i] < fade.s1 && lap.v[i] != null) points.push([lap.s[i], lap.v[i]]);
    }
    points.push([fade.s1, fade.v1], [fade.s1, fade.v0]);
    return svg('path', { class: `fade fade-${side}`, d: `M${points.map(([s, v]) => spot(x(s), y(v))).join('L')}Z` });
  }

  /** Hatching where a car went silent. Each lap has its own half, so it is clear which. */
  function silence(bottom) {
    return SIDES.flatMap((side, i) => missingStretches(laps[side]).map(([s0, s1]) => svg('rect', {
      class: 'no-signal', x: x(s0), width: Math.max(1, x(s1) - x(s0)), y: (i * bottom) / 2, height: bottom / 2,
    })));
  }

  function drawSpeed() {
    const { a, b } = laps;
    const all = [...a.v, ...b.v].filter((value) => value != null);
    const low = Math.floor(Math.min(...all) / 50) * 50;
    const high = Math.max(...all) + 30; // room for a label above the fastest point
    const bottom = HEIGHTS.speed - 24;
    const top = laps.corners?.length ? CORNERS : 0;
    const y = scaleY(low, high, top + 6, bottom);
    scales.speed = y;
    grid(plots.speed, y, ticks(low, high, 5), String, bottom, true, top);
    plots.speed.back.append(...cornerNames());
    /** The highest point of both lines near x, so that a label can clear them. */
    const highest = (at) => Math.min(...SIDES.flatMap((side) => Array.from(laps[side].s, (s, i) => (
      Math.abs(x(s) - at) < 45 && laps[side].v[i] != null ? y(laps[side].v[i]) : bottom))));
    const labels = [];
    for (const side of SIDES) {
      const fade = worstFade(laps[side]);
      if (!fade) continue;
      const at = x((fade.s0 + fade.s1) / 2);
      // The second label goes under the line when both cars fade on the same straight.
      const clash = labels.some((label) => Math.abs(label.at - at) < 80);
      labels.push({
        at,
        node: svg('text', { class: 'fade-label', x: at, y: clash ? y(fade.v1) + 22 : Math.max(top + 12, highest(at) - 7), 'text-anchor': 'middle' },
          `${laps.names[side]}: −${Math.round(fade.v0 - fade.v1)}`),
      });
    }
    plots.speed.inside.replaceChildren(
      ...silence(bottom),
      ...SIDES.flatMap((side) => (laps[side].key?.fades || []).map((fade) => fadeArea(laps[side], side, fade, y))),
      svg('path', { class: 'line line-a', d: line(a, a.v, y) }),
      svg('path', { class: 'line line-b', d: line(b, b.v, y) }),
      ...labels.map((label) => label.node),
    );
  }

  function drawGap() {
    const series = gapSeries(laps.a, laps.b, from, to, 500);
    const found = series.map(([, gap]) => gap);
    const low = Math.min(0, ...found);
    const high = Math.max(0, ...found);
    const room = Math.max(0.03, (high - low) * 0.12);
    const bottom = HEIGHTS.gap - 6;
    const y = scaleY(low < 0 ? low - room : 0, high > 0 ? high + room : 0, 6, bottom);
    scales.gap = y;
    // No minus signs: who is ahead on each side of the zero line is written in words.
    grid(plots.gap, y, ticks(low, high, 3), (value) => String(Math.abs(value)), bottom, false);
    const curve = (limit) => series.map(([s, gap]) => spot(x(s), y(limit(gap)))).join('L');
    const area = (limit) => `M${spot(x(from), y(0))}L${curve(limit)}L${spot(x(to), y(0))}Z`;
    const sideName = (name, at) => svg('text', { class: 'side-name', x: LEFT + 8, y: at }, put(t(texts.aheadShort), { name }));
    plots.gap.inside.replaceChildren(...[
      ...silence(bottom),
      svg('path', { class: 'area area-a', d: area((gap) => Math.max(0, gap)) }),
      svg('path', { class: 'area area-b', d: area((gap) => Math.min(0, gap)) }),
      svg('line', { class: 'zero', x1: LEFT, x2: width - RIGHT, y1: y(0), y2: y(0) }),
      svg('path', { class: 'line line-gap', d: `M${curve((gap) => gap)}` }),
      high > 0.02 && sideName(laps.names.a, 18),
      low < -0.02 && sideName(laps.names.b, bottom - 6),
    ].filter(Boolean));
  }

  function drawPedals() {
    const { a, b } = laps;
    const y = scaleY(0, 100, 6, 56);
    grid(plots.pedals, y, [0, 100], String, 88, true);
    const strip = (side, top) => brakeStretches(laps[side]).map(([s0, s1]) => svg('rect', {
      class: `brake-${side}`, x: x(s0), width: Math.max(1, x(s1) - x(s0)), y: top, height: 8,
    }));
    plots.pedals.back.append(...SIDES.map((side, i) => svg('g', {
      class: `dot-${side}`, transform: `translate(${LEFT - 14} ${70 + i * 12})`,
    }, markShape(side, 3.5))));
    plots.pedals.inside.replaceChildren(
      ...silence(62),
      svg('path', { class: 'line line-a', d: line(a, a.th || [], y) }),
      svg('path', { class: 'line line-b', d: line(b, b.th || [], y) }),
      ...strip('a', 66), ...strip('b', 78),
    );
  }

  function draw() {
    width = body.clientWidth;
    if (!laps || !width) return;
    setLimits();
    for (const [id, plot] of Object.entries(plots)) {
      plot.root.setAttribute('width', width);
      plot.clipBox.setAttribute('width', Math.max(0, width - LEFT - RIGHT));
      plot.line.setAttribute('y2', HEIGHTS[id] - (id === 'gap' ? 6 : 24));
    }
    drawSpeed();
    drawGap();
    drawPedals();
    show(cursor);
  }

  function show(s) {
    cursor = s;
    if (!laps || !width) return;
    const visible = s >= from && s <= to ? '' : 'none';
    const px = x(s).toFixed(2);
    for (const plot of Object.values(plots)) {
      plot.line.setAttribute('transform', `translate(${px} 0)`);
      plot.line.style.display = visible;
      plot.dots.style.display = visible;
    }
    for (const side of SIDES) {
      const now = telemetryAt(laps[side], s);
      dot[side].style.display = now ? '' : 'none';
      if (now) dot[side].setAttribute('transform', `translate(${px} ${scales.speed(now.speed).toFixed(2)})`);
      setText(values.speed[side], fixed(now?.speed));
      setText(values.pedals[side], now?.throttle == null
        ? '–'
        : `${Math.round(now.throttle)}${now.brake ? ` + ${t(texts.brake).toLowerCase()}` : ''}`);
    }
    const gap = gapAt(laps.a, laps.b, s);
    dot.gap.setAttribute('transform', `translate(${px} ${scales.gap(gap).toFixed(2)})`);
    setText(values.gap.a, Math.abs(gap) < 0.0005
      ? t(texts.level)
      : `${put(t(texts.ahead), { name: gap > 0 ? laps.names.a : laps.names.b })} ${fixed(Math.abs(gap), 3)} s`);
  }

  function drawLegend() {
    const lineKey = (side) => h('span', { class: 'key' },
      svg('svg', { class: 'key-line', viewBox: '0 0 36 14', 'aria-hidden': 'true' },
        svg('line', { class: `line line-${side}`, x1: 0, x2: 36, y1: 7, y2: 7 }),
        svg('g', { class: `dot dot-${side}`, transform: 'translate(18 7)' }, markShape(side, 4.5))),
      laps.names[side]);
    const boxKey = (kind, name) => h('span', { class: 'key' }, h('span', { class: `key-box ${kind}` }), name);
    const either = (test) => test(laps.a) || test(laps.b);
    legend.replaceChildren(...[
      lineKey('a'), lineKey('b'),
      either((lap) => lap.key?.fades?.length) && boxKey('key-fade', t(texts.fadeKey)),
      either((lap) => missingStretches(lap).length) && boxKey('key-missing', t(texts.missingKey)),
    ].filter(Boolean));
  }

  function drawParts() {
    parts.replaceChildren(...[t(texts.whole), 'S1', 'S2', 'S3'].map((label, i) => h('button', {
      type: 'button', 'aria-pressed': String(i === part), disabled: i > 0 && !ends.length, onclick: () => onPart(i),
    }, label)));
  }

  // Sideways drags move the cars; up and down still scrolls the page (touch-action: pan-y).
  let held = null;
  const place = (event) => {
    const share = (event.clientX - body.getBoundingClientRect().left - LEFT) / (width - LEFT - RIGHT);
    onPlace(from + Math.min(1, Math.max(0, share)) * (to - from));
  };
  body.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('.plot') || !laps || event.button) return;
    held = event.pointerId;
    body.setPointerCapture(held);
    place(event);
  });
  body.addEventListener('pointermove', (event) => { if (event.pointerId === held) place(event); });
  for (const end of ['pointerup', 'pointercancel']) {
    body.addEventListener(end, () => { if (held !== null) onPlace(null); held = null; });
  }

  const observer = new ResizeObserver(() => { if (body.clientWidth !== width) draw(); });
  observer.observe(body);

  return {
    root: h('section', { class: 'charts' }, h('div', { class: 'charts-head' }, legend, parts), body),
    limits: () => [from, to],
    setLaps(next) {
      laps = next;
      setLimits();
      drawLegend();
      drawParts();
      draw();
    },
    setPart(next) {
      part = next;
      if (!laps) return;
      const focused = parts.contains(document.activeElement);
      setLimits();
      drawParts();
      if (focused) parts.children[part].focus();
      draw();
    },
    show,
    destroy() { observer.disconnect(); },
  };
}
