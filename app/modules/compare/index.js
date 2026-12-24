// Compare: two sessions of any year, or two drivers over a whole race.
import { h, mark, useStyle } from '../../core/dom.js';
import { NONE, lapTime, put } from '../../core/format.js';
import { openSession } from '../../core/gate.js';
import { driverName } from '../../core/marks.js';
import { gapChart, lapsChart, paceChart, stintTables, strategies } from './charts.js';
import {
  catalogue, defaultPair, findSession, gridSession, inWeekend, neighbour, pairOn, moveTo, sameKind, yearsOf,
} from './choices.js';
import {
  compareDrivers, compareSessions, describe, describeDriver, driverRef, findDriver, firstDriver, gapSeries, isRace, mateOf,
  paceSeries, placed, sameSession, sameTrack,
} from './model.js';
import { duration, figureList } from './rows.js';
import { day, driverWords, plural, sideWords } from './words.js';
import texts from './texts.js';

const SIDES = ['a', 'b'];
const other = (side) => (side === 'a' ? 'b' : 'a');

async function mount(root, ctx) {
  const { t, lang, data } = ctx;
  const quiet = (promise) => promise.catch((error) => { console.warn(error); return null; });
  const [index, calendar, history, saved] = await Promise.all([
    quiet(data.index()), quiet(data.calendar()), quiet(data.history()), quiet(data.saved()),
    useStyle(new URL('./compare.css', import.meta.url)),
  ]);
  const years = { ...calendar?.years };
  let tracks = catalogue({ history, years, circuits: index?.circuits });
  let here = new Set((saved || []).map((row) => String(row.id)));
  const onDevice = (session) => session.bundled || here.has(session.key);
  const start = defaultPair(tracks);
  if (!start) throw new Error('no two races to compare');

  // Asked anew each time: the calendar may have grown since.
  const homePair = () => defaultPair(tracks) || start;

  let chosen = start; // { a, b }: sessions of the catalogue
  let mode = 'sessions'; // or 'drivers'
  let want = {}; // the driver of a side: { ref }, { code } or { pos }
  let split = false; // each side has its own circuit
  let shown = null; // what is on screen: { a, b } of describe() or describeDriver()
  let plots = [];
  let turn = 0;
  let control = null;

  // ---- Page ----------------------------------------------------------------------------

  const trackSelect = h('select', { class: 'circuit figures', 'aria-label': t(texts.track), onchange: () => changeTrack(trackSelect.value) });
  const splitButton = h('button', { type: 'button', class: 'button', onclick: toggleSplit }, t(texts.split));
  const modes = h('div', { class: 'group', role: 'group', 'aria-label': t(texts.mode) }, ['sessions', 'drivers'].map((id) => h('button', {
    type: 'button', 'data-mode': id, onclick: () => changeMode(id),
  }, t(texts[id]))));
  const swapButton = h('button', { type: 'button', class: 'button swap', 'aria-label': t(texts.swap), title: t(texts.swap), onclick: swap }, '⇄');
  const picks = h('div', { class: 'picks', role: 'group', 'aria-label': t(texts.picks) });
  const notice = h('p', { class: 'notice', role: 'status' });
  const body = h('div', { class: 'body' });
  const card = Object.fromEntries(SIDES.map((side) => [side, makeCard(side)]));
  const view = h('div', { class: 'compare-page' },
    h('div', { class: 'choices' }, trackSelect, splitButton, modes, picks),
    h('div', { class: 'cards' }, card.a.root, swapButton, card.b.root),
    notice, body);
  root.append(view);

  function makeCard(side) {
    const select = (label, onchange) => h('select', { class: 'figures', 'aria-label': `${t(label)}, ${side.toUpperCase()}`, onchange });
    const own = {
      track: select(texts.track, () => choose({ [side]: moveTo(tracks.get(own.track.value), chosen[side]) })),
      back: h('button', { type: 'button', class: 'button step', onclick: () => step(side, -1) }, '‹'),
      year: select(texts.year, () => changeYear(side, Number(own.year.value))),
      next: h('button', { type: 'button', class: 'button step', onclick: () => step(side, 1) }, '›'),
      session: select(texts.session, () => {
        const track = tracks.get(chosen[side].track);
        choose({ [side]: track.sessions.filter((one) => one.year === chosen[side].year)[Number(own.session.value)] });
      }),
      driver: select(texts.driver, () => { want = { ...want, [side]: { ref: own.driver.value } }; go(); }),
      slot: h('div', { class: 'slot-load' }),
      about: h('div', { class: 'about' }),
    };
    own.root = h('section', { class: `card card-${side}` },
      h('div', { class: 'card-choice' }, mark(side), own.track, h('span', { class: 'years' }, own.back, own.year, own.next), own.session, own.driver),
      own.slot, own.about);
    return own;
  }

  const options = (select, list, value) => {
    select.replaceChildren(...list.map((one) => h('option', { value: one.value, selected: String(one.value) === String(value) }, one.text)));
  };

  function trackOptions(select, value) {
    const sorted = [...tracks.values()].sort((p, q) => p.name.localeCompare(q.name));
    const group = (label, list) => h('optgroup', { label }, list.map((own) => h('option', { value: own.id, selected: own.id === value }, own.country ? `${own.name}, ${own.country}` : own.name)));
    select.replaceChildren(group(t(texts.now), sorted.filter((own) => own.now)), group(t(texts.before), sorted.filter((own) => !own.now)));
  }

  function sessionName(session, all) {
    const type = t(texts.types[session.type] || {}) || session.type;
    const twins = all.filter((one) => one.type === session.type);
    const titled = new Set(twins.map((one) => one.name)).size > 1;
    const full = [type, twins.length > 1 && (titled ? session.name : day(lang, session.date))].filter(Boolean).join(', ');
    return session.key && !onDevice(session) ? put(t(texts.notLoaded), { name: full }) : full;
  }

  function drawChoices() {
    split = split || chosen.a.track !== chosen.b.track;
    trackOptions(trackSelect, chosen.b.track);
    trackSelect.hidden = split;
    splitButton.setAttribute('aria-pressed', String(split));
    for (const button of modes.children) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    for (const side of SIDES) {
      const own = card[side];
      const session = chosen[side];
      const track = tracks.get(session.track);
      const same = track.sessions.filter((one) => one.year === session.year);
      trackOptions(own.track, session.track);
      own.track.hidden = !split;
      options(own.year, yearsOf(track).map((year) => ({ value: year, text: String(year) })), session.year);
      options(own.session, same.map((one, i) => ({ value: i, text: sessionName(one, same) })), same.indexOf(session));
      own.driver.hidden = mode !== 'drivers';
      for (const [button, way] of [[own.back, -1], [own.next, 1]]) {
        const near = neighbour(tracks, session, way);
        button.disabled = !near;
        const label = near ? put(t(texts.goTo), { year: near.year }) : '';
        button.title = label;
        button.setAttribute('aria-label', label || (way < 0 ? '‹' : '›'));
      }
    }
  }

  // ---- Choosing ------------------------------------------------------------------------

  const choose = (change) => { chosen = { ...chosen, ...change }; keepDrivers(); go(); };

  /** In another session the driver is looked for by his letters: numbers change hands. */
  function keepDrivers() {
    if (mode !== 'drivers' || !shown?.a.driver) return;
    want = Object.fromEntries(SIDES.map((side) => [side, chosen[side].key === shown[side].timing.key
      ? { ref: driverRef(shown[side].timing, shown[side].driver) } : { code: shown[side].driver.code, name: shown[side].driver.name }]));
  }

  function changeTrack(id) {
    chosen = pairOn(tracks, tracks.get(id), chosen);
    want = {};
    go();
  }
  function changeYear(side, year) {
    choose({ [side]: sameKind(tracks.get(chosen[side].track), year, chosen[side].type, chosen[side].name) });
  }
  function step(side, way) {
    const near = neighbour(tracks, chosen[side], way);
    if (near) choose({ [side]: near });
  }
  function toggleSplit() {
    split = !split;
    if (!split && chosen.a.track !== chosen.b.track) { changeTrack(chosen.b.track); return; }
    drawChoices();
    (split ? card.b.track : trackSelect).focus();
  }
  function swap() {
    chosen = { a: chosen.b, b: chosen.a };
    want = mode === 'drivers' && shown?.a.driver && shown.a.timing.key === chosen.b.key && shown.b.timing.key === chosen.a.key
      ? { a: { ref: driverRef(shown.b.timing, shown.b.driver) }, b: { ref: driverRef(shown.a.timing, shown.a.driver) } } : {};
    go();
  }
  function changeMode(next) {
    if (next === mode) return;
    mode = next;
    want = {};
    // A session cannot be compared with itself, so the year before steps in.
    if (mode === 'sessions' && chosen.a.key === chosen.b.key) {
      const older = neighbour(tracks, chosen.b, -1);
      const newer = neighbour(tracks, chosen.b, 1);
      chosen = older ? { a: older, b: chosen.b } : newer ? { a: chosen.b, b: newer } : homePair();
    }
    go();
  }

  /** Likely wishes, one click each. */
  function drawPicks() {
    const list = [];
    const add = (text, next, on = false) => list.push({ text, next, on });
    const { a, b } = chosen;
    if (mode === 'sessions') {
      for (const [type, text] of [['R', texts.toRace], ['S', texts.toSprint], ['Q', texts.toQualifying]]) {
        const [x, y] = [inWeekend(tracks, a, type), inWeekend(tracks, b, type)];
        if (x && y && x !== y) add(t(text), { a: x, b: y }, x === a && y === b);
      }
      const [sprint, race] = [inWeekend(tracks, b, 'S'), inWeekend(tracks, b, 'R')];
      if (sprint && race) add(put(t(texts.sprintRace), { year: b.year }), { a: sprint, b: race }, sprint === a && race === b);
      if (isRace(a) && isRace(b)) add(t(texts.winners), { a, b, mode: 'drivers', want: { a: { pos: 1 }, b: { pos: 1 } } });
    } else if (shown?.b.driver) {
      const { timing, driver } = shown.b;
      const mate = mateOf(timing, driver);
      const pair = (one, two) => ({ a: b, b, want: { a: { ref: driverRef(timing, one) }, b: { ref: driverRef(timing, two) } } });
      const is = (one, two) => sameSession(shown.a, shown.b) && [shown.a.driver, shown.b.driver].every((own) => own === one || own === two);
      const [first, second] = [placed(timing, 1), placed(timing, 2)];
      if (first && second) add(put(t(texts.topTwo), { year: b.year }), pair(first, second), is(first, second));
      if (mate) {
        const [x, y] = [mate, driver].sort((p, q) => (p.pos ?? 99) - (q.pos ?? 99));
        add(put(t(texts.mates), { a: x.code, b: y.code }), pair(x, y), is(x, y));
      }
      const older = neighbour(tracks, b, -1);
      if (older) {
        add(put(t(texts.sameDriver), { name: driver.code, a: older.year, b: b.year }), { a: older, b, want: { a: { code: driver.code, name: driver.name }, b: { ref: driverRef(timing, driver) } } },
          a === older && shown.a.driver.code === driver.code);
        add(t(texts.winners), { a: a.key === b.key ? older : a, b, want: { a: { pos: 1 }, b: { pos: 1 } } },
          a.key !== b.key && shown.a.driver.pos === 1 && driver.pos === 1);
      }
    }
    const focused = [...picks.children].indexOf(document.activeElement);
    picks.replaceChildren(...list.map(({ text, next, on }) => h('button', {
      type: 'button', class: 'button', 'aria-pressed': String(on),
      onclick: () => { chosen = { a: next.a, b: next.b }; mode = next.mode || mode; want = next.want || {}; go(); },
    }, text)));
    if (focused >= 0) picks.children[focused]?.focus();
  }

  /** Gets the calendar of a year that the site does not bring along. */
  async function learn(year) {
    const meetings = await data.year(year);
    if (!meetings?.length) throw new Error(`no calendar for ${year}`);
    years[year] = meetings;
    tracks = catalogue({ history, years, circuits: index?.circuits });
    chosen = Object.fromEntries(SIDES.map((side) => [side, findSession(tracks, chosen[side].key) || chosen[side]]));
  }

  // ---- Loading -------------------------------------------------------------------------

  const say = (text) => { notice.textContent = text; };

  function clear(...nodes) {
    for (const plot of plots) plot.destroy();
    plots = [];
    body.replaceChildren(...nodes.flat(Infinity).filter(Boolean));
  }

  /** Shows the chosen pair, as soon as both sessions are here. */
  async function go(words = '') {
    turn += 1;
    const mine = turn;
    control?.abort();
    control = new AbortController();
    const { signal } = control;
    say(words);
    try {
      for (const side of SIDES) {
        if (chosen[side].key) continue;
        const { track, year, type, name } = chosen[side];
        view.classList.add('is-loading');
        drawChoices();
        try { await learn(year); } catch (error) {
          if (mine !== turn) return;
          console.error(error);
          chosen = shown ? sessionsShown() : homePair();
          drawChoices();
          view.classList.remove('is-loading');
          say(put(t(texts.noYear), { year }));
          return;
        }
        if (mine !== turn) return;
        chosen = { ...chosen, [side]: sameKind(tracks.get(track), year, type, name) || homePair()[side] };
      }
      // One session has nothing to be compared with but its own drivers.
      if (chosen.a.key === chosen.b.key) mode = 'drivers';
      drawChoices();
      drawPicks();
      for (const side of SIDES) card[side].slot.replaceChildren();
      view.classList.add('is-loading');
      const ready = await Promise.all(SIDES.map((side) => quiet(data.state(chosen[side].key))));
      if (mine !== turn) return;
      if (ready.includes('absent')) {
        view.classList.remove('is-loading');
        clear(h('p', { class: 'soft' }, t(texts.waiting)));
        shown = null;
        for (const side of SIDES) card[side].about.replaceChildren();
      }
      const get = async (side) => {
        const timing = await openSession(ctx, chosen[side].key, card[side].slot, { signal });
        if (mine === turn) card[side].slot.replaceChildren();
        return timing;
      };
      const first = get('a');
      const second = chosen.a.key === chosen.b.key ? first : get('b');
      const [timingA, timingB] = await Promise.all([first, second]);
      if (mine !== turn) return;
      const extras = await Promise.all(SIDES.map((side) => extrasOf(chosen[side])));
      if (mine !== turn) return;
      present({ a: timingA, b: timingB }, { a: extras[0], b: extras[1] });
    } catch (error) {
      if (mine !== turn || error?.name === 'AbortError') return;
      console.error(error);
      view.classList.remove('is-loading');
      say(t(texts.failed));
    }
  }

  const sessionsShown = () => Object.fromEntries(SIDES.map((side) => [side, findSession(tracks, shown[side].timing.key) || homePair()[side]]));

  /** The length of the track, and the qualifying that set the grid, when it is on this device. */
  async function extrasOf(session) {
    const from = gridSession(tracks, session);
    const [circuit, grid] = await Promise.all([
      index?.circuits[circuitNumber(session)] ? quiet(data.circuit(circuitNumber(session))) : null,
      from && onDevice(from) ? quiet(data.timing(from.key)) : null,
    ]);
    return { length: circuit?.length ?? null, grid };
  }
  function circuitNumber(session) {
    for (const meeting of years[session.year] || []) if (meeting.sessions.some((one) => String(one.key) === session.key)) return String(meeting.circuit);
    return '';
  }

  // ---- Showing -------------------------------------------------------------------------

  const wordsOf = (session) => ({ ...session, place: tracks.get(session.track).name });

  function whoIs(timing, wish, not) {
    if (!wish) return { driver: null };
    const driver = wish.ref !== undefined ? findDriver(timing, wish.ref) : wish.pos ? placed(timing, wish.pos)
      : timing.drivers.find((one) => one.code === wish.code) || null;
    return { driver, missing: driver ? null : wish.name || wish.code || wish.ref, not };
  }

  function drawDrivers(timings, found) {
    for (const side of SIDES) {
      options(card[side].driver, timings[side].drivers.map((driver) => ({
        value: driverRef(timings[side], driver), text: `${driver.pos ? `P${driver.pos}` : NONE} ${driver.name}`,
      })), driverRef(timings[side], found[side]));
    }
  }

  function present(timings, extras) {
    view.classList.remove('is-loading');
    if (mode === 'drivers') presentDrivers(timings);
    else presentSessions(timings, extras);
    ctx.setParams({
      a: chosen.a.key, b: chosen.b.key,
      da: mode === 'drivers' ? driverRef(timings.a, shown.a.driver) : null,
      db: mode === 'drivers' ? driverRef(timings.b, shown.b.driver) : null,
    });
    drawPicks();
  }

  function presentSessions(timings, extras) {
    const two = Object.fromEntries(SIDES.map((side) => [side, describe(timings[side], extras[side])]));
    shown = two;
    const words = sideWords(lang, wordsOf(chosen.a), wordsOf(chosen.b));
    for (const side of SIDES) drawAbout(side, two[side]);
    const parts = [figureList(ctx, { list: compareSessions(two.a, two.b), two, words, title: t(texts.changed), usual: t(texts.barYears) }), linksOf(two, extras)];
    const charts = [];
    if (isRace(timings.a) && isRace(timings.b)) {
      if (SIDES.every((side) => timings[side].has.includes('laps'))) charts.push(paceChart(ctx, { series: paceSeries(timings.a, timings.b), two, names: words.names }));
      charts.push(strategies(ctx, { two, names: words.names }));
    }
    place(parts, charts);
  }

  function presentDrivers(timings) {
    const found = {};
    const b = whoIs(timings.b, want.b);
    const a = whoIs(timings.a, want.a);
    const one = chosen.a.key === chosen.b.key;
    if (one) {
      found.a = a.driver || firstDriver(timings.a, b.driver);
      found.b = b.driver || firstDriver(timings.b, found.a);
      if (found.a === found.b) found.b = firstDriver(timings.b, found.a);
    } else {
      found.b = b.driver || (a.driver && timings.b.drivers.find((driver) => driver.code === a.driver.code)) || firstDriver(timings.b);
      found.a = a.driver || timings.a.drivers.find((driver) => driver.code === found.b.code) || firstDriver(timings.a);
    }
    const missing = a.missing || b.missing;
    if (missing) say(put(t(texts.noDriver), { name: missing }));
    const two = Object.fromEntries(SIDES.map((side) => [side, describeDriver(timings[side], found[side])]));
    shown = two;
    drawDrivers(timings, found);
    const names = driverWords(lang, wordsOf(chosen.a), wordsOf(chosen.b), { a: found.a.code, b: found.b.code });
    for (const side of SIDES) drawAbout(side, null, two[side]);
    const who = t(timings.a.year === timings.b.year ? texts.whoMates : texts.whoYears);
    const parts = [figureList(ctx, {
      list: compareDrivers(two.a, two.b), two, words: { names }, title: t(texts.apart), usual: put(t(texts.barDrivers), { who }), drivers: true,
    }), linksOf(two)];
    const charts = [];
    if (isRace(timings.a) && isRace(timings.b) && SIDES.every((side) => found[side].lap.n.length)) {
      const share = (n) => { for (const plot of plots) plot.show(n); };
      const gap = gapSeries(two.a, two.b);
      charts.push(lapsChart(ctx, { two, names, onlyShare: !sameTrack(timings.a, timings.b), onHover: share }));
      if (gap?.y.some((value) => value !== null)) charts.push(gapChart(ctx, { gap, names, last: Math.max(timings.a.laps, timings.b.laps), onHover: share }));
    }
    if (isRace(timings.a) && isRace(timings.b)) charts.push(stintTables(ctx, { two, names }));
    place(parts, charts);
  }

  function place(parts, charts) {
    const kept = charts.filter(Boolean);
    clear(parts, kept.map((chart) => chart.root));
    plots = kept.flatMap((chart) => chart.plots);
    for (const plot of plots) plot.redraw();
  }

  const startOf = (driver) => (driver.grid === 0 ? t(texts.pitlane) : driver.grid ? `P${driver.grid}` : null);

  /** What the card says about its session or its driver. */
  function drawAbout(side, session, one) {
    const { timing } = session || one;
    const date = new Date(timing.date).toLocaleDateString(lang === 'ro' ? 'ro-RO' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const lines = [];
    if (one) {
      const { driver } = one;
      const status = driver.pos ? `P${driver.pos}` : t(texts[{ dnf: 'retired', dsq: 'dsq', dns: 'dns' }[driver.status]] || texts.retired);
      const start = isRace(timing) && startOf(driver);
      lines.push(h('p', { class: 'lead' }, driverName(driver, true)),
        h('p', null, put(t(start ? texts.driverLine : texts.driverLineShort), { team: driver.team ?? '', place: status, grid: start })));
    } else {
      const best = isRace(timing) ? session.winner : (session.pole || session.fastest)?.driver;
      const time = isRace(timing) ? session.time : (session.pole || session.fastest)?.time;
      const start = best && isRace(timing) && startOf(best);
      if (best) lines.push(h('p', { class: 'lead' }, driverName({ ...best, name: start ? put(t(texts.won), { name: best.name, grid: start }) : best.name }, true)));
      if (best && time) lines.push(h('p', { class: 'figures' }, isRace(timing) ? put(plural(lang, timing.laps, texts.lapsAndTime), { time: duration(time) }) : lapTime(time)));
    }
    card[side].about.replaceChildren(
      h('p', { class: 'soft' }, `${timing.name}, ${date}`), ...lines,
      h('p', null, h('a', { href: ctx.link('race', { s: timing.key }) }, t(texts.openRace))));
  }

  function linksOf(two, extras) {
    const { a, b } = chosen;
    const list = [];
    // Laps can be raced against each other where there is telemetry of both, on one track.
    const number = circuitNumber(b);
    const duels = Math.min(a.year, b.year) >= 2023 && a.track === b.track && index?.circuits[number];
    const duel = (text, refs) => {
      if (refs.every(({ num, key }) => key && num != null) && refs[0].ref !== refs[1].ref) {
        list.push(h('a', { class: 'button', href: ctx.link('duel', { a: refs[0].ref, b: refs[1].ref }) }, t(text)));
      }
    };
    const refOf = (key, num, lap) => ({ key, num, ref: lap ? `${key}-${num}-${lap}` : `${key}-${num}` });
    if (duels && mode === 'drivers') duel(texts.duelBest, SIDES.map((side) => refOf(chosen[side].key, two[side].driver.num, two[side].bestLap)));
    else if (duels) {
      duel(texts.duelPoles, SIDES.map((side) => refOf(extras[side].grid?.key ?? (two[side].pole ? chosen[side].key : null), two[side].pole?.driver.num, two[side].pole?.lap)));
      if (isRace(two.a.timing) || isRace(two.b.timing) || !two.a.pole) {
        duel(texts.duelFastest, SIDES.map((side) => refOf(chosen[side].key, two[side].fastest?.driver.num, two[side].fastest?.lap)));
      }
    }
    if (a.key !== b.key) list.push(h('a', { class: 'button', href: ctx.link('facts', { a: a.key, b: b.key }) }, t(texts.facts)));
    return list.length ? h('div', { class: 'links' }, list) : null;
  }

  // ---- Start ---------------------------------------------------------------------------

  /** The session of a link, also when its year is not among the calendars yet. */
  async function lookUp(key) {
    if (!key) return null;
    const known = findSession(tracks, key);
    if (known) return known;
    const place = await quiet(data.find(key));
    if (!place) return null;
    await quiet(learn(place.year));
    return findSession(tracks, key);
  }

  async function follow(params) {
    turn += 1;
    const mine = turn;
    const [a, b] = [await lookUp(params.a), await lookUp(params.b)];
    if (mine !== turn) return;
    if (a && b) chosen = { a, b };
    else if (b) chosen = { a: neighbour(tracks, b, -1) || b, b };
    else if (a) chosen = { a, b: neighbour(tracks, a, 1) || a };
    else chosen = homePair();
    if (a && !b && chosen.b === a && neighbour(tracks, a, -1)) chosen = { a: neighbour(tracks, a, -1), b: a };
    split = chosen.a.track !== chosen.b.track;
    mode = params.da || params.db ? 'drivers' : 'sessions';
    want = { a: params.da ? { ref: params.da } : null, b: params.db ? { ref: params.db } : null };
    await go((params.a && !a) || (params.b && !b) ? t(texts.notFound) : '');
  }

  const unhear = data.onChange((key) => {
    quiet(data.saved()).then((rows) => {
      here = new Set((rows || []).map((row) => String(row.id)));
      drawChoices();
    });
    // Loaded in another tab or by the page "Sessions".
    if (key && !shown && SIDES.some((side) => chosen[side].key === key) && !card.a.slot.children.length && !card.b.slot.children.length) go();
  });

  await follow(ctx.params);
  return {
    update: follow,
    unmount() {
      turn += 1;
      control?.abort();
      unhear();
      clear();
    },
  };
}

export default {
  id: 'compare',
  title: { en: 'Compare', ro: 'Compară' },
  intro: { en: 'Two sessions of any year, or two drivers over a whole race.', ro: 'Două sesiuni din orice an sau doi piloți pe toată cursa.' },
  mount,
};
