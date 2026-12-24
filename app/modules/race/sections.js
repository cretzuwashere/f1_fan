// The parts of the page below the replay of a race: tyres, stops, pace, passes, championship.
import { h, svg } from '../../core/dom.js';
import { fixed, lapTime, median, put, signed, ticks } from '../../core/format.js';
import { FLAGS, flagBands, lineColor, tyre, tyreMark } from '../../core/marks.js';
import { lapTicks } from '../../core/plot.js';
import { gridToFinish, passes, pitStops, racePace, standings, stintPace, tyreLoss, undercuts } from './model.js';
import { choice, section } from './page.js';
import texts from './texts.js';

const shortTime = (value) => lapTime(value).replace(/(\.\d)\d\d$/, '$1');
const tyreName = (t, compound) => t(tyre(compound));

/** A folded table under a chart: the same figures, all of them. */
export const folded = (title, head, rows, note) => h('details', { class: 'folded' }, h('summary', null, title),
  h('div', { class: 'table-box' }, h('table', { class: 'figures-table' },
    h('thead', null, h('tr', null, head.map((one) => h('th', { scope: 'col' }, one)))),
    h('tbody', null, rows.map((row) => h('tr', null, row.map((cell) => h('td', null, cell))))))), note && h('p', { class: 'note' }, note));

/** Letters inside a coloured bar: dark on the light compounds, white on the others. */
const inkOn = (compound) => (['MEDIUM', 'HARD'].includes(compound) || !compound ? '#14171a' : '#ffffff');

export function tyresPart(page, race) {
  if (!race.has.has('stints')) return null;
  const { t } = page;
  const { laps, drivers } = race;
  const rows = () => drivers.map((driver, i) => ({ i })).filter(({ i }) => race.started(i) && drivers[i].stints.length);
  const used = [...new Set(drivers.flatMap((driver) => driver.stints.map((stint) => stint.compound)))].filter(Boolean);
  const plot = page.rowPlot({
    rows, isLaps: true, room: 25, name: t(texts.tyresTitle),
    x: () => [0.5, laps + 0.5],
    axis: (own) => own.axisX(lapTicks(1, laps, own.width / 70)),
    bands: (own) => flagBands(own, race.timing.flags),
    draw({ i }, y, own) {
      const driver = drivers[i];
      const dim = page.chosen.size > 0 && !page.chosen.has(i);
      return driver.stints.filter((stint) => stint.from <= Math.max(1, driver.done)).map((stint) => {
        const to = Math.min(stint.to, Math.max(1, driver.done));
        const [left, right] = [own.x(stint.from - 0.5), own.x(to + 0.5)];
        const { letter, color } = tyre(stint.compound);
        const width = Math.max(1, right - left - 2);
        const count = to - stint.from + 1;
        const words = width > 74 && stint.age ? `${letter} ${count} (${stint.age})` : width > 34 ? `${letter} ${count}` : width > 13 ? letter : '';
        return svg('g', { class: dim ? 'is-dim' : null },
          svg('rect', { x: left + 1, y: y - 8, width, height: 16, rx: 2, fill: color }),
          words && svg('text', { class: 'bar-text', x: left + 6, y, dy: '0.36em', fill: inkOn(stint.compound) }, words));
      }).concat(
        driver.pits.filter((pit) => pit.kind === 'red').map((pit) => svg('path', { class: 'red-stop', d: `M${own.x(pit.lap + 0.5)} ${y - 11}v22` })),
        driver.status === 'dnf' ? svg('path', { class: 'out-mark', d: `M${own.x(driver.done + 0.5) + 4} ${y - 4}l8 8m0 -8l-8 8` }) : null,
      );
    },
    label({ i }, n) {
      const driver = drivers[i];
      const stint = driver.stints.find((one) => n >= one.from && n <= one.to);
      if (!stint || n > driver.done) return [h('div', { class: 'label-title' }, driver.name), t(texts.givesUp)];
      const own = stintPace(race, i).find((one) => one.from === stint.from);
      return [
        h('div', { class: 'label-title' }, driver.name),
        h('div', null, tyreMark(stint.compound), ' ', put(t(texts.stintFrom), { name: tyreName(t, stint.compound), from: stint.from, to: own.to })),
        h('div', { class: 'soft' }, stint.age === null ? '' : t(stint.age ? texts.usedSet : texts.newSet).replace('{n}', stint.age)),
        own?.middle && h('div', null, put(t(texts.stintMiddle), { time: lapTime(own.middle) })),
      ];
    },
  });
  return section('tyres', t(texts.tyresTitle), t(texts.tyresLead),
    h('p', { class: 'keys-line' }, used.map((compound) => h('span', null, tyreMark(compound), ' ', tyreName(t, compound))), h('span', { class: 'soft' }, t(texts.barNote))),
    plot.root);
}

export function pitsPart(page, race) {
  const all = pitStops(race);
  const field = all.some((one) => one.stop !== null) ? 'stop' : 'lane';
  const timed = all.filter((one) => one[field] !== null).sort((a, b) => a[field] - b[field]);
  if (timed.length < 2) return null;
  const { t } = page;
  const { drivers } = race;

  const teams = [...new Set(drivers.map((driver) => driver.team))].map((team) => {
    const own = timed.filter((one) => drivers[one.i].team === team);
    return { team, i: drivers.findIndex((driver) => driver.team === team), own, middle: median(own.map((one) => one[field])) };
  }).filter((row) => row.own.length).sort((a, b) => a.middle - b.middle);
  const middle = median(timed.map((one) => one[field]));
  const low = Math.floor(timed[0][field] * 2) / 2 - (field === 'stop' ? 0.25 : 0.5);
  const high = Math.max(low + 2, Math.min(timed.at(-1)[field] + 0.3, field === 'stop' ? Math.max(6, middle * 2) : middle * 1.35));
  const dots = teams.map(() => []);
  const plot = page.plot({
    name: t(texts.stopsByTeam), left: 126, right: 26, top: 8, bottom: 26, height: 34 + teams.length * 27, step: 0.01,
    draw(own) {
      own.scales({ x: [low, high], y: [0, teams.length], flip: true });
      own.axisX(ticks(low, high, own.width / 80), (value) => `${value} s`);
      own.back.append(svg('line', { class: 'middle-line', x1: own.x(middle), x2: own.x(middle), y1: own.top, y2: own.height - own.bottom }));
      teams.forEach((row, k) => {
        const y = own.y(k + 0.5);
        const color = lineColor(drivers[row.i].color);
        own.back.append(svg('line', { class: 'plot-grid', x1: own.left, x2: own.width - own.right, y1: y, y2: y }),
          svg('rect', { x: 0, y: y - 7, width: 4, height: 14, fill: color }),
          svg('text', { class: 'row-name', x: 11, y, dy: '0.35em' }, row.team));
        dots[k] = row.own.map((one) => {
          const beyond = one[field] > high;
          const x = own.x(Math.min(one[field], high));
          const on = page.chosen.has(one.i);
          own.front.append(beyond
            ? svg('path', { d: `M${x + 3} ${y - 6}l8 6l-8 6z`, fill: color })
            : svg('circle', { class: `dot${on ? ' is-on' : ''}`, cx: x, cy: y, r: on ? 6.5 : 5, fill: color }));
          return { x: beyond ? x + 6 : x, one };
        });
        if (row.own.length > 1) own.front.append(svg('line', { class: 'middle-tick', x1: own.x(Math.min(high, row.middle)), x2: own.x(Math.min(high, row.middle)), y1: y - 9, y2: y + 9 }));
      });
    },
    hover(value, high_) {
      plot.show(null);
      const near = value === null ? null : nearDot(value, high_);
      return near && stopLabel(near);
    },
    pick(value, high_) { const near = nearDot(value, high_); if (near) page.toggle(near.i); },
  });
  function nearDot(value, high_) {
    const row = dots[Math.floor(plot.y.invert(high_))] || [];
    const px = plot.x(value);
    const best = row.reduce((least, dot) => (!least || Math.abs(dot.x - px) < Math.abs(least.x - px) ? dot : least), null);
    return best && Math.abs(best.x - px) < 24 ? best.one : null;
  }
  page.onChosen(() => plot.redraw());
  const placesText = (one) => (one.before === null || one.after === null ? '–' : `${one.before} → ${one.after}`);
  const stopLabel = (one) => [
    h('div', { class: 'label-title' }, `${drivers[one.i].name}, ${put(t(texts.lapN), { n: one.lap }).toLowerCase()}`),
    one.stop !== null && h('div', null, h('b', null, `${fixed(one.stop, 1)} s`), ` ${t(texts.standing)}`),
    one.lane !== null && h('div', null, h('b', null, `${fixed(one.lane, 1)} s`), ` ${t(texts.inPitLane)}`),
    h('div', null, tyreMark(one.from?.compound), ' → ', tyreMark(one.to?.compound)),
    one.before !== null && one.after !== null && h('div', null, put(t(texts.placeFromTo), { from: one.before, to: one.after })),
    one.flag && h('div', { class: 'soft' }, put(t(texts.under), { flag: t(FLAGS[one.flag]) })),
  ];

  // Without flags, tyres and passes nobody can tell what turned an order around.
  const honest = ['flags', 'stints', 'overtakes'].every((one) => race.has.has(one));
  const under = honest ? undercuts(race) : [];
  const story = (one) => h('li', null, page.who(one.by), ' ',
    put(t(one.kind === 'undercut' ? texts.undercutLine : texts.overcutLine), { n: one.second - one.first, laps: one.second - one.first === 1 ? t(texts.oneLap) : put(t(texts.someLaps), { n: one.second - one.first }) }),
    ' ', page.who(one.on),
    h('small', null, put(t(texts.cutLaps), { a: one.first, b: one.second, gap: Number.isFinite(one.gap) ? fixed(one.gap, 1) : '–' }), one.slow ? put(t(texts.slowStop), { who: page.code(one.on), n: fixed(one.slow, 1) }) : ''));
  const best = timed.slice(0, 5);
  const hasNeutral = all.some((one) => one.flag);
  return section('pits', t(texts.pitsTitle), put(t(field === 'stop' ? texts.pitsLead : texts.pitsLeadLane), { n: all.length, best: fixed(best[0][field], 1), who: drivers[best[0].i].name, middle: fixed(middle, 1) }),
    h('div', { class: 'two' },
      h('div', null, h('h3', null, t(field === 'stop' ? texts.stopsByTeam : texts.laneByTeam)), plot.root, h('p', { class: 'note' }, t(texts.dotNote))),
      h('div', null,
        h('h3', null, t(texts.quickest)),
        h('ol', { class: 'ranked' }, best.map((one) => h('li', null, h('b', { class: 'figures' }, `${fixed(one[field], 1)} s`), page.who(one.i), h('small', null, put(t(texts.lapN), { n: one.lap }).toLowerCase())))),
        honest && [h('h3', null, t(texts.cutsTitle)),
          under.length ? h('ul', { class: 'cuts' }, under.map(story)) : h('p', { class: 'soft' }, t(texts.noCuts)),
          h('p', { class: 'note' }, t(texts.cutsNote))])),
    folded(put(t(texts.allStops), { n: all.length }), [t(texts.driver), t(texts.lap), ...(field === 'stop' ? [t(texts.standingHead)] : []), t(texts.laneHead), t(texts.tyresShort), t(texts.placeChange), hasNeutral ? '' : null].filter((one) => one !== null),
      [...all].sort((a, b) => a.lap - b.lap).map((one) => [page.who(one.i), one.lap, ...(field === 'stop' ? [one.stop === null ? '–' : fixed(one.stop, 1)] : []), fixed(one.lane, 1), [one.from?.compound && tyreMark(one.from.compound), ' → ', one.to?.compound && tyreMark(one.to.compound)], placesText(one), ...(hasNeutral ? [one.flag ? put(t(texts.under), { flag: t(FLAGS[one.flag]) }) : ''] : [])]), t(texts.placeNote)));
}

export function pacePart(page, race) {
  if (!race.has.has('laps')) return null;
  const { t } = page;
  const { drivers } = race;
  let compound = null;
  let rows = racePace(race);
  if (rows.length < 3) return null;
  const compounds = [...new Set(drivers.flatMap((driver) => driver.stints.map((stint) => stint.compound)))].filter((one) => one && racePace(race, one).length > 2);
  const range = () => {
    const low = Math.min(...rows.map((row) => row.from));
    const high = quantileOf(rows.map((row) => row.to));
    return [low - 0.15, high + 0.15];
  };
  const quantileOf = (list) => { const sorted = [...list].sort((a, b) => a - b); return sorted[Math.floor((sorted.length - 1) * 0.85)]; };
  let limits = range();
  const plot = page.rowPlot({
    rows: () => rows, name: t(texts.paceTitle), right: 70, room: 24,
    x: () => limits,
    axis(own) {
      const marks = ticks(limits[0], limits[1], own.width / 90);
      own.back.append(...marks.map((value) => svg('line', { class: 'plot-grid', x1: own.x(value), x2: own.x(value), y1: own.top, y2: own.height - own.bottom })));
      own.axisX(marks, shortTime);
    },
    draw(row, y, own) {
      const { color } = page.style(row.i);
      const dim = page.chosen.size > 0 && !page.chosen.has(row.i);
      const x = (value) => own.x(value);
      return svg('g', { class: dim ? 'is-dim' : null },
        svg('line', { x1: x(row.from), x2: x(row.to), y1: y, y2: y, stroke: color, 'stroke-width': 1.5 }),
        svg('rect', { x: x(row.low), y: y - 6, width: Math.max(2, x(row.high) - x(row.low)), height: 12, rx: 2, fill: color, 'fill-opacity': 0.55 }),
        svg('line', { class: 'middle-tick', x1: x(row.middle), x2: x(row.middle), y1: y - 8, y2: y + 8 }));
    },
    after(own, shown) {
      shown.forEach((row, k) => own.front.append(svg('text', { class: 'plot-tick', x: own.width - own.right + 10, y: own.y(k + 0.5), dy: '0.35em' }, k ? `+${fixed(row.middle - shown[0].middle, 2)}` : lapTime(row.middle))));
    },
    label: (row) => [
      h('div', { class: 'label-title' }, drivers[row.i].name),
      h('div', null, h('b', null, lapTime(row.middle)), ` ${t(texts.middleLap)}`),
      h('div', null, put(t(texts.halfLaps), { a: shortTime(row.low), b: shortTime(row.high) })),
      h('div', { class: 'soft' }, put(t(texts.cleanCount), { n: row.count })),
    ],
  });
  const filter = compounds.length > 1 && choice(t(texts.onTyres), [[null, t(texts.allTyres)], ...compounds.map((one) => [one, tyreName(t, one)])], null, (value) => {
    compound = value;
    rows = racePace(race, compound);
    limits = range();
    plot.redraw();
  });

  const loss = tyreLoss(race);
  const most = loss && Math.max(...loss.map((one) => one.loss), 0.05);
  const wear = race.has.has('stints') && h('div', { class: 'wear' }, h('h3', null, t(texts.lossTitle)),
    loss ? [
      h('ul', { class: 'loss' }, loss.map((one) => {
        const sure = one.loss > 2 * one.error;
        return h('li', null, h('span', null, tyreMark(one.compound), ' ', tyreName(t, one.compound)),
          h('span', { class: 'meter' }, sure && h('i', { style: { width: `${one.loss / most * 100}%`, background: tyre(one.compound).color } })),
          h('b', { class: 'figures' }, sure ? put(t(texts.lossLap), { n: fixed(one.loss, 2) }) : t(texts.lossNone)),
          h('small', null, sure ? put(t(texts.lossTen), { n: fixed(one.loss * 10, 1) }) : ''));
      })),
      h('p', { class: 'note' }, t(texts.lossNote)),
    ] : h('p', { class: 'soft' }, t(race.wet ? texts.lossWet : texts.lossFew)));

  const stints = h('div', { class: 'stints' });
  function drawStints() {
    const list = [...page.chosen].filter((i) => race.started(i)).flatMap((i) => stintPace(race, i).filter((one) => one.middle !== null).map((one) => ({ i, ...one })));
    stints.replaceChildren(h('h3', null, t(texts.stintsTitle)), list.length ? h('div', { class: 'table-box' }, h('table', { class: 'figures-table' },
      h('thead', null, h('tr', null, [t(texts.driver), t(texts.tyresShort), t(texts.laps), t(texts.middleHead), t(texts.trendHead)].map((one) => h('th', { scope: 'col' }, one)))),
      h('tbody', null, list.map((one) => h('tr', null, h('td', null, page.who(one.i)), h('td', null, one.compound && tyreMark(one.compound)), h('td', null, `${one.from}–${one.to}`), h('td', null, lapTime(one.middle)), h('td', null, one.trend === null ? '–' : `${signed(one.trend, 2)} s`)))))) : h('p', { class: 'soft' }, t(texts.chooseForStints)),
    list.length ? h('p', { class: 'note' }, t(texts.trendNote)) : '');
  }
  const hasStints = race.has.has('stints');
  if (hasStints) { page.onChosen(drawStints); drawStints(); }
  const [first, second] = rows;
  // Somebody who stopped early never drove the light car of the last laps.
  const short = rows.some((row) => drivers[row.i].status === 'dnf');
  return section('pace', t(texts.paceTitle), put(t(texts.paceLead), { a: drivers[first.i].name, b: drivers[second.i].name, n: fixed(second.middle - first.middle, 2) }),
    h('div', { class: hasStints ? 'two is-wide' : 'two is-one' },
      h('div', null, filter && h('div', { class: 'line-head' }, filter), plot.root,
        h('p', { class: 'note' }, t(race.has.has('flags') ? texts.cleanNote : texts.cleanNoteOld), short ? ` ${t(texts.shortNote)}` : '')),
      hasStints && h('div', null, wear, stints)));
}

export function battlesPart(page, race) {
  const { t } = page;
  const { drivers, laps } = race;
  const table = gridToFinish(race);
  const road = race.has.has('overtakes') ? passes(race) : null;
  if (!table.length && !road) return null;

  const most = Math.max(...table.map((row) => Math.max(row.grid, row.finish)), 1);
  const slope = table.length > 1 && page.rowPlot({
    rows: () => table, name: t(texts.gridTitle), right: 44, room: 24, x: () => [0.5, most + 0.5],
    axis(own) {
      const marks = [1, 5, 10, 15, 20].filter((value) => value <= most);
      own.back.append(...marks.map((value) => svg('line', { class: 'plot-grid', x1: own.x(value), x2: own.x(value), y1: own.top, y2: own.height - own.bottom })));
      own.axisX(marks);
    },
    draw(row, y, own) {
      const { color } = page.style(row.i);
      const [from, to] = [own.x(row.grid), own.x(row.finish)];
      const dim = page.chosen.size > 0 && !page.chosen.has(row.i);
      return svg('g', { class: dim ? 'is-dim' : null },
        svg('line', { x1: from, x2: to, y1: y, y2: y, stroke: color, 'stroke-width': 2.5 }),
        svg('circle', { class: 'grid-dot', cx: from, cy: y, r: 4, stroke: color }),
        svg('circle', { class: 'dot', cx: to, cy: y, r: 5.5, fill: color }));
    },
    after(own) {
      table.forEach((row, k) => own.front.append(svg('text', { class: 'row-name', x: own.width - own.right + 12, y: own.y(k + 0.5), dy: '0.35em' }, row.won ? `${row.won > 0 ? '▲' : '▼'}${Math.abs(row.won)}` : '=')));
    },
    label: (row) => [h('div', { class: 'label-title' }, drivers[row.i].name), drivers[row.i].grid === 0 ? put(t(texts.fromPits), { to: row.finish }) : put(t(texts.placeFromTo), { from: row.grid, to: row.finish })],
  });

  const parts = [slope && h('div', null, road && road.list.length > 0 && h('h3', null, t(texts.gridTitle)), slope.root, h('p', { class: 'note' }, t(texts.gridNote)))];
  if (road && road.list.length) {
    const rows = drivers.map((driver, i) => ({ i, made: road.made[i], lost: road.lost[i] })).filter((row) => row.made + row.lost > 0).sort((a, b) => b.made - a.made || a.lost - b.lost);
    const side = Math.max(...rows.map((row) => Math.max(row.made, row.lost)), 3);
    const bars = page.rowPlot({
      rows: () => rows, name: t(texts.passesTitle), right: 20, room: 24, x: () => [-side - 0.8, side + 0.8],
      axis(own) {
        own.back.append(svg('line', { class: 'zero-line', x1: own.x(0), x2: own.x(0), y1: own.top, y2: own.height - own.bottom }),
          svg('text', { class: 'plot-tick', x: own.x(0) - 10, y: own.height - own.bottom + 17, 'text-anchor': 'end' }, t(texts.wasPassed)),
          svg('text', { class: 'plot-tick', x: own.x(0) + 10, y: own.height - own.bottom + 17 }, t(texts.hasPassed)));
      },
      draw(row, y, own) {
        const { color } = page.style(row.i);
        const dim = page.chosen.size > 0 && !page.chosen.has(row.i);
        const zero = own.x(0);
        return svg('g', { class: dim ? 'is-dim' : null },
          row.made > 0 && svg('rect', { x: zero + 1, y: y - 6, width: own.x(row.made) - zero, height: 12, rx: 2, fill: color }),
          row.lost > 0 && svg('rect', { x: own.x(-row.lost), y: y - 6, width: zero - own.x(-row.lost) - 1, height: 12, rx: 2, fill: color, 'fill-opacity': 0.4 }),
          row.made > 0 && svg('text', { class: 'plot-tick', x: own.x(row.made) + 6, y, dy: '0.35em' }, row.made),
          row.lost > 0 && svg('text', { class: 'plot-tick', x: own.x(-row.lost) - 5, y, dy: '0.35em', 'text-anchor': 'end' }, row.lost));
      },
      label: (row) => [h('div', { class: 'label-title' }, drivers[row.i].name), h('div', null, put(t(texts.madeN), { n: row.made })), h('div', null, put(t(texts.lostN), { n: row.lost }))],
    });
    parts.push(h('div', null, h('h3', null, t(texts.passesTitle)), bars.root, h('p', { class: 'note' }, t(texts.passesNote))));

    const top = Math.max(...road.laps);
    const byLap = page.plot({
      name: t(texts.passesByLap), height: 130, left: 62, right: 16, top: 12,
      draw(own) {
        own.scales({ x: [0.5, laps + 0.5], y: [0, top] });
        own.axisY(ticks(0, top, 3).filter(Number.isInteger));
        own.axisX(lapTicks(1, laps, own.width / 70));
        own.back.prepend(...flagBands(own, race.timing.flags));
        const width = Math.max(2, own.x(2) - own.x(1) - 2);
        road.laps.forEach((count, n) => {
          if (!count) return;
          const on = road.list.some((pass) => pass.lap === n && (page.chosen.has(pass.by) || page.chosen.has(pass.on)));
          own.inside.append(svg('rect', { class: `pass-bar${on ? ' is-on' : ''}`, x: own.x(n) - width / 2, width, y: own.y(count), height: own.y(0) - own.y(count) }));
        });
      },
      hover(value) {
        if (value === null) { byLap.show(page.cursor); return null; }
        if (!page.playing) page.setCursor(value);
        const own = road.list.filter((pass) => pass.lap === value);
        return own.length ? [h('div', { class: 'label-title' }, put(t(texts.lapN), { n: value })), ...own.slice(0, 10).map((pass) => h('div', null, `${page.code(pass.by)} › ${page.code(pass.on)}`, pass.pos ? h('span', { class: 'soft' }, ` ${put(t(texts.placeN), { n: pass.pos })}`) : ''))] : null;
      },
      pick(value) { page.setCursor(value); },
    });
    page.onCursor((n) => byLap.show(n));
    page.onChosen(() => byLap.redraw());
    const who = h('div', { class: 'who-passed' });
    const drawWho = () => {
      const chosen = [...page.chosen].filter((i) => road.made[i] + road.lost[i] > 0);
      const list = (own, other) => own.map((pass, k) => [k ? ', ' : '', page.code(pass[other]), h('button', { type: 'button', class: 'lap-link', onclick: () => page.setCursor(pass.lap) }, `${t(texts.lapLetter)}${pass.lap}`)]);
      who.replaceChildren(...(chosen.length ? chosen.map((i) => {
        const [made, lost] = [road.list.filter((pass) => pass.by === i), road.list.filter((pass) => pass.on === i)];
        return h('p', null, page.who(i), made.length > 0 && [' ', t(texts.passed), ' ', list(made, 'on'), '. '], lost.length > 0 && [' ', t(texts.passedBy), ' ', list(lost, 'by'), '.']);
      }) : [h('p', { class: 'soft' }, t(texts.chooseForPasses))]));
    };
    page.onChosen(drawWho);
    drawWho();
    return section('battles', t(texts.battlesTitle), battleLead(page, table, road), h('div', { class: 'two' }, parts),
      h('h3', null, t(texts.passesByLap)), byLap.root, who);
  }
  return section('battles', t(texts.gridTitle), battleLead(page, table, null), h('div', { class: 'two' }, parts));
}

function battleLead(page, table, road) {
  const { t, drivers } = page;
  const best = [...table].sort((a, b) => b.won - a.won)[0];
  const says = [];
  if (best?.won > 0) says.push(put(t(texts.mostWon), { name: drivers[best.i].name, n: best.won, from: best.grid, to: best.finish }));
  if (road?.list.length) {
    const top = Math.max(...road.made);
    const names = drivers.filter((driver, i) => road.made[i] === top).map((driver) => driver.name);
    says.push(put(t(texts.mostPasses), { all: road.list.length, name: names.slice(0, 2).join(', '), n: top }));
  }
  return says.join(' ');
}

export function champPart(page, race) {
  if (!race.has.has('champ')) return null;
  const { t, drivers } = page;
  const people = standings(drivers);
  const teams = standings(race.timing.teams);
  if (!people.length) return null;
  const table = (rows, name, limit) => {
    const lead = rows[0]?.points ?? 0;
    const most = lead || 1;
    const line = (row) => h('tr', null,
      h('td', null, row.after), h('td', null, row.moved ? h('span', { class: row.moved > 0 ? 'up' : 'down' }, `${row.moved > 0 ? '▲' : '▼'}${Math.abs(row.moved)}`) : ''),
      h('td', { class: 'champ-name' }, name(row)),
      h('td', { class: 'champ-bar' }, h('span', { style: { width: `${row.pointsBefore / most * 100}%` } }), h('span', { class: 'is-new', style: { width: `${Math.max(0, row.won) / most * 100}%` } })),
      h('td', null, row.won ? `+${row.won}` : ''), h('td', null, h('b', null, row.points)), h('td', { class: 'soft' }, row.points === lead ? '' : signed(row.points - lead)));
    const head = h('thead', null, h('tr', null, ['', '', '', h('span', { class: 'hidden' }, t(texts.points)), t(texts.wonHere), t(texts.points), t(texts.toFirst)].map((one) => h('th', { scope: 'col' }, one))));
    return [h('table', { class: 'champ-table figures-table' }, head, h('tbody', null, rows.slice(0, limit).map(line))),
      rows.length > limit && h('details', { class: 'folded' }, h('summary', null, put(t(texts.theOthers), { n: rows.length - limit })), h('table', { class: 'champ-table figures-table' }, h('tbody', null, rows.slice(limit).map(line))))];
  };
  const [a, b] = people;
  const [oldA, oldB] = [...people].sort((p, q) => p.before - q.before);
  const lead = b ? put(t(a.i === oldA.i ? texts.champSame : texts.champNew), {
    a: drivers[a.i].name, b: drivers[b.i].name, n: a.points - b.points, was: oldA.pointsBefore - (oldB?.pointsBefore ?? 0), old: drivers[oldA.i].name,
  }) : null;
  return section('champ', t(texts.champTitle), race.timing.round === 1 && race.timing.type === 'R' ? t(texts.champFirst) : lead, h('div', { class: 'two' },
    h('div', null, h('h3', null, t(texts.driversTitle)), table(people, (row) => page.who(row.i, true), 8)),
    teams.length > 0 && h('div', null, h('h3', null, t(texts.teamsTitle)), table(teams, (row) => h('span', { class: 'who', style: { '--team': lineColor(race.timing.teams[row.i].color) } }, h('span', { class: 'chip', 'aria-hidden': 'true' }), race.timing.teams[row.i].name), 11))));
}
