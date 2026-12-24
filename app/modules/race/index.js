// Race: one session with everything that is known about it, moved by one cursor.
import { h, useStyle } from '../../core/dom.js';
import { raceKey, trackId } from '../../core/data.js';
import { fixed, lapTime, put } from '../../core/format.js';
import { openSession } from '../../core/gate.js';
import { numberParam } from '../../core/route.js';
import { bestsPart, clock, duelLink, makeRadio, wallPart } from './common.js';
import { isRace, makeRace, summary, weatherSummary, leaderEnd } from './model.js';
import { makePage, MOST, section } from './page.js';
import { makeTransport, raceEvents, raceLines, raceMoment, raceStrip, raceTower } from './replay.js';
import { battlesPart, champPart, folded, pacePart, pitsPart, tyresPart } from './sections.js';
import { fallingTimes, longPart, qualiPart, readSession, runsPart, sessionEvents, sessionMoment, sessionStrip, sessionTower } from './session.js';
import { sayCause } from './messages.js';
import texts from './texts.js';

const FIRST_OPENF1 = 2023;
const ADDRESS_PAUSE = 300; // browsers refuse an address that changes on every move

async function mount(root, ctx) {
  const { t, lang, data } = ctx;
  await useStyle(new URL('./race.css', import.meta.url));
  let turn = 0;
  let view = null; // what is shown: { key, page, parts to clean up }
  let gone = false;
  const day = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const shell = h('div', { class: 'race' });
  root.append(shell);

  /** The newest race that came with the app. */
  async function newest() {
    const { years } = await data.calendar();
    const all = Object.values(years).flat().flatMap((meeting) => meeting.sessions.map((session) => ({ ...session, date: meeting.date })));
    const ready = all.filter((session) => session.bundled && session.type === 'R').sort((a, b) => a.date.localeCompare(b.date));
    return ready.at(-1)?.key ?? null;
  }

  function clean() {
    view?.stop.abort();
    view?.transport?.destroy();
    view?.page?.destroy();
    view?.radio?.stop();
    clearTimeout(view?.timer);
    view = null;
  }

  async function open() {
    turn += 1;
    const mine = turn;
    clean();
    const own = { key: null, stop: new AbortController(), page: null, transport: null, radio: null, timer: 0 };
    view = own;
    const key = ctx.params.s || await newest();
    if (mine !== turn || gone) return;
    own.key = key;
    if (!key) throw new Error('no race in data/calendar.json');
    const head = h('header', { class: 'race-head' });
    const body = h('div', { class: 'race-body' });
    shell.replaceChildren(head, body);
    const place = await data.find(key).catch((error) => { console.warn(error); return null; });
    if (mine !== turn || gone) return;
    if (!place) { body.replaceChildren(h('div', { class: 'problem' }, h('p', null, t(texts.noSuch)), h('a', { class: 'button', href: ctx.link('library') }, t(texts.toLibrary)))); return; }
    drawHead(head, place, null);
    let timing;
    try {
      timing = await openSession(ctx, key, body, { signal: own.stop.signal });
    } catch (error) {
      if (error?.name === 'AbortError' || mine !== turn) return;
      throw error;
    }
    if (mine !== turn || gone) return;
    document.title = `${timing.name} ${timing.year}, ${t(texts.types[timing.type])} – F1 Fan`;
    drawBody(own, body, head, place, timing);
  }

  // ---- Head ----------------------------------------------------------------------------

  function drawHead(head, { year, meeting, session }, story) {
    const typeName = (one) => (one.type === 'T' ? put(t(texts.testDay), { n: meeting.sessions.indexOf(one) + 1 }) : t(texts.types[one.type]));
    const step = h('div', { class: 'steps' });
    const years = h('div', { class: 'other-years' });
    head.replaceChildren(
      h('div', { class: 'head-main' },
        h('h2', { class: 'race-title' }, meeting.name, ' ', h('span', { class: 'figures' }, year)),
        h('p', { class: 'soft' }, [day.format(new Date(meeting.sessions.length > 1 && session.start ? session.start : meeting.date)), meeting.place, story?.weather].filter(Boolean).join(' · '))),
      step,
      meeting.sessions.length > 1 ? h('nav', { class: 'group session-tabs', 'aria-label': t(texts.sessions) }, meeting.sessions.map((one) => h('a', {
        class: 'button', href: ctx.link('race', { s: one.key }), 'aria-current': one.key === session.key ? 'page' : null, title: typeName(one),
      }, one.type === 'T' ? `${t(texts.testShort)}${meeting.sessions.indexOf(one) + 1}` : t(texts.tabs[one.type])))) : '',
      h('div', { class: 'head-links' }, years,
        ['R', 'S'].includes(session.type) && meeting.round !== null && h('a', { href: ctx.link('season', { y: year }) }, put(t(texts.seasonOf), { y: year })),
        h('a', { href: ctx.link('facts', { s: session.key }) }, t(texts.facts))),
      story?.words ? h('p', { class: 'story' }, story.words) : '');
    drawSteps(step, year, meeting, session).catch(console.warn);
    drawYears(years, year, meeting, session).catch(console.warn);
  }

  /** The Grand Prix before and after, in the same season. */
  async function drawSteps(box, year, meeting, session) {
    const listed = (await data.calendar().catch(() => null))?.years[year];
    const meetings = (listed ?? await data.year(year)).filter((one) => one.sessions.length);
    const at = meetings.findIndex((one) => one.sessions.some((other) => other.key === session.key));
    const link = (other, sign, words) => {
      if (!other) return h('span', { class: 'button is-off', 'aria-hidden': 'true' }, sign);
      const twin = other.sessions.find((one) => one.type === session.type) || other.sessions.at(-1);
      return h('a', { class: 'button', href: ctx.link('race', { s: twin.key }), title: other.name, 'aria-label': put(t(words), { name: other.name }) }, sign);
    };
    if (at >= 0) box.replaceChildren(link(meetings[at - 1], '‹', texts.before), link(meetings[at + 1], '›', texts.after));
  }

  /** The same track in other years: choose one, then open it or compare with it. */
  async function drawYears(box, year, meeting, session) {
    const track = trackId(meeting.circuit);
    const listed = (await data.calendar().catch(() => null))?.years ?? {};
    const options = new Map();
    const add = (y, key, name) => { if (y !== year && !options.has(y)) options.set(y, { key, name }); };
    for (const [y, meetings] of Object.entries(listed)) {
      const same = meetings.filter((one) => one.round !== null && trackId(one.circuit) === track && one.sessions.some((other) => other.type === session.type));
      const twin = same.find((one) => one.name === meeting.name) || same[0];
      if (twin) add(Number(y), twin.sessions.find((one) => one.type === session.type).key, twin.name);
    }
    const history = session.type === 'T' ? null : await data.history().catch(() => null);
    for (const race of history?.races ?? []) {
      // Between the old results and the calendar of the app the key has to be asked for, on demand.
      if (race.c === track && race.y < FIRST_OPENF1 && session.type === 'R') add(race.y, raceKey(race.y, race.r), race.name);
      else if (race.c === track && race.y >= FIRST_OPENF1 && !listed[race.y] && !['S', 'SQ'].includes(session.type)) add(race.y, null, race.name);
    }
    if (!options.size) return;
    const list = [...options].sort((a, b) => b[0] - a[0]);
    const first = list.find(([y]) => y < year) || list.at(-1);
    const states = await Promise.all(list.map(([, one]) => (one.key ? data.state(one.key).catch(() => 'absent') : 'absent')));
    const select = h('select', { 'aria-label': t(texts.otherYears) }, list.map(([y, one], k) => h('option', { value: y, selected: y === first[0] }, `${y}${one.name === meeting.name ? '' : `, ${one.name}`}${states[k] === 'absent' ? ` (${t(texts.toLoad)})` : ''}`)));
    const note = h('span', { class: 'soft', role: 'status' });
    const go = async (page) => {
      const y = Number(select.value);
      const one = options.get(y);
      if (!one.key) {
        note.textContent = t(texts.searching);
        const same = (await data.year(y).catch(() => [])).find((other) => trackId(other.circuit) === track && other.sessions.some((entry) => entry.type === session.type));
        one.key = same?.sessions.find((entry) => entry.type === session.type).key ?? null;
        note.textContent = one.key ? '' : t(texts.notFound);
      }
      if (one.key) location.hash = page === 'race' ? ctx.link('race', { s: one.key }) : ctx.link('compare', { a: one.key, b: session.key });
    };
    box.replaceChildren(h('span', { class: 'soft' }, t(texts.sameTrack)), select,
      h('button', { type: 'button', class: 'plain', onclick: () => go('race') }, t(texts.open)),
      h('button', { type: 'button', class: 'plain', onclick: () => go('compare') }, t(texts.compare)), note);
  }

  // ---- Body ----------------------------------------------------------------------------

  /** Chosen drivers live in the address by their letters, which stay when the numbers change. */
  const readChosen = (timing) => {
    if (ctx.params.d === undefined) return null;
    const codes = ctx.params.d.split(',');
    return codes.map((code) => timing.drivers.findIndex((driver) => driver.code === code)).filter((i) => i >= 0).slice(0, MOST);
  };

  function drawBody(own, body, head, place, timing) {
    const racing = isRace(timing);
    const race = racing ? makeRace(timing) : null;
    const session = racing ? null : readSession(timing);
    const hasLaps = racing ? race.has.has('laps') || race.has.has('positions') : session.laps.length > 0;
    const range = racing ? { from: race.grid.length ? 0 : 1, to: Math.max(1, race.laps), step: 1 } : { from: 0, to: Math.max(10, session.end), step: 10 };
    const cursorOf = () => numberParam(ctx.params.l, range.from, range.to) ?? range.to;
    const address = () => {
      clearTimeout(own.timer);
      own.timer = setTimeout(() => {
        if (view !== own) return;
        const { page } = own;
        ctx.setParams({ s: timing.key, l: page.cursor === range.to ? null : page.cursor, d: [...page.chosen].map((i) => timing.drivers[i].code).join(',') || '-' });
      }, ADDRESS_PAUSE);
    };
    const podium = timing.drivers.map((driver, i) => i).slice(0, 3);
    const page = makePage(ctx, timing, { ...range, cursor: cursorOf(), chosen: readChosen(timing) ?? podium, onChange: address });
    own.page = page;
    page.root = body;
    own.sync = () => {
      page.setCursor(cursorOf(), { address: false });
      const wanted = readChosen(timing);
      if (wanted && wanted.join() !== [...page.chosen].join()) { page.chosen = new Set(wanted); page.drawChosen(); }
    };
    const radio = makeRadio(page);
    own.radio = radio;
    drawHead(head, place, racing ? { words: storyOf(race), weather: weatherWords(timing, leaderEnd(race, race.laps)) } : { words: null, weather: weatherWords(timing, session.end) });

    const parts = [];
    if (hasLaps) {
      own.transport = racing
        ? makeTransport(page, { strip: raceStrip(page, race), say: raceMoment(page, race), beat: 700, by: 1, label: t(texts.cursorLap), tail: (n) => duelTail(page, race, n) })
        : makeTransport(page, { strip: sessionStrip(page, session), say: sessionMoment(page, session), beat: 250, by: 30, label: t(texts.cursorTime) });
      parts.push(own.transport.root, racing
        ? h('div', { class: 'stage' }, raceTower(page, race), h('div', { class: 'stage-main' }, raceLines(page, race), raceEvents(page, race, radio.button)))
        : h('div', { class: 'stage' }, sessionTower(page, session), h('div', { class: 'stage-main' }, fallingTimes(page, session), sessionEvents(page, session))));
    }
    if (racing) {
      parts.push(tyresPart(page, race), pitsPart(page, race), pacePart(page, race), battlesPart(page, race), wallPart(page, radio), bestsPart(page), champPart(page, race), resultPart(page, race, !hasLaps));
    } else {
      parts.push(qualiPart(page), longPart(page, session), runsPart(page, session), wallPart(page, radio), bestsPart(page));
      if (!hasLaps && !parts.some(Boolean)) parts.push(h('p', { class: 'notice' }, t(texts.nothingKnown)));
    }
    const shown = parts.filter(Boolean);
    const links = shown.filter((part) => part.id).map((part) => h('button', { type: 'button', class: 'plain', onclick: () => part.scrollIntoView({ behavior: 'smooth' }) }, t(texts.jump[part.id.replace('race-', '')])));
    if (links.length > 1) shown.splice(hasLaps ? 2 : 0, 0, h('nav', { class: 'jump', 'aria-label': t(texts.onThisPage) }, links));
    if (timing.source !== 'openf1') shown.push(h('p', { class: 'note' }, t(hasLaps ? texts.oldRace : texts.veryOldRace)));
    if (timing.filled) shown.push(h('p', { class: 'note' }, filledWords(timing.filled)));
    body.replaceChildren(...shown);
  }

  const filledWords = (filled) => put(t(texts.filled), {
    list: Object.entries(filled).filter(([, n]) => n).map(([what, n]) => put(t(texts.filledWith[what]), { n })).join(', '),
  });

  function duelTail(page, race, n) {
    const [a, b] = [...page.chosen];
    if (b === undefined || n === 0) return null;
    const href = duelLink(page, { i: a, n }, { i: b, n });
    return href && h('a', { href }, put(t(texts.duelLap), { n, a: page.code(a), b: page.code(b) }));
  }

  function weatherWords(timing, end) {
    const weather = weatherSummary(timing, end);
    if (!weather) return null;
    // A broken sensor leaves no value at all (São Paulo 2026).
    return [
      weather.rain > 0.5 ? t(texts.rainMost) : weather.rain > 0 ? t(texts.rainSome) : t(texts.dry),
      weather.air !== null && put(t(texts.airNow), { n: fixed(weather.air) }), weather.track !== null && put(t(texts.trackNow), { n: fixed(weather.track) }),
    ].filter(Boolean).join(', ');
  }

  /** The race in two or three sentences. */
  function storyOf(race) {
    const facts = summary(race);
    if (facts.winner < 0) return null;
    const { drivers } = race;
    const winner = drivers[facts.winner];
    const second = drivers.find((driver) => driver.pos === 2);
    const third = drivers.find((driver) => driver.pos === 3);
    const margin = typeof facts.margin === 'number' ? `${fixed(facts.margin, 3)} s` : facts.margin ? String(facts.margin).replace(/ LAPS?/, t(texts.lapsShort)) : null;
    const from = facts.grid === null ? '' : facts.grid === 0 ? t(texts.wonFromPits) : facts.grid === 1 ? t(texts.wonFromPole) : put(t(texts.wonFrom), { n: facts.grid });
    const count = (n, words) => (n ? put(t(n === 1 ? words.one : words.many), { n }) : null);
    const list = [
      count(facts.sc, texts.countSc), count(facts.vsc, texts.countVsc), count(facts.red, texts.countRed),
      race.has.has('positions') && facts.leaders > 1 ? put(t(texts.countLeaders), { n: facts.leaders }) : null,
      race.has.has('overtakes') ? count(facts.passes, texts.countPasses) : null, count(facts.out, texts.countOut),
    ].filter(Boolean);
    return [
      put(t(texts.won), { name: winner.name, from }), second && margin ? put(t(texts.ahead), { n: margin, name: second.name }) : '', third ? put(t(texts.third), { name: third.name }) : '', '.',
      list.length ? ` ${list.join(', ').replace(/^./, (letter) => letter.toUpperCase())}.` : '',
    ].join('');
  }

  function resultPart(page, race, open) {
    const { drivers } = race;
    const points = drivers.some((driver) => driver.points);
    const why = (driver) => (driver.status === 'dns' ? t(texts.dns) : driver.status === 'dsq' ? t(texts.dsq) : driver.status === 'dnf' ? sayCause(driver.reason, ctx.lang) ?? t(texts.gaveUp) : null);
    const time = (driver) => why(driver) ?? (driver.pos === 1 ? clock(driver.time) : typeof driver.gap === 'number' ? `+${driver.gap >= 60 ? lapTime(driver.gap) : fixed(driver.gap, 3)}` : String(driver.gap ?? '–').replace(/ LAPS?/, t(texts.lapsShort)));
    const table = folded(t(texts.showTable), ['', t(texts.driver), t(texts.team), t(texts.gridHead), t(texts.laps), t(texts.timeHead), ...(points ? [t(texts.points)] : [])],
      drivers.map((driver, i) => [driver.pos ?? '–', page.who(i, true), driver.team, driver.grid === 0 ? t(texts.pitLane) : driver.grid ?? '–', driver.done, time(driver), ...(points ? [driver.points || ''] : [])]));
    table.open = open;
    return section('result', t(texts.resultTitle), null, table);
  }

  await open();
  return {
    update() {
      const key = ctx.params.s;
      if (view && (key === view.key || (!key && !view.key))) view.sync?.();
      else open().catch((error) => { console.error(error); shell.replaceChildren(h('p', { class: 'problem', role: 'alert' }, t(texts.broken))); });
    },
    unmount() {
      gone = true;
      clean();
    },
  };
}

export default { id: 'race', title: texts.title, intro: texts.intro, mount };
