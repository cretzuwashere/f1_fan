// Qualifying, practice and testing: the order at any moment, how the times fell, runs and long runs.
import { h, setText, svg } from '../../core/dom.js';
import { fixed, lapTime, put, signed, ticks } from '../../core/format.js';
import { FLAGS, tyre, tyreMark } from '../../core/marks.js';
import { flagTag, makeTower, weatherText } from './replay.js';
import { weatherAt } from './model.js';
import { goOn, isQualifying, longRuns, orderAt, phases, records, runs, timedLaps, tyreUse } from './running.js';
import { clock } from './common.js';
import { endNames, section } from './page.js';
import { folded } from './sections.js';
import texts from './texts.js';

/** What the parts below share, worked out once. */
export function readSession(timing) {
  const parts = phases(timing);
  const laps = timedLaps(timing, parts);
  const all = runs(timing);
  const end = Math.max(0, ...parts.map((part) => part.to), ...laps.map((lap) => lap.end), ...all.map((run) => run.to));
  return { parts, laps, runs: all, best: records(laps), end: Math.ceil(end / 10) * 10, quali: isQualifying(timing) };
}

const partName = (page, k) => `${page.timing.type === 'SQ' ? 'SQ' : 'Q'}${k + 1}`;
const flagsAt = (timing, at) => timing.flags.filter((flag) => at >= flag.from && at <= flag.to);

export function sessionStrip(page, session) {
  return (x) => [
    ...session.parts.map((part, k) => session.quali && [
      svg('rect', { class: 'strip-part', x: x(part.from), width: x(part.to) - x(part.from), y: 11, height: 7 }),
      svg('text', { class: 'strip-name', x: x(part.from) + 3, y: 9 }, partName(page, k)),
    ]).flat(),
    ...page.timing.flags.filter((flag) => ['RED', 'SC', 'VSC', 'DOUBLE'].includes(flag.kind)).map((flag) => svg('rect', {
      class: `strip-flag flag-${flag.kind}`, x: x(Math.max(0, flag.from)), width: Math.max(2, x(Math.min(page.to, flag.to)) - x(Math.max(0, flag.from))), y: flag.kind === 'RED' ? 0 : 22, height: flag.kind === 'RED' ? 30 : 8, fill: FLAGS[flag.kind].color,
    })),
  ].filter(Boolean);
}

export function sessionMoment(page, session) {
  const { t, timing } = page;
  return (at) => {
    const k = session.parts.findLastIndex((part) => at >= part.from);
    const part = session.parts[Math.max(0, k)];
    const pause = session.quali && at > part.to;
    const kinds = [...new Set(flagsAt(timing, at).map((flag) => flag.kind))].slice(0, 2);
    const weather = weatherAt(timing, at);
    return {
      main: session.quali ? `${partName(page, Math.max(0, k))} ${clock(at - part.from)}` : clock(at),
      more: [
        pause && h('span', { class: 'soft' }, t(texts.partOver)), ...kinds.map((kind) => flagTag(t, kind)),
        weather && h('span', { class: 'soft' }, weatherText(t, weather)),
      ],
    };
  };
}

export function sessionTower(page, session) {
  const { t, timing } = page;
  const tyres = timing.has.includes('stints');
  const tower = makeTower(page, {
    kind: 'session',
    head: [['', t(texts.place)], [t(texts.driver)], [t(texts.lapTimeShort), t(texts.lapTime)], [t(texts.gapShort), t(texts.toLeader)], tyres ? [t(texts.tyresShort), t(texts.tyresAge)] : [''], ['']],
    cells(row, k) {
      const state = row.state === 'out' ? put(t(texts.outIn), { part: partName(page, row.since) }) : row.state === 'danger' && row.time !== null ? t(texts.danger) : row.state === 'dns' ? t(texts.noTime) : '';
      return {
        key: JSON.stringify([k, row.time, row.gap, row.compound, row.age, state]),
        before: [k + 1],
        after: [
          row.time === null ? '–' : lapTime(row.time), row.gap === null || row.gap === 0 ? '' : `+${fixed(row.gap, 3)}`,
          tyres && row.compound ? [tyreMark(row.compound), h('span', { class: 'tyre-age' }, row.age ?? '')] : '',
          h('span', { class: `last${row.state === 'danger' ? ' is-pit' : ''}` }, state),
        ],
      };
    },
  });
  const draw = (at) => {
    const { rows } = orderAt(timing, at, session);
    // At the end the official result stands: it knows penalties and times taken away later.
    const over = at >= page.to && timing.drivers.some((driver) => driver.pos !== null);
    tower.draw(over ? [...rows].sort((a, b) => (timing.drivers[a.i].pos ?? 99) - (timing.drivers[b.i].pos ?? 99)) : rows);
  };
  page.onCursor(draw);
  draw(page.cursor);
  return h('div', { class: 'tower-box' }, tower.root);
}

/** Every timed lap as a dot, the best time so far as a falling line. */
export function fallingTimes(page, session) {
  const { t, timing, drivers } = page;
  const { parts, laps, best, quali } = session;
  if (!laps.length) return h('div', { class: 'lines' }, h('p', { class: 'soft' }, t(texts.noLaps)));
  const caption = h('p', { class: 'caption' }, t(quali ? texts.fallCaptionQ : texts.fallCaption));
  const top = Math.min(...laps.map((lap) => lap.t));
  const sorted = laps.map((lap) => lap.t).sort((a, b) => a - b);
  const limit = Math.min(top * 1.06, Math.max(top * 1.02, sorted[Math.floor(sorted.length * (quali ? 0.9 : 0.6))]));
  const shown = laps.filter((lap) => lap.t <= limit);
  const near = (value, high, reach = 26) => {
    let found = null;
    let far = reach;
    for (const lap of shown) {
      const distance = Math.hypot(plot.x(lap.end) - plot.x(value), plot.y(lap.t) - high) - (page.chosen.has(lap.i) ? 6 : 0);
      if (distance < far) { far = distance; found = lap; }
    }
    return found;
  };
  const plot = page.plot({
    height: 470, left: 66, right: 50, top: 16, name: t(texts.fallTitle), step: page.step,
    draw(own) {
      own.scales({ x: [page.from, page.to], y: [top - 0.25, limit + 0.1] });
      own.axisY(ticks(top, limit, 7), (value) => lapTime(value).replace(/00$/, ''));
      own.axisX(ticks(0, page.to / 60, own.width / 80).map((value) => value * 60), (value) => `${Math.round(value / 60)}′`);
      const height = own.height - own.top - own.bottom;
      for (const flag of timing.flags.filter((one) => one.kind === 'RED' && one.from < page.to)) {
        own.back.append(svg('rect', { class: 'flag-band', x: own.x(Math.max(0, flag.from)), width: own.x(Math.min(page.to, flag.to)) - own.x(Math.max(0, flag.from)), y: own.top, height, fill: FLAGS.RED.color }));
      }
      parts.forEach((part, k) => {
        if (quali) own.back.append(svg('text', { class: 'flag-name', x: own.x(part.from) + 4, y: own.top + 2 }, partName(page, k)), svg('line', { class: 'part-end', x1: own.x(part.to), x2: own.x(part.to), y1: own.top, y2: own.height - own.bottom }));
        const falls = best.filter((lap) => lap.part === k && lap.t <= limit);
        if (!falls.length) return;
        const until = Math.max(part.to, ...laps.filter((lap) => lap.part === k).map((lap) => lap.end));
        const steps = falls.map((lap, n) => `${n ? 'L' : 'M'}${own.x(lap.end)} ${n ? own.y(falls[n - 1].t) : own.y(lap.t)}L${own.x(lap.end)} ${own.y(lap.t)}`).join('');
        own.inside.append(svg('path', { class: 'best-line', d: `${steps}L${own.x(until)} ${own.y(falls.at(-1).t)}` }));
      });
      const order = [...shown].sort((a, b) => Number(page.chosen.has(a.i)) - Number(page.chosen.has(b.i)));
      for (const lap of order) {
        const on = page.chosen.has(lap.i);
        own.inside.append(svg('circle', { class: on ? 'dot is-on' : 'lap-dot', cx: own.x(lap.end), cy: own.y(lap.t), r: on ? 5.5 : 3.2, fill: on ? page.style(lap.i).color : null }));
      }
      own.front.append(...endNames(own, [...page.chosen].map((i) => {
        const mine = shown.filter((lap) => lap.i === i);
        const last = mine.filter((lap) => lap.part === mine.at(-1)?.part).sort((a, b) => a.t - b.t)[0];
        return last ? { text: page.code(i), y: own.y(last.t), on: true } : null;
      }).filter(Boolean)));
    },
    hover(value, high) {
      if (value === null) { plot.show(page.cursor); return null; }
      if (!page.playing) page.setCursor(value);
      const lap = near(value, high);
      if (!lap) return null;
      return [h('div', { class: 'label-title' }, drivers[lap.i].name), h('div', null, h('b', null, lapTime(lap.t)), lap.t > top ? ` ${signed(lap.t - top, 3)}` : ''),
        h('div', null, lap.compound && tyreMark(lap.compound), ' ', lap.age !== null ? put(t(texts.tyreLaps), { n: lap.age }) : ''),
        best.includes(lap) && h('div', { class: 'soft' }, lap.by ? put(t(texts.beatBy), { n: fixed(lap.by, 3) }) : t(texts.firstBest))];
    },
    pick(value, high) { const lap = near(value, high); if (lap) page.toggle(lap.i); },
  });
  page.onCursor((at) => plot.show(at));
  page.onChosen(() => plot.redraw());
  plot.show(page.cursor);
  return h('div', { class: 'lines' }, h('div', { class: 'line-head' }, h('h3', null, t(texts.fallTitle)), caption), plot.root);
}

/** What happened around the moment of the cursor. */
export function sessionEvents(page, session) {
  const { t } = page;
  const title = h('h3');
  const list = h('ul', { class: 'events' });
  function draw(at) {
    const found = session.best.filter((lap) => lap.end <= at).slice(-5).reverse();
    setText(title, t(texts.lastBests));
    list.replaceChildren(...(found.length ? found.map((lap) => h('li', { class: 'event' },
      h('span', { class: 'soft figures' }, session.quali ? `${partName(page, lap.part)} ${clock(lap.end - session.parts[lap.part].from)}` : clock(lap.end)), page.who(lap.i), h('b', { class: 'figures' }, lapTime(lap.t)),
      lap.compound && tyreMark(lap.compound), lap.by ? h('span', { class: 'soft' }, put(t(texts.beatBy), { n: fixed(lap.by, 3) })) : '')) : [h('li', { class: 'soft' }, t(texts.noTimeYet))]));
  }
  page.onCursor(draw);
  draw(page.cursor);
  return h('div', { class: 'events-box' }, title, list);
}

export function qualiPart(page) {
  const { t, timing, drivers } = page;
  if (!drivers.some((driver) => driver.q?.some((time) => time !== null))) return null;
  const best = [0, 1, 2].map((k) => Math.min(...drivers.map((driver) => driver.q?.[k] ?? Infinity)));
  const pole = drivers.find((driver) => driver.pos === 1);
  const second = drivers.find((driver) => driver.pos === 2);
  const limits = [0, 1].map((k) => goOn(timing, k));
  const edge = (k) => {
    const inside = drivers.filter((driver) => driver.q?.[k]).map((driver) => ({ driver, time: driver.q[k] })).sort((a, b) => a.time - b.time);
    const [last, first] = [inside[limits[k] - 1], inside[limits[k]]];
    return last && first ? put(t(texts.edge), { part: partName(page, k), name: first.driver.name, n: fixed(first.time - last.time, 3) }) : '';
  };
  // Against the best of the last part he has a time in: times of other parts do not compare.
  const behind = (driver) => {
    const k = [2, 1, 0].find((part) => driver.q?.[part]);
    return k === undefined || driver.q[k] === best[k] ? '' : signed(driver.q[k] - best[k], 3);
  };
  const lead = [pole && second && pole.time !== null && second.time !== null && second.gap !== null ? put(t(texts.poleLead), { name: pole.name, time: lapTime(pole.time), n: fixed(second.gap, 3), other: second.name }) : '', edge(1), edge(0)].filter(Boolean).join(' ');
  return section('quali', t(texts.qualiTitle), lead, h('div', { class: 'table-box' }, h('table', { class: 'figures-table quali-table' },
    h('thead', null, h('tr', null, ['', t(texts.driver), t(texts.team), partName(page, 0), partName(page, 1), partName(page, 2), t(texts.gapShort)].map((one) => h('th', { scope: 'col' }, one)))),
    h('tbody', null, drivers.map((driver, i) => h('tr', { class: limits.includes(driver.pos) ? 'is-edge' : null },
      h('td', null, driver.pos ?? '–'), h('td', null, page.who(i)), h('td', { class: 'soft' }, driver.team),
      [0, 1, 2].map((k) => {
        const time = driver.q?.[k] ?? null;
        const before = driver.q?.[k - 1] ?? null;
        return h('td', null, time === null ? '' : time === best[k] ? h('b', { class: 'is-best' }, '★ ', lapTime(time)) : lapTime(time), time !== null && before !== null && h('small', null, signed(time - before, 3)));
      }), h('td', null, driver.status === 'dsq' ? t(texts.dsq) : behind(driver))))))),
  h('p', { class: 'note' }, t(texts.qualiNote)));
}

export function runsPart(page, session) {
  const { t, timing, drivers } = page;
  if (!session.runs.length) return null;
  const use = tyreUse(timing);
  const total = new Map(use.map((row) => [row.i, row]));
  const rows = (session.quali ? drivers.map((driver, i) => i).filter((i) => total.has(i)) : use.map((row) => row.i)).map((i) => ({ i }));
  const tyres = timing.has.includes('stints');
  const kinds = [...new Set(session.runs.map((run) => run.compound))].filter(Boolean);
  const plot = page.rowPlot({
    rows: () => rows, name: t(texts.runsTitle), room: 24, right: 52, x: () => [page.from, page.to],
    axis: (own) => own.axisX(ticks(0, page.to / 60, own.width / 80).map((value) => value * 60), (value) => `${Math.round(value / 60)}′`),
    bands: (own) => timing.flags.filter((flag) => flag.kind === 'RED' && flag.from < page.to).map((flag) => svg('rect', { class: 'flag-band', x: own.x(Math.max(0, flag.from)), width: own.x(Math.min(page.to, flag.to)) - own.x(Math.max(0, flag.from)), y: own.top, height: own.height - own.top - own.bottom, fill: FLAGS.RED.color })),
    draw({ i }, y, own) {
      const dim = page.chosen.size > 0 && !page.chosen.has(i);
      return session.runs.filter((run) => run.i === i).map((run) => {
        const [left, right] = [own.x(run.from), own.x(Math.min(run.to, page.to))];
        const width = Math.max(2, right - left - 1);
        const { color } = tyre(run.compound);
        return svg('g', { class: dim ? 'is-dim' : null }, svg('rect', { x: left, y: y - 7, width, height: 14, rx: 2, fill: color, 'fill-opacity': run.age ? 0.62 : 1 }),
          width > 16 && svg('text', { class: 'bar-text', x: left + 4, y, dy: '0.36em', fill: ['MEDIUM', 'HARD'].includes(run.compound) || !run.compound ? '#14171a' : '#ffffff' }, `${tyres && width > 30 ? `${tyre(run.compound).letter} ` : ''}${run.laps}`));
      });
    },
    after: (own) => rows.forEach((row, k) => own.front.append(svg('text', { class: 'plot-tick', x: own.width - own.right + 10, y: own.y(k + 0.5), dy: '0.35em' }, total.get(row.i).total))),
    label({ i }, at) {
      const run = session.runs.find((one) => one.i === i && at >= one.from && at <= one.to);
      const { on, total: laps } = total.get(i);
      return [h('div', { class: 'label-title' }, drivers[i].name),
        run && h('div', null, tyres && tyreMark(run.compound), ' ', put(t(run.laps === 1 ? texts.runLap : texts.runLaps), { n: run.laps }), run.age === null ? '' : `, ${t(run.age ? texts.usedSet : texts.newSet).replace('{n}', run.age)}`),
        h('div', { class: 'soft' }, `${put(t(texts.inAll), { n: laps })}${tyres ? `: ${Object.entries(on).map(([kind, count]) => `${count} ${t(tyre(kind))}`).join(', ')}` : ''}`)];
    },
  });
  const busiest = use[0];
  return section('runs', t(texts.runsTitle), put(t(texts.runsLead), { name: drivers[busiest.i].name, n: busiest.total }),
    tyres && h('p', { class: 'keys-line' }, kinds.map((kind) => h('span', null, tyreMark(kind), ' ', t(tyre(kind)))), h('span', { class: 'soft' }, t(texts.runNote))), plot.root,
    folded(t(texts.lapsPerTyre), [t(texts.driver), ...kinds.map((kind) => t(tyre(kind))), t(texts.allLaps)], use.map((row) => [page.who(row.i), ...kinds.map((kind) => row.on[kind] ?? ''), row.total])));
}

export function longPart(page, session) {
  if (session.quali) return null;
  const { t, timing, drivers } = page;
  const list = longRuns(timing);
  if (list.length < 3) return null;
  const best = new Map();
  for (const run of list) if (!best.has(run.compound)) best.set(run.compound, run.middle);
  const line = (run) => [page.who(run.i), [run.compound && tyreMark(run.compound), ' ', run.compound ? t(tyre(run.compound)) : ''], run.count, run.age === null ? '–' : run.age, lapTime(run.middle), run.middle === best.get(run.compound) ? h('b', { class: 'is-best' }, '★') : signed(run.middle - best.get(run.compound), 3), run.trend === null ? '–' : `${signed(run.trend, 2)} s`];
  const kinds = [...best.keys()].sort((a, b) => list.filter((run) => run.compound === b).length - list.filter((run) => run.compound === a).length);
  const head = [t(texts.driver), t(texts.tyresShort), t(texts.laps), t(texts.ageStart), t(texts.middleHead), t(texts.toBestRun), t(texts.trendHead)];
  return section('long', t(texts.longTitle), put(t(texts.longLead), { n: list.length, name: drivers[list[0].i].name, time: lapTime(list[0].middle), tyre: list[0].compound ? t(tyre(list[0].compound)) : '' }),
    h('div', { class: 'table-box' }, h('table', { class: 'figures-table long-table' }, h('thead', null, h('tr', null, head.map((one) => h('th', { scope: 'col' }, one)))),
      kinds.map((kind) => h('tbody', null, list.filter((run) => run.compound === kind).map((run) => h('tr', null, line(run).map((cell) => h('td', null, cell)))))))),
    h('p', { class: 'note' }, t(texts.longNote)));
}
