// Duel: two laps on one track, raced against each other.
import { h, mark, reducedMotion, setText, svg, useStyle } from '../../core/dom.js';
import { fixed, km, lapTime, put } from '../../core/format.js';
import { END, clockAt, cursorAt, gapAt, placeAt, sectorEnds } from '../../core/lap.js';
import { numberParam } from '../../core/route.js';
import {
  circuitList, defaultCircuit, lapNames, lapRef, lapsOf, parseLapRef, pickLap, pickSessions, sameDriver, teamMate,
} from '../../core/sessions.js';
import { makeTrack } from '../../core/track.js';
import { makeTrackView } from '../../core/trackview.js';
import { makeCharts } from './charts.js';
import { numbersTable } from './numbers.js';
import { makePanel } from './panel.js';
import texts from './texts.js';

const RATES = [0.5, 1, 2, 4];
const ARROW = 50; // half a percent of the lap
const short = (year) => `’${String(year).slice(-2)}`;

async function mount(root, ctx) {
  const { t } = ctx;
  const [index] = await Promise.all([ctx.data.index(), useStyle(new URL('./duel.css', import.meta.url))]);
  const circuits = circuitList(index);
  const home = defaultCircuit(index);
  if (!home) throw new Error('data/index.json has no sessions');

  // What is on screen. `clock` is the race time in seconds; the cursor follows from it.
  let shown = null; // { circuit, a, b, names, sessionA, sessionB, lapsA, lapsB, length }
  let clock = 0;
  let playing = false;
  let rate = 1;
  let part = 0;
  let turn = 0;
  const prepared = new Map(); // session id -> { file, laps }

  // ---- Page ----------------------------------------------------------------------------

  const circuitSelect = h('select', { id: 'duel-circuit', class: 'circuit figures', onchange: () => changeCircuit(circuitSelect.value) },
    circuits.map((circuit) => h('option', { value: circuit.key }, circuit.name)));
  const presets = h('div', { class: 'presets', role: 'group', 'aria-label': t(texts.presets) });
  const notice = h('p', { class: 'notice', role: 'status' });
  const settled = h('p', { class: 'hidden', role: 'status' });
  const panel = {
    a: makePanel('a', { t, onYear: (year) => changeYear('a', year), onDriver: (driver) => changeDriver('a', driver), onPlace: jump }),
    b: makePanel('b', { t, onYear: (year) => changeYear('b', year), onDriver: (driver) => changeDriver('b', driver), onPlace: jump }),
  };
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

  const view = h('div', { class: 'duel' },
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

  // ---- Loading laps ---------------------------------------------------------------------

  async function session(entry) {
    if (!prepared.has(entry.id)) {
      const file = await ctx.data.session(entry.id);
      prepared.set(entry.id, { file, laps: lapsOf(file) });
    }
    return prepared.get(entry.id);
  }

  /** Shows the laps that `params` asks for, or the nearest thing that exists. */
  async function apply(params, { place = null, restart = false } = {}) {
    turn += 1;
    const mine = turn;
    view.classList.add('is-loading');
    try {
      const circuit = circuits.find((entry) => entry.key === params.circuit) || home;
      const refs = { a: parseLapRef(params.a), b: parseLapRef(params.b) };
      const sessions = pickSessions(circuit, refs.a, refs.b);
      const [sessionA, sessionB, line] = await Promise.all([session(sessions.a), session(sessions.b), ctx.data.circuit(circuit.key)]);
      if (mine !== turn) return;
      if (!sessionA.laps.length || !sessionB.laps.length) throw new Error(`no laps at ${circuit.name}`);

      const a = pickLap(sessionA.laps, sessions.a.year === refs.a?.year ? refs.a : null);
      const b = pickLap(sessionB.laps, sessions.b.year === refs.b?.year ? refs.b : null, a);
      const [nameA, nameB] = lapNames(a, b);
      const newTrack = shown?.circuit !== circuit;
      shown = {
        circuit, a, b, names: { a: nameA, b: nameB }, length: line.length,
        sessions, laps: { a: sessionA.laps, b: sessionB.laps },
      };
      const wrong = (params.circuit && params.circuit !== circuit.key)
        || (params.a && params.a !== lapRef(a)) || (params.b && params.b !== lapRef(b));
      say(wrong ? t(texts.notFound) : '');

      circuitSelect.value = circuit.key;
      panel.a.setChoices(circuit.sessions, sessions.a, sessionA.laps, a);
      panel.b.setChoices(circuit.sessions, sessions.b, sessionB.laps, b);
      panel.a.setLap(a, nameA, sessionA.file, line.length);
      panel.b.setLap(b, nameB, sessionB.file, line.length);
      drawPresets();
      drawTrack(line, newTrack);
      charts.setLaps({ a, b, names: shown.names, length: line.length });
      numbers.replaceChildren(numbersTable(t, a, b, shown.names));

      ctx.setParams({ circuit: circuit.key, a: lapRef(a), b: lapRef(b), part: part || null });
      if (restart) {
        clock = clockAt(a, b, charts.limits()[0]);
        ctx.setParams({ at: null });
        if (reducedMotion()) pause();
        else play();
      } else {
        clock = clockAt(a, b, place ?? 0);
      }
      show();
    } catch (error) {
      if (mine !== turn) return;
      console.error(error);
      // The first load has nothing to fall back on, so the shell shows the problem.
      if (!shown) throw error;
      // The pickers go back to what is really on screen.
      circuitSelect.value = shown.circuit.key;
      for (const side of ['a', 'b']) panel[side].setChoices(shown.circuit.sessions, shown.sessions[side], shown.laps[side], shown[side]);
      say(t(texts.failed));
    } finally {
      if (mine === turn) view.classList.remove('is-loading');
    }
  }

  function say(text) { setText(notice, text); }

  function drawTrack(line, newTrack) {
    if (newTrack) track.setTrack(makeTrack(line));
    track.root.setAttribute('aria-label', put(t(texts.map), { name: shown.circuit.name }));
    track.setNames(shown.names.a, shown.names.b);
    track.setBands(['a', 'b'].flatMap((side) => (shown[side].key?.fades || []).map((fade) => ({ side, s0: fade.s0, s1: fade.s1 }))));
    const ends = sectorEnds(shown.a).length ? sectorEnds(shown.a) : sectorEnds(shown.b);
    track.setMarks([{ s: 0, line: true }, ...ends.map((s, i) => ({ s, text: `S${i + 2}` }))]);
  }

  // ---- Choices --------------------------------------------------------------------------

  const params = (patch) => ({ circuit: shown.circuit.key, a: lapRef(shown.a), b: lapRef(shown.b), ...patch });
  // Changing a lap keeps the corner you are looking at. That is the point of comparing.
  const change = (patch) => apply(params(patch), { place: cursor() });

  function changeCircuit(key) { apply(params({ circuit: key }), { restart: true }); }
  function changeDriver(side, driver) { change({ [side]: `${shown.sessions[side].year}-${driver}` }); }

  async function changeYear(side, year) {
    const entry = shown.circuit.sessions.find((candidate) => candidate.year === year);
    const before = shown;
    try {
      const { laps } = await session(entry);
      if (shown !== before) return;
      const same = sameDriver(laps, shown[side]);
      await change({ [side]: lapRef(same || laps[0]) });
      if (!same) say(put(t(texts.noOther), { name: before[side].code, year }));
    } catch {
      say(t(texts.failed));
      panel[side].setChoices(shown.circuit.sessions, shown.sessions[side], shown.laps[side], shown[side]);
    }
  }

  function drawPresets() {
    const { circuit, sessions, laps, a, b } = shown;
    const [newest, older] = circuit.sessions;
    const words = older ? { a: short(older.year), b: short(newest.year) } : {};
    const list = [];
    const add = (text, pair) => pair && list.push({ text, pair });
    if (older) add(put(t(texts.poles), words), [`${older.year}-${older.pole?.driver}`, `${newest.year}-${newest.pole?.driver}`]);
    if (laps.b.length > 1) add(put(t(texts.topTwo), { b: short(sessions.b.year) }), [lapRef(laps.b[0]), lapRef(laps.b[1])]);
    const mate = teamMate(laps.b, b);
    add(t(texts.mates), mate && [b, mate].sort((p, q) => (p.pos ?? 99) - (q.pos ?? 99)).map(lapRef));
    const buttons = list.map(({ text, pair }) => h('button', {
      type: 'button', class: 'button',
      'aria-pressed': String(pair[0] === lapRef(a) && pair[1] === lapRef(b)),
      onclick: () => change({ a: pair[0], b: pair[1] }),
    }, text));
    if (older) {
      buttons.push(h('button', {
        type: 'button', class: 'button',
        'aria-pressed': String(a.code === b.code && a.year === older.year && b.year === newest.year),
        onclick: () => compareYears(older, newest),
      }, put(t(texts.sameDriver), words)));
    }
    const focused = [...presets.children].indexOf(document.activeElement);
    presets.replaceChildren(...buttons);
    if (focused >= 0) presets.children[focused]?.focus();
  }

  /** The driver of lap B in both years. Whether he has a lap in both is known only now. */
  async function compareYears(older, newest) {
    const who = shown.b;
    try {
      const [first, second] = await Promise.all([session(older), session(newest)]);
      const pair = [sameDriver(first.laps, who), sameDriver(second.laps, who)];
      const gone = pair.indexOf(null);
      if (gone >= 0) say(put(t(texts.noOther), { name: who.code, year: [older, newest][gone].year }));
      else await change({ a: lapRef(pair[0]), b: lapRef(pair[1]) });
    } catch {
      say(t(texts.failed));
    }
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
  function release() { held = false; last = performance.now(); if (!playing) saveSoon(); }
  function point(s, event) {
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

  function unmount() {
    turn += 1;
    playing = false;
    cancelAnimationFrame(frame);
    clearTimeout(saving);
    document.removeEventListener('keydown', onKey);
    track.destroy();
    charts.destroy();
  }

  // ---- Start ----------------------------------------------------------------------------

  function follow(next) {
    const at = numberParam(next.at, 0, END);
    part = numberParam(next.part, 0, 3) ?? 0;
    if (!Number.isInteger(part)) part = 0;
    if (playing) { playing = false; cancelAnimationFrame(frame); drawPlay(); }
    charts.setPart(part);
    return apply(next, at === null ? { restart: true } : { place: at });
  }

  drawPlay();
  try {
    await follow(ctx.params);
  } catch (error) {
    unmount();
    throw error;
  }
  return { update: follow, unmount };
}

export default {
  id: 'duel',
  title: { en: 'Duel', ro: 'Duel' },
  intro: { en: 'Two laps, one track.', ro: 'Două tururi, aceeași pistă.' },
  mount,
};
