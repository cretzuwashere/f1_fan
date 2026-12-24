// The charts of the page: pace of two races, lap times and the gap of two drivers, strategies, stints.
import { h, mark, markShape, svg } from '../../core/dom.js';
import { NONE, fixed, lapTime, niceStep, put, signed, ticks } from '../../core/format.js';
import { FLAGS, driverName, tyre, tyreMark } from '../../core/marks.js';
import { lapTicks, linePath, makePlot } from '../../core/plot.js';
import { knowsFlags, lapSeries, limits, periods, stopCounts } from './model.js';
import { plural } from './words.js';
import texts from './texts.js';

const SIDES = ['a', 'b'];
const LEFT = 62;
const STRIP = 17;
const RAIN = { short: 'wet', color: '#3d8bea' };

const share = (value) => (value === null || value === undefined ? NONE : `${signed(value, 1)}%`);

/** What the lines are, with the same signs as everywhere. */
export const legend = (names) => h('div', { class: 'keys-line' }, SIDES.map((side) => h('span', { class: 'key' },
  svg('svg', { class: 'key-line', viewBox: '0 0 36 14', 'aria-hidden': 'true' },
    svg('line', { class: `plot-line line-${side}`, x1: 0, x2: 36, y1: 7, y2: 7 }),
    svg('g', { class: `fill-${side}`, transform: 'translate(18 7)' }, markShape(side, 4.5))),
  names[side])));

const section = (title, text, body, ...tools) => h('section', { class: 'chart' },
  h('div', { class: 'chart-head' }, h('div', null, h('h2', null, title), text && h('p', { class: 'soft' }, text)), tools), body);

/** Marks of time in whole seconds or parts of them, so that 1:25, 1:30 come out. */
function timeTicks(plot, count = 5) {
  const step = niceStep(plot.y.to - plot.y.from, count);
  const digits = step >= 1 ? 0 : 1;
  const format = (value) => {
    const text = lapTime(value);
    return digits ? text.slice(0, -2) : text.slice(0, -4);
  };
  plot.axisY(ticks(plot.y.from, plot.y.to, count), format);
}

function dots(plot, side, at, value) {
  return value === null || value === undefined ? null
    : svg('g', { class: `plot-dot fill-${side}`, transform: `translate(${plot.x(at).toFixed(1)} ${plot.y(value).toFixed(1)})` }, markShape(side, 4));
}

/** Laps the source lost (Miami 2025) leave a hole in the line, not a straight piece. */
function broken(n, y) {
  const [xs, ys] = [[], []];
  n.forEach((lap, i) => {
    if (i && lap - n[i - 1] > 1) { xs.push(lap - 1); ys.push(null); }
    xs.push(lap);
    ys.push(y[i]);
  });
  return [xs, ys];
}

const labelRow = (side, name, value, more) => h('div', { class: 'label-row' }, mark(side), h('span', null, name), h('strong', null, value), more && h('span', { class: 'soft' }, more));

// ---- Two races ----------------------------------------------------------------------------

/** The longest run of laps without a flag: where a word can be read. */
function openPart(list, from, to) {
  let best = [from, from - 1];
  let start = from;
  for (let n = from; n <= to + 1; n += 1) {
    const taken = n > to || list.some((one) => one.kind !== 'WET' && n >= one.from && n <= one.to);
    if (!taken) continue;
    if (n - 1 - start > best[1] - best[0]) best = [start, n - 1];
    start = n + 1;
  }
  return best;
}

/** Safety cars, red flags and rain, a row for each race, so that two races never cover each other. */
function periodRows(ctx, plot, lists) {
  return SIDES.flatMap((side, i) => {
    // An empty row would say that there was no safety car.
    if (!lists[side]) return [];
    const y = 2 + i * STRIP;
    return [
      svg('g', { class: `fill-${side}`, transform: `translate(${LEFT - 14} ${y + 7})` }, markShape(side, 4)),
      svg('line', { class: 'plot-grid', x1: LEFT, x2: plot.width - plot.right, y1: y + 7, y2: y + 7 }),
      // Rain first: a safety car in the rain lies on top of it.
      ...[...lists[side]].sort((p, q) => Number(q.kind === 'WET') - Number(p.kind === 'WET')).flatMap(({ kind, from, to }) => {
        const wet = kind === 'WET';
        const { color, short } = wet ? { ...RAIN, short: ctx.t(texts.wet) } : FLAGS[kind];
        const px = (n) => plot.x(Math.min(plot.x.to, Math.max(plot.x.from, n)));
        const [x1, wide] = [px(from - 0.5), Math.max(3, px(to + 0.5) - px(from - 0.5))];
        const [free0, free1] = wet ? openPart(lists[side], from, to) : [from, to];
        const room = px(free1 + 0.5) - px(free0 - 0.5);
        return [
          svg('rect', { class: 'period', x: x1, width: wide, y, height: STRIP - 3, fill: color }),
          room > short.length * 6.5 + 2 ? svg('text', { class: 'period-name', x: px(free0 - 0.5) + room / 2, y: y + 11, 'text-anchor': 'middle' }, short) : null,
        ];
      }),
    ].filter(Boolean);
  });
}

export function paceChart(ctx, { series, two, names }) {
  const { t } = ctx;
  const lists = Object.fromEntries(SIDES.map((side) => [side, knowsFlags(two[side].timing) ? periods(two[side].timing) : null]));
  const any = lists.a?.length || lists.b?.length;
  const last = Math.max(series.a.n.length, series.b.n.length);
  const [low, high] = limits([...series.a.y, ...series.b.y], series.share ? 1 : 1.5);
  const write = series.share ? share : lapTime;
  const now = (side, n) => (lists[side] || []).filter(({ from, to }) => n >= from && n <= to)
    .map(({ kind }) => (kind === 'WET' ? t(texts.wet).toLowerCase() : FLAGS[kind].short)).join(', ');
  const plot = makePlot({
    height: 300, left: LEFT, top: any ? 2 * STRIP + 8 : 10, name: t(texts.paceTitle),
    draw(own) {
      own.scales({ x: [1, Math.max(2, last)], y: [low, high] });
      if (series.share) own.axisY(ticks(low, high, 5), share);
      else timeTicks(own);
      own.axisX(lapTicks(1, last, own.width / 70));
      if (any) own.back.append(...periodRows(ctx, own, lists));
      for (const side of SIDES) own.inside.append(svg('path', { class: `plot-line line-${side}`, d: linePath(series[side].n, series[side].y, own.x, own.y) }));
    },
    hover(n) {
      if (n === null) return null;
      return [h('strong', null, put(t(texts.lapN), { n })), SIDES.map((side) => {
        if (n > series[side].n.length) return null;
        const value = series[side].y[n - 1];
        return labelRow(side, names[side], value === null ? t(texts.noClean) : write(value), now(side, n));
      })];
    },
  });
  return { root: section(t(texts.paceTitle), t(series.share ? texts.paceShare : texts.paceText), plot.root, legend(names)), plots: [plot] };
}

/** The tyres of every car, both races on one scale of laps. */
export function strategies(ctx, { two, names }) {
  const { t, lang } = ctx;
  const known = SIDES.filter((side) => two[side].timing.has.includes('stints') && two[side].timing.drivers.some((driver) => driver.stints.length));
  // One race alone is no comparison; the page of the race shows it.
  if (known.length < 2) return null;
  const last = Math.max(...known.map((side) => two[side].timing.laps));
  let all = false;
  const box = h('div', { class: 'two' });
  const toggle = h('button', { type: 'button', class: 'button', onclick: () => { all = !all; draw(); } });

  function stint(driver, { compound, from, to, age }) {
    const end = Math.min(to ?? driver.done, Math.max(driver.done, from));
    const sign = tyre(compound);
    const laps = end - from + 1;
    return h('span', {
      class: 'stint', style: { '--from': `${((from - 1) / last) * 100}%`, '--wide': `${(laps / last) * 100}%`, '--tyre': sign.color },
      title: `${t(sign)}, ${put(t(texts.lapN), { n: `${from}–${end}` })}${age ? `, ${put(plural(lang, age, texts.tyreAge), { name: '' }).replace(/^, /, '')}` : ''}`,
    }, laps / last > 0.03 ? sign.letter : '', laps / last > 0.09 ? h('small', null, String(laps)) : '');
  }

  function counts(timing) {
    const list = stopCounts(timing).map(([n, cars]) => put(n ? plural(lang, n, texts.stopCount) : t(texts.noStop), { cars: plural(lang, cars, texts.cars) }));
    return put(t(texts.ofFinished), { list: list.join(', ') });
  }

  function draw() {
    toggle.textContent = t(all ? texts.topCars : texts.allCars);
    toggle.setAttribute('aria-expanded', String(all));
    box.replaceChildren(...SIDES.map((side) => {
      const { timing } = two[side];
      const title = h('h3', null, mark(side), names[side]);
      const drivers = timing.drivers.filter((driver) => driver.stints.length && driver.done > 0).slice(0, all ? undefined : 10);
      return h('div', null, title, h('p', { class: 'soft' }, counts(timing)),
        h('ol', { class: 'cars' }, drivers.map((driver) => h('li', null,
          h('span', { class: 'figures soft' }, driver.pos ?? NONE), driverName(driver),
          h('span', { class: 'stints' }, driver.stints.filter((one) => one.from <= driver.done).map((one) => stint(driver, one)))))));
    }));
  }
  draw();
  return { root: section(t(texts.strategies), null, box, toggle), plots: [] };
}

// ---- Two drivers --------------------------------------------------------------------------

export function lapsChart(ctx, { two, names, onlyShare, onHover }) {
  const { t } = ctx;
  let inShare = onlyShare;
  let series;
  const last = Math.max(two.a.timing.laps, two.b.timing.laps);
  const strips = SIDES.every((side) => two[side].stints.length);
  const text = h('p', { class: 'soft' });
  const plot = makePlot({
    height: 330 + (strips ? 44 : 0), left: LEFT, bottom: 26 + (strips ? 44 : 0), name: t(texts.lapsTitle),
    draw(own) {
      series = Object.fromEntries(SIDES.map((side) => [side, lapSeries(two[side], inShare)]));
      const [low, high] = limits([...series.a.clean, ...series.b.clean], inShare ? 1 : 1.5);
      own.scales({ x: [1, Math.max(2, last)], y: [low, high] });
      if (inShare) own.axisY(ticks(low, high, 5), share);
      else timeTicks(own);
      own.axisX(lapTicks(1, last, own.width / 70));
      if (inShare) own.back.append(svg('line', { class: 'zero', x1: LEFT, x2: own.width - own.right, y1: own.y(0), y2: own.y(0) }));
      for (const side of SIDES) {
        const { n, all, clean, pits } = series[side];
        own.inside.append(
          svg('path', { class: `plot-line is-thin line-${side}`, d: linePath(...broken(n, all), own.x, own.y) }),
          svg('path', { class: `plot-line line-${side}`, d: linePath(...broken(n, clean), own.x, own.y) }),
          ...clean.map((value, i) => dots(own, side, n[i], value)).filter(Boolean));
        for (const lap of pits) own.back.append(svg('line', { class: `pit line-${side}`, x1: own.x(lap + 0.5), x2: own.x(lap + 0.5), y1: own.top, y2: own.height - own.bottom }));
      }
      if (strips) own.front.append(...tyreRows(own));
    },
    hover(n) {
      onHover?.(n);
      if (n === null) return null;
      return [h('strong', null, put(t(texts.lapN), { n })), SIDES.map((side) => {
        const { n: laps, all, pits } = series[side];
        const i = laps.indexOf(n);
        if (i < 0) return null;
        const stint = two[side].stints.find((one) => one.from <= n && n <= one.to);
        const more = [stint?.compound && t(tyre(stint.compound)), pits.includes(n) && t(texts.stop)].filter(Boolean).join(', ');
        return labelRow(side, names[side], inShare ? share(all[i]) : lapTime(all[i]), more);
      })];
    },
  });

  function tyreRows(own) {
    return SIDES.flatMap((side, i) => {
      const y = own.height - 40 + i * 20;
      return [
        svg('g', { class: `fill-${side}`, transform: `translate(${LEFT - 14} ${y + 8})` }, markShape(side, 4)),
        ...two[side].stints.flatMap(({ compound, from, to }) => {
          const { color, letter } = tyre(compound);
          const [x1, x2] = [own.x(Math.max(1, from - 0.5)), own.x(Math.min(own.x.to, to + 0.5))];
          return [
            svg('rect', { class: 'tyre-bar', x: x1 + 1, width: Math.max(1, x2 - x1 - 2), y, height: 16, fill: color }),
            x2 - x1 > 14 ? svg('text', { class: 'tyre-letter', x: (x1 + x2) / 2, y: y + 12, 'text-anchor': 'middle' }, letter) : null,
          ].filter(Boolean);
        }),
      ];
    });
  }

  const buttons = [false, true].map((value) => h('button', { type: 'button', onclick: () => { inShare = value; press(); plot.redraw(); } }, t(value ? texts.asField : texts.asTimes)));
  function press() {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(Boolean(i) === inShare)));
    text.textContent = inShare ? t(texts.fieldText) : t(texts.lapsText);
  }
  press();
  const body = h('div', null, text, plot.root);
  return {
    root: section(t(texts.lapsTitle), null, body, legend(names), !onlyShare && h('div', { class: 'group' }, buttons)),
    plots: [plot],
  };
}

/** Who is ahead: above the line it is A, below it B. */
export function gapChart(ctx, { gap, names, last, onHover }) {
  const { t, lang } = ctx;
  const values = gap.y.filter((value) => value !== null);
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  const room = Math.max(0.5, (high - low) * 0.2); // the names stand there
  const words = gap.real ? texts.ahead : texts.faster;
  const plot = makePlot({
    height: 220, left: LEFT, name: t(gap.real ? texts.gapTitle : texts.wonTitle),
    draw(own) {
      own.scales({ x: [1, Math.max(2, last)], y: [low < 0 ? low - room : -room / 2, high > 0 ? high + room : room / 2] });
      own.axisY(ticks(own.y.from, own.y.to, 4), (value) => `${fixed(Math.abs(value), Number.isInteger(value) ? 0 : 1)} s`);
      own.axisX(lapTicks(1, last, own.width / 70));
      const area = (limit) => {
        let path = '';
        let run = [];
        const close = () => {
          if (run.length > 1) path += `M${own.x(run[0][0]).toFixed(1)} ${own.y(0).toFixed(1)}${run.map(([n, y]) => `L${own.x(n).toFixed(1)} ${own.y(limit(y)).toFixed(1)}`).join('')}L${own.x(run.at(-1)[0]).toFixed(1)} ${own.y(0).toFixed(1)}Z`;
          run = [];
        };
        gap.n.forEach((n, i) => { if (gap.y[i] === null) close(); else run.push([n, gap.y[i]]); });
        close();
        return path;
      };
      own.inside.append(
        svg('path', { class: 'area fill-a', d: area((value) => Math.max(0, value)) }),
        svg('path', { class: 'area fill-b', d: area((value) => Math.min(0, value)) }),
        svg('line', { class: 'zero', x1: LEFT, x2: own.width - own.right, y1: own.y(0), y2: own.y(0) }),
        svg('path', { class: 'plot-line line-gap', d: linePath(gap.n, gap.y, own.x, own.y) }));
      if (high > 0) own.front.append(svg('text', { class: 'plot-name side-name', x: LEFT + 8, y: own.top + 12 }, put(t(words), { name: names.a })));
      if (low < 0) own.front.append(svg('text', { class: 'plot-name side-name', x: LEFT + 8, y: own.height - own.bottom - 7 }, put(t(words), { name: names.b })));
    },
    hover(n) {
      onHover?.(n);
      if (n === null) return null;
      const i = gap.n.indexOf(n);
      const value = i < 0 ? null : gap.y[i];
      const by = gap.real ? texts.aheadBy : texts.fasterBy;
      return [h('strong', null, put(t(texts.lapN), { n })), h('div', null, value === null ? t(texts.noClean)
        : Math.abs(value) < 0.005 ? t(texts.level) : put(t(by), { name: value > 0 ? names.a : names.b, d: fixed(Math.abs(value), 2) }))];
    },
  });
  const text = gap.real ? t(texts.gapText) : plural(lang, gap.laps, { en: [texts.wonText.en[1], texts.wonText.en[1]], ro: [texts.wonText.ro[1], texts.wonText.ro[1]] });
  return { root: section(t(gap.real ? texts.gapTitle : texts.wonTitle), text, plot.root), plots: [plot] };
}

export function stintTables(ctx, { two, names }) {
  const { t } = ctx;
  if (!SIDES.every((side) => two[side].stints.length)) return null;
  const cols = texts.stintCols;
  const table = (side) => {
    const { stints } = two[side];
    const title = h('h3', null, mark(side), names[side]);
    return h('div', { class: 'scroll' }, title, h('table', { class: 'figures' },
      h('thead', null, h('tr', null, ['tyre', 'laps', 'age', 'pace', 'best', 'wear'].map((id) => h('th', { scope: 'col' }, t(cols[id]))))),
      h('tbody', null, stints.map((stint) => h('tr', null,
        h('th', { scope: 'row' }, tyreMark(stint.compound), ' ', t(tyre(stint.compound))),
        h('td', null, `${stint.from}–${stint.to}`),
        h('td', null, stint.age === null ? NONE : stint.age ? String(stint.age) : t(texts.fresh)),
        h('td', null, lapTime(stint.pace)),
        h('td', null, lapTime(stint.best)),
        h('td', null, stint.wear === null ? NONE : `${signed(stint.wear, 3)} s`))))));
  };
  return { root: section(t(texts.stints), t(texts.stintNote), h('div', { class: 'two' }, SIDES.map(table))), plots: [] };
}
