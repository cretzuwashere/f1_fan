// Duel: two laps on one track, raced against each other.
import { h, mark, reducedMotion, setText, svg, useStyle } from '../../core/dom.js';
import { MissingData } from '../../core/data.js';
import { fixed, km, lapTime, percent, put } from '../../core/format.js';
import { END, clockAt, cursorAt, gapAt, placeAt, sectorEnds } from '../../core/lap.js';
import { numberParam } from '../../core/route.js';
import { circuitList, defaultCircuit, lapNames, teamMate } from '../../core/sessions.js';
import { makeTrack } from '../../core/track.js';
import { makeTrackView } from '../../core/trackview.js';
import { makeCharts } from './charts.js';
import { driversOf, lapRows, mainLap, parseRef, refOf, sameSession, sessionOf, sessionsAt } from './choices.js';
import { numbersTable } from './numbers.js';
import { makePanel } from './panel.js';
import { makeSides } from './sides.js';
import texts from './texts.js';

const RATES = [0.5, 1, 2, 4];
const ARROW = 50; // half a percent of the lap
const SIDES = ['a', 'b'];
const SINCE = 2023; // the first year with telemetry
const FIGURE_SPACE = '\u2007';
const short = (year) => `’${String(year).slice(-2)}`;

async function mount(root, ctx) {
  const { t } = ctx;
  const quiet = (promise) => promise.catch((error) => { console.warn(error); return null; });
  const [index, calendar] = await Promise.all([
    ctx.data.index(), quiet(ctx.data.calendar()), useStyle(new URL('./duel.css', import.meta.url)),
  ]);
  const circuits = circuitList(index);
  const home = defaultCircuit(index);
  if (!home) throw new Error('data/index.json has no sessions');

  // The calendars, by year. Those the site does not bring along are asked for in the background.
  const seasons = new Map(Object.entries(calendar?.years || {}).map(([year, meetings]) => [Number(year), meetings]));
  const thisYear = new Date().getUTCFullYear();

  // Where we are, and what can be chosen there.
  let circuit = null;
  let line = null;
  let sessions = [];
  let states = new Map(); // session key -> 'bundled', 'saved' or 'absent'
  let turn = 0;
  const ready = { a: null, b: null }; // the newest lap of each side at this circuit

  // What is on screen. `clock` is the race time in seconds; the cursor follows from it.
  let shown = null; // { circuit, a, b, names, length }
  let clock = 0;
  let playing = false;
  let rate = 1;
  let part = 0;

  // ---- Page ----------------------------------------------------------------------------

  const circuitSelect = h('select', { id: 'duel-circuit', class: 'circuit figures', onchange: () => changeCircuit(circuitSelect.value) },
    circuits.map((entry) => h('option', { value: entry.key }, entry.name)));
  const presets = h('div', { class: 'presets', role: 'group', 'aria-label': t(texts.presets) });
  const notice = h('p', { class: 'notice', role: 'status' });
  const settled = h('p', { class: 'hidden', role: 'status' });
  const panel = Object.fromEntries(SIDES.map((side) => [side, makePanel(side, {
    t,
    on: {
      year: (year) => changeYear(side, year),
      session: (key) => changeSession(side, key),
      driver: (num) => change({ [side]: { key: sides.of(side).entry.key, num } }),
      lap: (n) => change({ [side]: { key: sides.of(side).entry.key, num: sides.of(side).num, n } }),
      place: jump,
      action: () => act(side),
    },
  })]));
  const verdict = {
    who: h('span', { class: 'verdict-who' }), gap: h('strong', { class: 'figures' }), more: h('span', { class: 'verdict-more figures' }),
    markA: mark('a'), markB: mark('b'),
  };
  const track = makeTrackView({ label: t(texts.map), onPlace: point, canHover: () => !playing });
  const charts = makeCharts({ t, onPlace: point, onPart: changePart });
  const numbers = h('div');
  const icon = svg('path');
  const playButton = h('button', { type: 'button', class: 'play', onclick: () => (playing ? pause() : play()) },
    svg('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' }, icon));
  const scrub = h('input', {
    type: 'range', min: 0, max: END, step: 1, value: 0, 'aria-label': t(texts.position),
    oninput: () => { hold(); go(Number(scrub.value)); }, onchange: () => release(),
  });
  const time = h('span', { class: 'time figures' });
  const rates = h('div', { class: 'group', role: 'group', 'aria-label': t(texts.rate) },
    RATES.map((value) => h('button', { type: 'button', 'aria-pressed': String(value === rate), onclick: () => changeRate(value) }, `${value}×`)));
  const small = h('span', { class: 'small-gap', 'aria-hidden': 'true' });
  const smallWho = h('span');
  const smallGap = h('strong', { class: 'figures' });
  small.append(smallWho, smallGap);

  const view = h('div', { class: 'duel is-empty' },
    h('div', { class: 'choices' },
      h('label', { class: 'hidden', for: 'duel-circuit' }, t(texts.circuit)), circuitSelect, presets),
    notice, settled,
    h('div', { class: 'stage' },
      panel.a.root,
      h('div', { class: 'arena' },
        h('p', { class: 'verdict' }, verdict.markA, verdict.markB, verdict.who, ' ', verdict.gap, ' ', verdict.more),
        track.root),
      panel.b.root),
    charts.root,
    numbers,
    h('div', { class: 'transport' }, playButton, scrub, time, rates, small),
    h('p', { class: 'keys' }, t(texts.keys)));
  root.append(view);

  function say(text) { setText(notice, text); }

  // ---- Choices --------------------------------------------------------------------------

  const sides = makeSides({ data: ctx.data, changed: drawSide });
  let underWay;
  const asking = new Promise((resolve) => { underWay = resolve; });

  const typeName = (type) => t(texts.types[type] || {}) || type;

  function sessionName(entry) {
    // Testing has several days, and they all have the same name.
    const twins = sessions.filter((other) => other.year === entry.year && other.type === entry.type).length > 1;
    const day = new Date(entry.date).toLocaleDateString(ctx.lang, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const name = twins ? `${typeName(entry.type)}, ${day}` : typeName(entry.type);
    return states.get(entry.key) === 'absent' && !entry.id ? put(t(texts.absent), { name }) : name;
  }

  const tyreText = (compound, age, words) => {
    const name = compound && compound.toLowerCase();
    return name && (age == null ? name : put(words(age), { name, n: age }));
  };

  /** "45 · 1:27.100 · hard (22) · yellow flag" */
  const lapText = (row) => [
    String(row.n).padStart(2, FIGURE_SPACE), lapTime(row.time), tyreText(row.compound, row.age, () => '{name} ({n})'),
    ...row.marks.map((name) => t(texts.marks[name])),
  ].filter(Boolean).join(' · ');

  function driverOptions({ official = [], timing, entry }) {
    const name = (pos, code, seconds) => `P${pos ?? '–'} ${code} ${lapTime(seconds)}`;
    if (!timing) return official.map((lap) => ({ value: lap.driver, text: name(lap.pos, lap.code, lap.time) }));
    const from = new Set(driversOf(timing).map((driver) => driver.num));
    return [
      ...official.filter((lap) => !from.has(lap.driver)).map((lap) => ({ value: lap.driver, text: name(lap.pos, lap.code, lap.time) })),
      ...driversOf(timing).map((driver) => {
        const best = mainLap(driver, entry.type);
        return { value: driver.num, text: name(driver.pos, driver.code, lapRows(driver).find((row) => row.n === best)?.time) };
      }),
    ];
  }

  function lapGroups({ official = [], timing, entry }, num) {
    const lap = official.find((one) => one.driver === num);
    const driver = timing?.drivers.find((one) => one.num === num);
    const rows = driver ? lapRows(driver) : [];
    const main = lap?.lap ?? (driver ? mainLap(driver, entry.type) : null);
    const first = rows.find((row) => row.n === main)
      || (lap && { n: lap.lap, time: lap.time, compound: lap.compound, age: lap.tyreAge, marks: lap.yellow ? ['yellow'] : [], usable: true });
    const label = ['Q', 'SQ'].includes(entry.type) ? texts.official : texts.fastest;
    const option = (row) => ({ value: row.n, text: lapText(row), disabled: !row.usable });
    return [
      { label: t(label), options: first ? [option(first)] : [] },
      { label: t(texts.allLaps), options: rows.map(option) },
    ];
  }

  function statusOf(side) {
    const { status, progress, model, n, num, error } = sides.of(side);
    const working = (text) => (progress?.wait > 1 ? put(t(texts.wait), { text, s: progress.wait }) : `${text}…`);
    if (status === 'loading') {
      return { text: working(put(t(texts.loadingSession), { done: progress?.done ?? 0, total: progress?.total || '…' })) };
    }
    if (status === 'busy') return {};
    if (status === 'asking') {
      const name = model.timing.drivers.find((one) => one.num === num).code;
      return { late: true, text: working(put(t(texts.loadingLap), { n, name })) };
    }
    if (status === 'absent') return { text: t(error ? texts.notLoaded : texts.notHere), button: t(error ? texts.retry : texts.loadSession) };
    if (status === 'empty') return { text: t(texts.noLaps) };
    if (status === 'silent') return { text: t(texts.noTelemetry) };
    if (status === 'failed') return { text: t(texts.notLoaded), button: t(texts.retry) };
    // The official laps are there without the session, the others are not.
    if (model && !model.timing && states.get(model.entry.key) === 'absent') {
      return { text: error ? t(texts.notLoaded) : '', button: t(texts.loadLaps) };
    }
    return {};
  }

  function drawSide(side) {
    const own = sides.of(side);
    if (own.status === 'asking') underWay();
    panel[side].setStatus({
      ...statusOf(side), old: own.status !== 'ok', closed: own.num === null && ['absent', 'loading', 'empty'].includes(own.status),
    });
    if (!own.entry) return;
    const { year, key } = own.entry;
    const model = own.model || { entry: own.entry };
    const years = [...new Set(sessions.map((entry) => entry.year))];
    panel[side].setChoices({
      years: { value: year, options: years.map((value) => ({ value, text: String(value) })) },
      sessions: {
        value: key,
        options: sessions.filter((entry) => entry.year === year).map((entry) => ({ value: entry.key, text: sessionName(entry) })),
      },
      drivers: { value: own.num, options: own.num === null ? [] : driverOptions(model) },
      laps: { value: own.n, groups: own.num === null ? [] : lapGroups(model, own.num) },
    });
  }

  /** The button in a panel: load the session, or try again. */
  async function act(side) {
    const { status, entry, ref } = sides.of(side);
    if (status === 'failed') { choose({ [side]: ref }); return; }
    if (await sides.load(side)) await arrived(entry.key);
  }

  /** A session came to this device, or left it. */
  async function arrived(key) {
    // Without a key it is the calendar of this year that is newer now.
    if (key === null) { await learn(thisYear); listSessions(); }
    await drawStates();
    if (key === null || states.get(key) === 'absent') return;
    const waiting = SIDES.filter((side) => sides.of(side).status === 'absent' && sides.of(side).entry?.key === key);
    for (const side of SIDES) sides.complete(side);
    if (waiting.length) await choose(Object.fromEntries(waiting.map((side) => [side, sides.of(side).ref])));
  }

  async function drawStates() {
    const here = sessions;
    const found = await Promise.all(here.map((entry) => quiet(ctx.data.state(entry.key))));
    if (sessions !== here) return;
    states = new Map(here.map((entry, i) => [entry.key, found[i] ?? 'absent']));
    for (const side of SIDES) drawSide(side);
    if (shown?.circuit === circuit) drawPresets();
  }

  /**
   * Shows other laps as soon as they are there; until then the old ones stay and go on racing.
   * `missing` gives the text for a lap that does not exist.
   */
  async function choose(refs, { missing = () => '', ...how } = {}) {
    say('');
    const mine = turn;
    const found = await sides.get(refs);
    if (mine !== turn) return;
    const { error } = Object.keys(refs).map((side) => sides.of(side)).find((own) => own.status === 'failed') || {};
    // The first page has nothing to fall back on, so the shell shows the problem.
    if (error instanceof MissingData && !shown) throw error;
    for (const [side, { lap }] of Object.entries(found)) ready[side] = lap;
    if (!ready.a || !ready.b) {
      // The laps of the circuit before have no place on this one.
      if (shown && shown.circuit !== circuit) clear();
      return;
    }
    if (!Object.keys(found).length) return;
    present(how);
    const inexact = Object.keys(found).find((side) => !found[side].exact);
    if (inexact) say(missing(inexact));
    for (const side of SIDES) sides.complete(side);
  }

  const change = (refs, how) => choose(refs, how).catch((error) => { console.error(error); say(t(texts.failed)); });

  async function learn(year) {
    const meetings = await quiet(ctx.data.year(year));
    if (meetings?.length) seasons.set(year, meetings);
  }

  /** All sessions at this circuit, of the years that are known by now. */
  function listSessions() {
    sessions = sessionsAt(circuit.key, index, { years: Object.fromEntries(seasons) });
    sides.setSessions(sessions);
  }

  async function learnOtherYears() {
    const others = [];
    for (let year = thisYear; year >= SINCE; year -= 1) if (!seasons.has(year)) others.push(year);
    // The newest first, and each one is shown as soon as it is there.
    for (const year of others) {
      await learn(year);
      if (left) return;
      if (circuit && seasons.has(year)) { listSessions(); await drawStates(); }
    }
  }

  /** Goes to a circuit: its line, its sessions. */
  async function enter(next) {
    turn += 1;
    const mine = turn;
    if (circuit === next) return true;
    view.classList.add('is-loading');
    const nextLine = await ctx.data.circuit(next.key);
    if (mine !== turn) return false;
    circuit = next;
    line = nextLine;
    listSessions();
    states = new Map();
    ready.a = null;
    ready.b = null;
    circuitSelect.value = next.key;
    if (!shown) drawTrack();
    drawStates();
    return true;
  }

  /** The laps a link asks for, else last year's pole against this one's. */
  function refsFrom(asked) {
    const official = sessions.filter((entry) => entry.id);
    const entryB = sessionOf(sessions, asked.b) || official[0];
    const entryA = sessionOf(sessions, asked.a) || official.find((entry) => entry.year < entryB.year) || entryB;
    const a = sessionOf(sessions, asked.a) ? asked.a : { key: entryA.key, not: entryA === entryB ? asked.b?.num : undefined };
    const b = sessionOf(sessions, asked.b) ? asked.b
      : { key: entryB.key, not: a.num, nth: entryA === entryB && a.num === undefined ? 1 : 0 };
    return { a, b };
  }

  async function changeCircuit(key) {
    const next = circuits.find((entry) => entry.key === key);
    const keep = (side) => (shown ? { year: shown[side].year, code: shown[side].code } : null);
    const asked = { a: keep('a'), b: keep('b') };
    try {
      if (await enter(next)) await choose(refsFrom(asked), { restart: true });
    } catch (error) {
      console.error(error);
      // The list goes back to what is really on screen.
      if (circuit) circuitSelect.value = circuit.key;
      view.classList.remove('is-loading');
      say(t(texts.failed));
    }
  }

  const codeOf = (side) => {
    const { model, num } = sides.of(side);
    return [...(model?.official || []), ...(model?.timing?.drivers || [])]
      .find((one) => (one.driver ?? one.num) === num)?.code ?? shown?.[side].code;
  };

  function changeYear(side, year) {
    const entry = sameSession(sessions, year, sides.of(side).entry?.type);
    const name = codeOf(side);
    change({ [side]: { key: entry.key, code: name } }, { missing: () => put(t(texts.noOther), { name, year }) });
  }

  function changeSession(side, key) {
    const name = codeOf(side);
    change({ [side]: { key, code: name } }, { missing: () => put(t(texts.noOtherHere), { name }) });
  }

  function drawPresets() {
    const { a, b } = shown;
    const list = [];
    const add = (text, first, second) => first && second && list.push({ text, refs: { a: first, b: second } });
    const [newest, older] = circuit.sessions;
    const words = older ? { a: short(older.year), b: short(newest.year) } : {};
    const key = (entry) => String(entry.openf1);

    if (older) add(put(t(texts.poles), words), { key: key(older), num: older.pole?.driver }, { key: key(newest), num: newest.pole?.driver });
    const grid = circuit.sessions.find((entry) => entry.year === b.year);
    if (grid?.laps > 1) add(put(t(texts.topTwo), { b: short(b.year) }), { key: key(grid) }, { key: key(grid), nth: 1 });

    const model = sides.known({ key: b.openf1 });
    const names = model?.official.length ? model.official : driversOf(model?.timing).map((driver) => ({ ...driver, driver: driver.num }));
    const mate = teamMate(names, b);
    const pair = mate && [{ pos: b.pos, ref: { key: b.openf1, num: b.driver, n: b.lap } }, { pos: mate.pos, ref: { key: b.openf1, num: mate.driver } }]
      .sort((p, q) => (p.pos ?? 99) - (q.pos ?? 99));
    if (pair) add(t(texts.mates), pair[0].ref, pair[1].ref);
    if (older) add(put(t(texts.sameDriver), words), { key: key(older), code: b.code }, { key: key(newest), code: b.code });

    const races = sessions.filter((entry) => entry.type === 'R');
    const [race, before] = races;
    if (before) add(put(t(texts.raceLaps), { a: short(before.year), b: short(race.year) }), { key: before.key, rank: 0 }, { key: race.key, rank: 0 });
    const own = races.find((entry) => entry.year === b.year);
    if (own) add(put(t(texts.raceTwo), { b: short(own.year) }), { key: own.key, rank: 0 }, { key: own.key, rank: 1 });
    if (own && grid) add(put(t(texts.grids), { name: b.code }), { key: key(grid), code: b.code }, { key: own.key, code: b.code });

    const buttons = list.map(({ text, refs }) => h('button', {
      type: 'button', class: 'button',
      'aria-pressed': String(sides.resolve(refs.a) === refOf(a) && sides.resolve(refs.b) === refOf(b)),
      onclick: () => change(refs, { missing: (side) => put(t(texts.noOther), { name: refs[side].code, year: sides.of(side).entry.year }) }),
    }, text));
    const focused = [...presets.children].indexOf(document.activeElement);
    presets.replaceChildren(...buttons);
    if (focused >= 0) presets.children[focused]?.focus();
  }

  // ---- Showing a pair -------------------------------------------------------------------

  /** An empty track, until there are two laps for it. */
  function clear() {
    playing = false;
    cancelAnimationFrame(frame);
    drawPlay();
    shown = null;
    view.classList.remove('is-loading');
    view.classList.add('is-empty');
    track.setBands([]);
    track.setMarks([]);
    presets.replaceChildren();
    numbers.replaceChildren();
    drawTrack();
  }

  function present({ place = null, restart = false } = {}) {
    const { a, b } = ready;
    const newTrack = shown?.circuit !== circuit;
    // Changing a lap keeps the corner you are looking at. That is the point of comparing.
    const s = place ?? (shown && !newTrack ? cursor() : 0);
    const [nameA, nameB] = lapNames(a, b);
    shown = { circuit, a, b, names: { a: nameA, b: nameB }, length: line.length };
    view.classList.remove('is-loading', 'is-empty');

    for (const side of SIDES) panel[side].setLap(shown[side], describe(shown[side], shown.names[side]));
    if (newTrack) drawTrack();
    drawPair();
    drawPresets();
    charts.setLaps({ a, b, names: shown.names, length: line.length, corners: line.corners });
    numbers.replaceChildren(numbersTable(t, a, b, shown.names));

    ctx.setParams({ circuit: circuit.key, a: refOf(a), b: refOf(b), part: part || null });
    if (restart) {
      clock = clockAt(a, b, charts.limits()[0]);
      ctx.setParams({ at: null });
      if (reducedMotion()) pause();
      else play();
    } else {
      clock = clockAt(a, b, s);
    }
    show();
  }

  /** What the panel says about a lap besides the numbers. */
  function describe(lap, label) {
    const model = sides.known({ key: lap.openf1 });
    const driver = model?.timing?.drivers.find((one) => one.num === lap.driver);
    const row = driver && lapRows(driver).find((one) => one.n === lap.lap);
    const marks = row?.marks || [];
    const official = model?.official.some((one) => one.driver === lap.driver && one.lap === lap.lap);
    const session = lap.phase || `${typeName(lap.type)}, ${put(t(texts.lapNumber), { n: lap.lap })}`;
    const tyre = tyreText(lap.compound, lap.tyreAge, (age) => t([texts.newTyre, texts.oneLapTyre][age] || texts.tyre));
    return {
      label,
      length: line.length,
      about: [lap.name, lap.team, session, tyre],
      remarks: [
        official ? model.file.weather?.rain && t(texts.rain) : rained(model?.timing, driver, lap) && t(texts.rainLap),
        lap.yellow && !marks.includes('red') && t(texts.yellow),
        ...marks.map((name) => texts.remarks[name] && t(texts.remarks[name])),
        lap.lost >= 0.05 && put(t(texts.lost), { p: percent(lap.lost) }),
      ],
    };
  }

  function rained(timing, driver, lap) {
    const { at = [], rain = [] } = timing?.weather || {};
    const start = driver?.lap.at[driver.lap.n.indexOf(lap.lap)];
    // The weather comes once a minute.
    return start != null && at.some((moment, i) => rain[i] && moment > start - 60 && moment < start + lap.time + 60);
  }

  function drawTrack() {
    track.setTrack(makeTrack(line));
    track.setCorners(line.corners);
    track.root.setAttribute('aria-label', put(t(texts.map), { name: circuit.name }));
  }

  function drawPair() {
    track.setNames(shown.names.a, shown.names.b);
    track.setBands(SIDES.flatMap((side) => (shown[side].key?.fades || []).map((fade) => ({ side, s0: fade.s0, s1: fade.s1 }))));
    const ends = sectorEnds(shown.a).length ? sectorEnds(shown.a) : sectorEnds(shown.b);
    track.setMarks([{ s: 0, line: true }, ...ends.map((s, i) => ({ s, text: `S${i + 2}` }))]);
  }

  function changePart(next) {
    part = next;
    charts.setPart(part);
    ctx.setParams({ part: part || null });
    const [from, to] = charts.limits();
    if (cursor() < from || cursor() > to) go(from);
  }

  // ---- The race -------------------------------------------------------------------------

  const cursor = () => cursorAt(shown.a, shown.b, clock);
  let frame = 0;
  let last = 0;
  let held = false;
  let saving = 0;

  function show() {
    const { a, b, names, length } = shown;
    const s = cursor();
    const gap = gapAt(a, b, s);
    const placeA = placeAt(a, clock);
    const placeB = placeAt(b, clock);
    track.moveCar('a', placeA);
    track.moveCar('b', placeB);
    panel.a.show(s);
    panel.b.show(s);
    charts.show(s);

    const level = Math.abs(gap) < 0.0005;
    const who = level ? t(texts.level) : put(t(texts.ahead), { name: gap > 0 ? names.a : names.b });
    const amount = level ? '' : `${fixed(Math.abs(gap), 3)} s`;
    setText(verdict.who, who);
    setText(verdict.gap, amount);
    // Metres mean something only while both cars are still running.
    const running = Math.max(placeA, placeB) < END;
    setText(verdict.more, running && !level ? `${Math.round((Math.abs(placeA - placeB) / END) * length)} m` : '');
    verdict.markA.style.display = !level && gap > 0 ? '' : 'none';
    verdict.markB.style.display = !level && gap < 0 ? '' : 'none';
    setText(smallWho, who);
    setText(smallGap, amount);
    setText(time, lapTime(clock).slice(0, -2));
    scrub.value = s;
    scrub.style.setProperty('--done', `${s / 100}%`);
    if (!playing) {
      const sentence = `${who} ${amount}. ${put(t(texts.samePlace), { km: km(s, length) })}`;
      scrub.setAttribute('aria-valuetext', sentence);
      setText(settled, document.activeElement === scrub ? '' : sentence);
    }
  }

  function go(s) {
    if (!shown) return;
    clock = clockAt(shown.a, shown.b, s);
    if (!playing) saveSoon();
    show();
  }

  /** The place goes into the address, so a link opens at the same corner. */
  function saveSoon() {
    clearTimeout(saving);
    saving = setTimeout(() => ctx.setParams({ at: Math.round(cursor()) }), 300);
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    // A tab that comes back from the background must not jump ahead.
    const passed = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (held) return;
    const end = clockAt(shown.a, shown.b, charts.limits()[1]);
    clock = Math.min(end, clock + passed * rate);
    if (clock >= end) pause();
    else show();
  }

  function play() {
    const [from, to] = charts.limits();
    const s = cursor();
    if (s < from || s >= to - 1) clock = clockAt(shown.a, shown.b, from);
    clearTimeout(saving);
    ctx.setParams({ at: null });
    if (!playing) {
      playing = true;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
    drawPlay();
  }

  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
    drawPlay();
    show();
    saveSoon();
  }

  function drawPlay() {
    icon.setAttribute('d', playing ? 'M4 2h4v16H4zM12 2h4v16h-4z' : 'M4 1.5L18 10L4 18.5Z');
    playButton.setAttribute('aria-label', t(playing ? texts.pause : texts.play));
  }

  // While a finger holds the cars the race waits, then goes on from the new place.
  function hold() { held = true; }
  function release() { held = false; last = performance.now(); if (!playing && shown) saveSoon(); }
  function point(s, event) {
    if (!shown) return;
    if (s === null) { release(); return; }
    if (event?.type !== 'pointermove' || event.buttons) hold();
    go(s);
  }
  function jump(s) { if (playing) pause(); go(s); }

  function changeRate(value) {
    rate = value;
    [...rates.children].forEach((button, i) => button.setAttribute('aria-pressed', String(RATES[i] === rate)));
  }

  function onKey(event) {
    if (!shown || event.altKey || event.ctrlKey || event.metaKey) return;
    const { target } = event;
    const arrow = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (target.closest?.('select, textarea, input:not([type="range"])')) return;
    if (event.key === ' ') {
      // On a button or a link, Space already has a meaning.
      if (target.closest?.('button, a, summary')) return;
      event.preventDefault();
      if (playing) pause();
      else play();
    } else if (arrow) {
      event.preventDefault();
      if (playing) pause();
      go(Math.min(END, Math.max(0, cursor() + arrow * ARROW * (event.shiftKey ? 5 : 1))));
    }
  }
  document.addEventListener('keydown', onKey);
  const unhear = ctx.data.onChange((key) => { arrived(key).catch(console.error); });

  let left = false;
  function unmount() {
    left = true;
    turn += 1;
    playing = false;
    cancelAnimationFrame(frame);
    clearTimeout(saving);
    document.removeEventListener('keydown', onKey);
    unhear();
    sides.stop();
    track.destroy();
    charts.destroy();
  }

  // ---- Start ----------------------------------------------------------------------------

  /** The circuit of a link that only names sessions. */
  async function circuitOf(asked) {
    for (const ref of [asked.a, asked.b]) {
      const place = ref?.key && await quiet(ctx.data.find(ref.key));
      const found = place && circuits.find((entry) => entry.key === String(place.meeting.circuit));
      if (found) return found;
    }
    return null;
  }

  async function follow(next) {
    const at = numberParam(next.at, 0, END);
    part = numberParam(next.part, 0, 3) ?? 0;
    if (!Number.isInteger(part)) part = 0;
    if (playing) { playing = false; cancelAnimationFrame(frame); drawPlay(); }
    charts.setPart(part);
    const asked = { a: parseRef(next.a), b: parseRef(next.b) };
    const wanted = next.circuit ? circuits.find((entry) => entry.key === next.circuit) : await circuitOf(asked);
    if (!(await enter(wanted || home))) return;
    const mine = turn;
    // A link can name a session of a year whose calendar is not here yet.
    for (const ref of [asked.a, asked.b]) {
      if (!ref?.key || sessionOf(sessions, ref)) continue;
      const place = await quiet(ctx.data.find(ref.key));
      if (mine !== turn) return;
      if (place) { seasons.set(place.year, await ctx.data.year(place.year)); listSessions(); drawStates(); }
    }
    if (mine !== turn) return;
    const refs = refsFrom(asked);
    const wrong = (next.circuit && !wanted) || SIDES.some((side) => next[side] && refs[side] !== asked[side]);
    await choose(refs, { ...(at === null ? { restart: true } : { place: at }), missing: () => t(texts.notFound) });
    if (wrong) say(t(texts.notFound));
  }

  function failed(error) {
    console.error(error);
    view.classList.remove('is-loading');
    say(t(texts.failed));
  }

  drawPlay();
  try {
    // A lap that has to be fetched may take a minute, and the page is of use before that.
    const first = follow(ctx.params);
    await Promise.race([first, asking]);
    first.catch(failed);
  } catch (error) {
    unmount();
    throw error;
  }
  learnOtherYears().catch(console.error);
  return { update: (next) => follow(next).catch(failed), unmount };
}

export default {
  id: 'duel',
  title: { en: 'Duel', ro: 'Duel' },
  intro: { en: 'Two laps, one track.', ro: 'Două tururi, aceeași pistă.' },
  mount,
};
