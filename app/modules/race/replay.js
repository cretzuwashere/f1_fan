// The heart of the page: the bar with the cursor, the order at that lap, the lines and what happened.
import { h, reducedMotion, setText, svg } from '../../core/dom.js';
import { fixed, lapTime, median, put, signed, ticks } from '../../core/format.js';
import { FLAGS, flagBands, lineColor, tyre, tyreMark } from '../../core/marks.js';
import { lapTicks, linePath } from '../../core/plot.js';
import { cleanLaps, eventsOn, flagsOn, gapLine, gridPlace, leaderEnd, leaders, placeLine, quantile, stateAt, weatherAt } from './model.js';
import { sayCause, sayMessage } from './messages.js';
import { choice, endNames, labelRow, nearest } from './page.js';
import texts from './texts.js';

const SPEEDS = [1, 2, 4];
const THUMB = 8; // half the width of the slider's handle
const ROW = 26;

/**
 * The bar that stays at the top of the window: play, the cursor over a strip with flags and
 * leaders, and what is known of that moment. `strip(x)` draws behind the slider, `say(cursor)`
 * gives { main, more }, `beat` is the time in ms for one step at the slowest speed.
 */
export function makeTransport(page, { strip, say, beat, by, label, tail }) {
  const { t } = page;
  let speed = 1;
  let timer = 0;
  const icon = svg('path');
  const button = h('button', { type: 'button', class: 'play-button', onclick: () => (page.playing ? stop() : play()) }, svg('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' }, icon));
  const slider = h('input', {
    type: 'range', min: page.from, max: page.to, step: page.step, value: page.cursor, 'aria-label': label,
    oninput: () => { stop(); page.setCursor(Number(slider.value)); },
  });
  const back = svg('svg', { class: 'strip', height: 30, 'aria-hidden': 'true' });
  const main = h('strong', { class: 'figures' });
  const more = h('span', { class: 'moment' });
  const chosen = h('span', { class: 'chosen' });
  const ending = h('span', { class: 'chosen-links' });
  const root = h('div', { class: 'transport-bar' },
    h('div', { class: 'transport-row' }, button, h('div', { class: 'slider' }, back, slider),
      choice(t(texts.speed), SPEEDS.map((value) => [value, `${value}×`]), speed, (value) => { speed = value; if (page.playing) play(true); })),
    h('div', { class: 'transport-row is-words' }, h('p', null, main, more), chosen, ending));

  function face() {
    icon.setAttribute('d', page.playing ? 'M5 3h4v14H5zM11 3h4v14h-4z' : 'M5 3l12 7-12 7z');
    button.setAttribute('aria-label', t(page.playing ? texts.pause : texts.play));
  }
  function stop() {
    clearInterval(timer);
    if (!page.playing) return;
    page.playing = false;
    page.root.classList.remove('is-playing');
    face();
  }
  function play(again = false) {
    clearInterval(timer);
    if (!again && page.cursor >= page.to) page.setCursor(page.from);
    page.playing = true;
    page.root.classList.add('is-playing');
    page.root.style.setProperty('--beat', `${reducedMotion() ? 0 : Math.min(400, beat / speed * 0.8)}ms`);
    face();
    timer = setInterval(() => {
      if (page.cursor >= page.to) { stop(); return; }
      page.setCursor(page.cursor + by);
    }, beat / speed);
  }

  function drawStrip() {
    const width = back.clientWidth;
    if (!width) return;
    const x = (value) => THUMB + ((value - page.from) / (page.to - page.from || 1)) * (width - 2 * THUMB);
    back.replaceChildren(...strip(x));
  }
  const watch = new ResizeObserver(drawStrip);
  watch.observe(back);

  function drawCursor() {
    slider.value = page.cursor;
    const words = say(page.cursor);
    slider.setAttribute('aria-valuetext', words.main);
    setText(main, words.main);
    more.replaceChildren(...words.more.filter(Boolean));
    if (tail) ending.replaceChildren(...[tail(page.cursor)].flat().filter(Boolean));
  }
  function drawChosen() {
    chosen.replaceChildren(...[...page.chosen].map((i) => h('button', { type: 'button', class: 'chosen-one', 'aria-label': put(t(texts.unchoose), { name: page.drivers[i].name }), onclick: () => page.toggle(i) },
      keyLine(page, i), page.code(i), h('span', { 'aria-hidden': 'true' }, '×'))),
    page.chosen.size ? h('button', { type: 'button', class: 'plain', onclick: () => page.choose([]) }, t(texts.chooseNone)) : h('span', { class: 'soft' }, t(texts.chooseHint)));
    if (tail) ending.replaceChildren(...[tail(page.cursor)].flat().filter(Boolean));
  }
  page.onCursor(drawCursor);
  page.onChosen(drawChosen);
  face();
  drawCursor();
  drawChosen();
  return { root, stop, play, destroy() { stop(); watch.disconnect(); } };
}

const keyLine = (page, i) => {
  const { color, dash } = page.style(i);
  return svg('svg', { viewBox: '0 0 18 6', width: 18, height: 6, 'aria-hidden': 'true' }, svg('line', { x1: 0, x2: 18, y1: 3, y2: 3, stroke: color, 'stroke-width': 3, 'stroke-dasharray': dash ? '5 3' : null }));
};

/** The strip behind the slider of a race: who led, and the flags. */
export function raceStrip(page, race) {
  const lead = leaders(race);
  return (x) => {
    const half = (x(1) - x(0)) / 2;
    const bands = race.timing.flags.filter((flag) => flag.lap0 !== null && flag.kind !== 'YELLOW').map((flag) => {
      const big = flag.kind !== 'DOUBLE';
      return svg('rect', { class: `strip-flag flag-${flag.kind}`, x: x(flag.lap0) - half, width: Math.max(2, x(flag.lap1 ?? flag.lap0) - x(flag.lap0) + 2 * half), y: big ? 0 : 22, height: big ? 30 : 8, fill: FLAGS[flag.kind].color });
    });
    const led = lead.map(({ i, from, to }) => {
      const [left, right] = [x(from) - half, x(to) + half];
      return [
        svg('rect', { x: left, width: Math.max(1, right - left - 1.5), y: 12, height: 5, fill: lineColor(page.drivers[i].color) }),
        right - left > 34 && svg('text', { class: 'strip-name', x: left + 2, y: 9 }, page.code(i)),
      ];
    });
    return [...bands, ...led.flat()].filter(Boolean);
  };
}

/** "Lap 33 of 69", the flag, the weather. */
export function raceMoment(page, race) {
  const { t } = page;
  return (n) => {
    const { timing } = race;
    const main = n === 0 ? t(texts.onGrid) : put(t(texts.lapOf), { n, all: race.laps });
    const flags = [...new Map(flagsOn(timing, n).map((flag) => [flag.kind, flag])).values()].slice(0, 2);
    const weather = weatherAt(timing, n === 0 ? 0 : leaderEnd(race, n));
    return {
      main,
      more: [
        ...flags.map((flag) => flagTag(t, flag.kind, flag.start)),
        weather && h('span', { class: 'soft' }, weatherText(t, weather)),
      ],
    };
  };
}

export const flagTag = (t, kind, start = false) => h('span', { class: 'flag-tag', style: { '--flag': FLAGS[kind].color } }, t(start ? texts.behindCar : FLAGS[kind]));

export function weatherText(t, { air, track, rain, wind }) {
  return [
    rain > 0 ? t(texts.rains) : null,
    air !== null && put(t(texts.airNow), { n: fixed(air) }), track !== null && put(t(texts.trackNow), { n: fixed(track) }),
    wind >= 4 && put(t(texts.windNow), { n: fixed(wind * 3.6) }),
  ].filter(Boolean).join(', ');
}

/**
 * A list of drivers in which rows glide to their new place. `cells(row)` returns the content of a
 * row, `head` the names of the columns.
 */
export function makeTower(page, { head, kind, cells }) {
  const rows = new Map();
  const list = h('div', { class: 'tower-rows', role: 'rowgroup', style: { height: `${page.drivers.length * ROW}px` } });
  const root = h('div', { class: `tower tower-${kind}`, role: 'table', 'aria-label': page.t(texts.order) },
    h('div', { class: 'tower-row tower-head', role: 'row' }, head.map((one) => h('span', { role: 'columnheader', title: one[1] ?? null }, one[0]))), list);
  page.drivers.forEach((driver, i) => {
    const row = h('div', {
      class: 'tower-row', role: 'row', style: { '--team': lineColor(driver.color) },
      // The whole row chooses; the button inside is for the keyboard.
      onclick: (event) => { if (!event.target.closest('button')) page.toggle(i); },
    });
    const who = h('span', { role: 'cell' }, page.who(i));
    rows.set(i, { row, who, text: '' });
    list.append(row);
  });
  function draw(state) {
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    state.forEach((one, k) => {
      const entry = rows.get(one.i);
      entry.row.style.transform = `translateY(${k * ROW}px)`;
      entry.row.className = `tower-row is-${one.state}${page.chosen.has(one.i) ? ' is-on' : ''}`;
      const { before, after, key } = cells(one, k);
      if (key === entry.text) return;
      entry.text = key;
      const cell = (content) => h('span', { role: 'cell' }, content);
      entry.row.replaceChildren(...before.map(cell), entry.who, ...after.map(cell));
    });
    focused?.focus({ preventScroll: true });
  }
  page.onChosen((chosen) => { for (const [i, { row }] of rows) row.classList.toggle('is-on', chosen.has(i)); });
  return { root, draw };
}

/** The order of a race on the lap of the cursor. */
export function raceTower(page, race) {
  const { t } = page;
  const tyres = race.has.has('stints');
  const grid = race.has.has('grid');
  const stops = race.has.has('pits') || tyres;
  const plus = (value) => (typeof value === 'number' ? `+${fixed(value, value < 100 ? 1 : 0)}` : String(value ?? '–').replace(/ LAPS?/, t(texts.lapsShort)));
  const note = h('p', { class: 'notice', hidden: true }, t(texts.placesUnknown));
  const tower = makeTower(page, {
    kind: `race${tyres ? '' : ' no-tyres'}`,
    head: [['', t(texts.place)], grid ? ['±', t(texts.sinceGrid)] : [''], [t(texts.driver)], [t(texts.gapShort), t(texts.toLeader)], [t(texts.aheadShort), t(texts.toAhead)], tyres ? [t(texts.tyresShort), t(texts.tyresAge)] : [''], stops ? [t(texts.stopsShort), t(texts.stops)] : [''], [t(texts.lapTimeShort), t(texts.lapTime)]],
    cells(row) {
      const { state, place, gap, ahead, tyre: on, stops: count, inPit, outLap, time } = row;
      const driver = page.drivers[row.i];
      const moved = grid && place && page.cursor > 0 ? gridPlace(race, row.i) - place : null;
      const fast = race.fastest[page.cursor];
      const isFast = fast && fast.i === row.i && fast.n === page.cursor;
      const last = state === 'out' ? put(t(driver.reason && page.cursor === race.laps ? texts.outWhy : texts.outOn), { n: row.since, why: sayCause(driver.reason, page.lang) })
        : state === 'dns' ? t(texts.dns) : state === 'dsq' ? t(texts.dsq) : state === 'lapped' ? '' : inPit ? t(texts.inPits) : outLap ? t(texts.outLap) : lapTime(time);
      const first = place === 1 && page.cursor > 0;
      return {
        key: JSON.stringify([state, place, gap, ahead, on, count, last, moved, isFast]),
        before: [place ?? '', moved ? h('span', { class: moved > 0 ? 'up' : 'down' }, `${moved > 0 ? '▲' : '▼'}${Math.abs(moved)}`) : ''],
        after: [
          state === 'lapped' && page.cursor === race.laps ? plus(driver.gap) : state !== 'running' || page.cursor === 0 ? '' : first ? t(texts.leader) : gap === null ? '–' : plus(gap),
          state === 'running' && ahead !== null && !first ? fixed(ahead, 1) : '',
          tyres && on && state !== 'dns' ? [tyreMark(on.compound), h('span', { class: 'tyre-age' }, on.age ?? '')] : '',
          stops && state !== 'dns' && page.cursor > 0 ? String(count) : '',
          h('span', { class: `last${inPit && state === 'running' ? ' is-pit' : ''}${isFast ? ' is-fast' : ''}`, title: isFast ? t(texts.fastestNow) : null }, isFast ? '★ ' : '', last),
        ],
      };
    },
  });
  const draw = (n) => {
    const { rows, known } = stateAt(race, n);
    note.hidden = known;
    tower.draw(rows);
  };
  page.onCursor(draw);
  draw(page.cursor);
  return h('div', { class: 'tower-box' }, tower.root, note);
}

/** Places, gaps and lap times of all laps, one at a time. */
export function raceLines(page, race) {
  const { t } = page;
  const { laps, drivers } = race;
  const places = drivers.map((driver, i) => (race.started(i) ? placeLine(race, i) : null));
  const xs = Array.from({ length: laps + 1 }, (_, n) => n);
  const times = drivers.map((driver, i) => (race.started(i) ? xs.map((n) => race.value('t', i, n)) : null));
  const field = xs.map((n) => {
    const own = drivers.map((driver, i) => race.value('t', i, n)).filter((value) => value !== null).sort((a, b) => a - b);
    return own.length > 3 ? [quantile(own, 0.25), quantile(own, 0.75)] : null;
  });
  let view = race.has.has('positions') ? 'places' : 'times';
  let base = null;
  let lines = places;
  const hasGaps = drivers.some((driver) => driver.lap.gap.some((value) => value > 0));

  const caption = h('p', { class: 'caption' });
  const baseSelect = h('select', { 'aria-label': t(texts.gapTo), onchange: () => { base = baseSelect.value === '' ? null : Number(baseSelect.value); plot.redraw(); } },
    h('option', { value: '' }, t(texts.theLeader)), drivers.map((driver, i) => race.started(i) && h('option', { value: i }, driver.name)));
  const baseBox = h('label', { class: 'base-box' }, t(texts.gapTo), baseSelect);

  const isBack = (i) => !page.chosen.has(i);
  function drawLines(plot, wanted) {
    const order = drivers.map((driver, i) => i).filter((i) => wanted[i]).sort((a, b) => Number(!isBack(a)) - Number(!isBack(b)));
    for (const i of order) {
      const { color, dash } = page.style(i);
      const path = linePath(xs, wanted[i], plot.x, plot.y);
      plot.inside.append(svg('path', isBack(i) ? { class: 'plot-line is-back', d: path } : { class: 'plot-line', d: path, stroke: color, 'stroke-dasharray': dash }));
    }
  }
  function stopsOn(plot, wanted) {
    for (const i of page.chosen) {
      if (!wanted[i]) continue;
      for (const pit of drivers[i].pits) {
        const value = wanted[i][pit.lap];
        if (pit.kind !== 'tyres' || value === null || value === undefined) continue;
        const next = drivers[i].stints.find((stint) => stint.from === pit.lap + 1);
        plot.inside.append(svg('circle', { class: 'stop-dot', cx: plot.x(pit.lap), cy: plot.y(value), r: 5, fill: next ? tyre(next.compound).color : page.style(i).color }));
      }
    }
  }
  const lastKnown = (line) => { for (let n = laps; n >= 0; n -= 1) if (line[n] !== null && line[n] !== undefined) return n; return -1; };

  const plot = page.plot({
    height: 440, left: 48, right: 56, top: 14, bottom: 26, tight: true, name: t(texts.linesName),
    draw(own) {
      const lapAxis = () => { own.axisX(lapTicks(1, laps, own.width / 70)); own.back.prepend(...flagBands(own, race.timing.flags)); };
      baseBox.hidden = view !== 'gaps';
      if (view === 'places') {
        lines = places;
        const most = Math.max(...drivers.map((driver, i) => (race.started(i) ? i + 1 : 0)), ...places.flat().filter((value) => value !== null && value !== undefined));
        own.scales({ x: [race.grid.length ? 0 : 1, laps], y: [race.has.has('flags') ? -0.4 : 0.4, most + 0.6], flip: true });
        own.axisY([1, 5, 10, 15, 20].filter((value) => value <= most));
        lapAxis();
        drawLines(own, places);
        stopsOn(own, places);
        const names = [];
        places.forEach((line, i) => {
          if (!line) return;
          const n = lastKnown(line);
          if (n < 0) return;
          if (n >= laps - 3 && drivers[i].status !== 'dnf') names.push({ text: page.code(i), y: own.y(line[n]), on: page.chosen.has(i) });
          else if (drivers[i].status === 'dnf') {
            own.front.append(svg('path', { class: 'out-mark', d: `M${own.x(n) - 4} ${own.y(line[n]) - 4}l8 8m0 -8l-8 8` }));
            if (page.chosen.has(i)) own.front.append(svg('text', { class: 'line-name is-on', x: own.x(n) + 8, y: own.y(line[n]), dy: '0.35em' }, page.code(i)));
          }
        });
        own.front.append(...endNames(own, names));
      } else if (view === 'gaps') {
        lines = drivers.map((driver, i) => (race.started(i) ? gapLine(race, i, base) : null));
        const wanted = page.chosen.size ? [...page.chosen] : drivers.map((driver, i) => i);
        const values = wanted.flatMap((i) => lines[i] || []).filter((value) => value !== null).sort((a, b) => a - b);
        const low = Math.min(0, quantile(values, base === null ? 0 : 0.03) ?? 0);
        const high = Math.max(5, quantile(values, 0.97) ?? 30);
        own.scales({ x: [1, laps], y: [low - (high - low) * 0.06, high + (high - low) * 0.06], flip: true });
        own.axisY(ticks(low, high, 7), (value) => signed(value));
        lapAxis();
        own.back.append(svg('line', { class: 'zero-line', x1: own.left, x2: own.width - own.right, y1: own.y(0), y2: own.y(0) }));
        drawLines(own, lines);
        stopsOn(own, lines);
        endOfLines(own, lines, low, high);
      } else {
        lines = times;
        const clean = drivers.flatMap((driver, i) => cleanLaps(race, i).map((lap) => lap.t)).sort((a, b) => a - b);
        const middle = median(clean) ?? 90;
        const low = quantile(clean, 0) ?? middle * 0.98;
        const high = Math.min(middle * 1.08, Math.max(middle * 1.02, quantile(clean, 0.98) ?? middle));
        own.scales({ x: [1, laps], y: [low - 0.3, high + 0.3] });
        own.axisY(ticks(low, high, 7), (value) => lapTime(value).replace(/0{1,3}$/, '').replace(/\.$/, '.0'));
        lapAxis();
        let area = '';
        const known = xs.filter((n) => field[n]);
        if (known.length) area = `${known.map((n, k) => `${k ? 'L' : 'M'}${own.x(n)} ${own.y(field[n][0])}`).join('')}${known.reverse().map((n) => `L${own.x(n)} ${own.y(field[n][1])}`).join('')}Z`;
        own.inside.append(svg('path', { class: 'field-band', d: area }));
        for (const i of page.chosen) {
          if (!times[i]) continue;
          const { color, dash } = page.style(i);
          own.inside.append(svg('path', { class: 'plot-line', d: linePath(xs, times[i], own.x, own.y), stroke: color, 'stroke-dasharray': dash }));
        }
        stopsOn(own, times.map((line) => line?.map((value) => (value === null ? null : Math.min(value, high + 0.2)))));
        endOfLines(own, times, low, high);
      }
      setText(caption, t(page.chosen.size || view !== 'times' ? texts.captions[view] : texts.captions.timesNone));
    },
    hover(value) {
      if (value === null) { plot.show(page.cursor); return null; }
      if (!page.playing) page.setCursor(value);
      const list = [...page.chosen].filter((i) => lines[i]?.[value] !== null && lines[i]?.[value] !== undefined).sort((a, b) => (lines[a][value] - lines[b][value]));
      if (!list.length) return null;
      return [h('div', { class: 'label-title' }, value ? put(t(texts.lapN), { n: value }) : t(texts.onGrid)), ...list.map((i) => labelRow(page, i,
        view === 'places' ? put(t(texts.placeN), { n: lines[i][value] }) : view === 'gaps' ? (lines[i][value] === 0 && base === null ? t(texts.leader) : `${signed(lines[i][value], 1)} s`) : lapTime(lines[i][value])))];
    },
    pick(value, high) {
      const inside = Math.min(laps, Math.max(plot.x.from, value));
      let i = nearest(plot, view === 'times' ? lines.map((line, k) => (page.chosen.has(k) ? line : null)) : lines, inside, high);
      if (i < 0 && view === 'places') i = nearest(plot, lines, inside, high, 40);
      if (i >= 0) page.toggle(i);
    },
  });

  function endOfLines(own, wanted, low, high) {
    const list = view === 'times' ? [...page.chosen] : drivers.map((driver, i) => i);
    own.front.append(...endNames(own, list.filter((i) => wanted[i] && page.chosen.has(i)).map((i) => {
      const n = lastKnown(wanted[i]);
      return n < 0 ? null : { text: page.code(i), y: own.y(Math.max(low, Math.min(high, wanted[i][n]))), on: true };
    }).filter(Boolean)));
  }

  page.onCursor((n) => plot.show(n));
  page.onChosen(() => plot.redraw());
  plot.show(page.cursor);
  const options = [race.has.has('positions') && ['places', t(texts.views.places)], race.has.has('positions') && hasGaps && ['gaps', t(texts.views.gaps)], race.has.has('laps') && ['times', t(texts.views.times)]].filter(Boolean);
  return h('div', { class: 'lines' },
    h('div', { class: 'line-head' }, choice(t(texts.linesName), options, view, (value) => { view = value; plot.redraw(); }), baseBox, caption),
    plot.root);
}

/** What happened on the lap of the cursor, in one line each. */
export function raceEvents(page, race, playRadio) {
  const { t, lang } = page;
  const title = h('h3');
  const list = h('ul', { class: 'events' });
  const none = h('p', { class: 'soft' }, t(texts.quietLap));
  const name = (i) => page.who(i);
  const mark = (compound) => compound && tyreMark(compound);
  const LIMIT = 9;

  const words = {
    flag: (one) => (one.start && one.begins ? [flagTag(t, one.flag), t(texts.startBehind)] : [flagTag(t, one.flag), t(one.begins ? texts.begins : texts.ends)]),
    finish: (one) => [name(one.i), t(texts.finishes)],
    leader: (one) => [name(one.i), t(texts.takesLead), name(one.before)],
    out: (one) => [name(one.i), one.reason ? put(t(texts.givesUpWhy), { why: sayCause(one.reason, lang) }) : t(texts.givesUp)],
    pass: (one) => [name(one.i), t(texts.passesOn), name(one.on), one.pos ? put(t(texts.forPlace), { n: one.pos }) : ''],
    stop: (one) => [name(one.i), t(texts.stopsAt), mark(one.from), one.to && '→', mark(one.to), one.stop ? `${fixed(one.stop, 1)} s` : one.lane ? put(t(texts.inLane), { n: fixed(one.lane, 1) }) : ''],
    through: (one) => [name(one.i), t(texts.driveThrough)],
    fastest: (one) => ['★', name(one.i), t(texts.fastestLap), lapTime(one.time)],
    penalty: (one) => [sayMessage(one.message.text, lang) ?? one.message.text],
  };
  function draw(n) {
    const found = eventsOn(race, n);
    const radio = race.timing.radio.filter((clip) => clip.lap === n && clip.at >= 0);
    setText(title, n === 0 ? t(texts.onGrid) : put(t(texts.onLap), { n }));
    const items = found.slice(0, found.length > LIMIT + 1 ? LIMIT : LIMIT + 1).map((one) => h('li', { class: `event event-${one.kind}` }, words[one.kind](one)));
    if (found.length > items.length) items.push(h('li', { class: 'soft' }, put(t(texts.andMore), { n: found.length - items.length })));
    if (radio.length) items.push(h('li', { class: 'event' }, t(texts.radioShort), radio.slice(0, 6).map((clip) => playRadio(clip))));
    list.replaceChildren(...items);
    setText(none, t(stateAt(race, n).known ? texts.quietLap : texts.lapLost));
    none.hidden = items.length > 0 || n === 0;
  }
  page.onCursor(draw);
  draw(page.cursor);
  return h('div', { class: 'events-box' }, title, list, none);
}
