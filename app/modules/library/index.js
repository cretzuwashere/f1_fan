// Sessions: every season since 1950, what is ready to open and what can be loaded.
import { h, setText, useStyle } from '../../core/dom.js';
import { NONE, put } from '../../core/format.js';
import { endOf, raceKey, trackId } from '../../core/data.js';
import { count, itemsOf, lastHeld, racesAt, search, size, twin, weekendOf } from './model.js';
import texts from './texts.js';

const SHORT_LIST = 12;
const FOUND = 6;
const FIRST_OPENF1 = 2023;

/** Like replaceChildren, but leaves out what is not there. */
const fill = (box, ...children) => box.replaceChildren(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));

async function mount(root, ctx) {
  const { t, lang, data } = ctx;
  const jobs = data.jobs;
  const [history] = await Promise.all([
    data.history().catch(() => null), useStyle(new URL('./library.css', import.meta.url)),
  ]);
  const years = data.years();
  const say = (n, words) => count(lang, n, texts[words]);
  const nameOf = (id) => history?.drivers[id] ?? id;

  let y = years.at(-1);
  let meetings = [];
  let chosen = null; // a weekend of `meetings`
  let states = new Map(); // key -> bundled, saved, absent
  let filter = null; // { track } or { name }: races through the years instead of one season
  let allYears = false;
  let turn = 0; // choices that were overtaken by the next one draw nothing
  let gone = false;
  let chips = new Map(); // key -> chip in the season list
  let words = '';

  // ---- Words ---------------------------------------------------------------------------

  const day = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const moment = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  function typeName(meeting, session) {
    if (session.type !== 'T') return t(texts.types[session.type]);
    return put(t(texts.day), { n: meeting.sessions.indexOf(session) + 1 });
  }
  const typeShort = (meeting, session) => (session.type === 'T'
    ? put(t(texts.dayShort), { n: meeting.sessions.indexOf(session) + 1 }) : session.type);

  function duration(ms) {
    const minutes = Math.round(ms / 60000);
    if (minutes < 1) return t(texts.minute);
    return minutes < 90 ? put(t(texts.minutes), { n: minutes }) : put(t(texts.hours), { n: (minutes / 60).toFixed(1).replace('.0', '') });
  }

  function stateOf(session) {
    const status = jobs.status();
    if (status.now?.keys.includes(session.key)) return 'loading';
    const known = states.get(session.key) ?? 'absent';
    if (known !== 'absent') return known;
    if (status.running && status.waiting.has(session.key)) return 'waiting';
    if (endOf(session) > Date.now()) return 'future';
    return status.missing.some((item) => item.key === session.key) ? 'missing' : 'absent';
  }
  const isReady = (state) => state === 'bundled' || state === 'saved';
  const canLoad = (session) => ['absent', 'missing'].includes(stateOf(session));

  // ---- Page ----------------------------------------------------------------------------

  const field = h('input', {
    type: 'search', id: 'library-search', autocomplete: 'off', placeholder: t(texts.searchHint),
    oninput: () => { words = field.value; drawFound(); },
    onkeydown: (event) => { if (event.key === 'Escape' && field.value) { event.preventDefault(); clearSearch(); } },
  });
  const found = h('div', { class: 'found' });
  const matrix = h('div', { class: 'years', role: 'group', 'aria-label': t(texts.seasons), onkeydown: moveYear });
  const here = h('section', { class: 'here', 'aria-label': t(texts.here) });
  const strip = h('section', { class: 'job' });
  const live = h('p', { class: 'hidden', role: 'status' });
  const season = h('section', { class: 'season' });
  const detail = h('section', { class: 'weekend' });

  root.append(h('div', { class: 'library' },
    h('div', { class: 'side' },
      h('div', { class: 'find' }, h('label', { for: 'library-search' }, t(texts.search)), field, found),
      matrix, here,
      history && h('p', { class: 'small' }, t(texts.sources), h('a', { href: 'https://github.com/jolpica/jolpica-f1', rel: 'noopener' }, 'Jolpica'), ', ',
        h('a', { href: 'https://creativecommons.org/licenses/by-nc-sa/4.0/', rel: 'noopener license' }, 'CC BY-NC-SA 4.0'), '.')),
    h('div', { class: 'main' }, live, h('div', { class: 'columns' }, season, detail), strip)));

  // ---- Search --------------------------------------------------------------------------

  function clearSearch() {
    field.value = '';
    words = '';
    drawFound();
  }

  function drawFound() {
    const result = history && search(history, words);
    if (!result) { found.replaceChildren(); return; }
    const list = (title, rows, draw) => rows.length > 0 && [
      h('h3', null, t(title)),
      h('ul', null, rows.slice(0, FOUND).map((row) => h('li', null, draw(row))),
        rows.length > FOUND && h('li', { class: 'small' }, put(t(texts.moreFound), { n: rows.length - FOUND }))),
    ];
    const group = (row, params) => h('a', { href: ctx.link('library', { y: row.races.some((race) => race.y === y) ? y : row.to, ...params }) }, row.name,
      h('small', null, `${say(row.races.length, 'raceWords')}, ${row.from === row.to ? row.from : `${row.from}–${row.to}`}`));
    const parts = [
      list(texts.tracks, result.tracks, (row) => group(row, { track: row.id })),
      list(texts.names, result.names, (row) => group(row, { gp: row.name })),
      result.year && years.includes(result.year)
        ? h('ul', null, h('li', null, h('a', { href: ctx.link('library', { y: result.year }) }, String(result.year))))
        : list(texts.races, result.races, (race) => h('a', { href: hrefOf(race) }, `${race.name} ${race.y}`, h('small', null, trackName(race.c)))),
    ].filter(Boolean);
    fill(found, parts.length ? parts : h('p', { class: 'small' }, t(texts.nothing)));
  }

  const trackName = (id) => history?.circuits?.[id]?.[0] ?? id;
  /** Before 2023 the key of a race follows from its round; after that the track finds the weekend. */
  const hrefOf = (race, more) => ctx.link('library', { y: race.y, ...(race.y < FIRST_OPENF1 ? { s: raceKey(race.y, race.r) } : { at: race.c }), ...more });

  // ---- Seasons -------------------------------------------------------------------------

  let withSessions = new Set();

  async function markYears() {
    const listed = await data.calendar().catch(() => null);
    const marked = new Set(Object.entries(listed?.years ?? {})
      .filter(([, list]) => list.some((meeting) => meeting.sessions.some((session) => session.bundled))).map(([year]) => Number(year)));
    for (const { id } of await data.saved()) {
      const old = /^h(\d{4})-/.exec(id);
      marked.add(old ? Number(old[1]) : (await data.find(id).catch(() => null))?.year);
    }
    if (gone) return;
    withSessions = marked;
    drawYears();
  }

  function drawYears() {
    const focused = matrix.contains(document.activeElement);
    const decades = [...new Set(years.map((year) => Math.floor(year / 10)))];
    fill(matrix, ...decades.map((decade) => h('div', null,
      h('span', { 'aria-hidden': 'true' }, `${decade}0`),
      Array.from({ length: 10 }, (_, i) => decade * 10 + i).map((year) => (years.includes(year) ? h('button', {
        type: 'button', class: withSessions.has(year) ? 'has-ready' : null, 'data-year': year,
        // One stop for the Tab key; the arrows do the rest.
        tabindex: year === y ? '0' : '-1', 'aria-current': year === y ? 'true' : null,
        'aria-label': withSessions.has(year) ? `${year}, ${t(texts.hasReady)}` : String(year),
        onclick: () => go({ y: year }),
      }, String(year).slice(2)) : h('i'))))));
    if (focused) matrix.querySelector('[aria-current]')?.focus({ preventScroll: true });
  }

  function moveYear(event) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -10, ArrowDown: 10 }[event.key];
    const from = Number(event.target.dataset?.year);
    if (!step || !from) return;
    event.preventDefault();
    matrix.querySelector(`[data-year="${from + step}"]`)?.focus();
  }

  // ---- One season ----------------------------------------------------------------------

  function chip(meeting, session) {
    const box = h('span', { class: 'chip-box' });
    chips.set(session.key, { box, meeting, session, state: null });
    return box;
  }

  /** Draws a chip again only when it changed, so the focus stays where it is. */
  function paintChip(entry) {
    const state = stateOf(entry.session);
    const { box, meeting, session } = entry;
    if (state === 'loading') {
      const progress = jobs.status().now?.progress;
      box.style.setProperty('--part', progress?.total ? progress.done / progress.total : 0);
    }
    if (state === entry.state) return;
    entry.state = state;
    const focused = box.contains(document.activeElement);
    const name = typeName(meeting, session);
    const text = typeShort(meeting, session);
    const label = (words, more) => put(t(words), { session: `${name}, ${meeting.name}`, state: t(texts.states[state]), ...more });
    const look = { class: `slot is-${state}`, title: `${name}: ${t(texts.states[state])}` };
    const node = isReady(state)
      ? h('a', { ...look, href: ctx.link('race', { s: session.key }), 'aria-label': label(texts.chipOpen) }, text)
      : h('button', {
        ...look, type: 'button', 'aria-disabled': ['absent', 'missing'].includes(state) ? null : 'true',
        'aria-label': label(['absent', 'missing'].includes(state) ? texts.chipLoad : texts.chipOther),
        onclick: () => canLoad(session) && loadOne(meeting, session),
      }, text);
    fill(box, node);
    if (focused) node.focus({ preventScroll: true });
  }

  /** Loading a weekend at once pays from two sessions on. */
  const worthAll = (meeting) => meeting.sessions.filter(canLoad).length > 1;
  const loadOne = (meeting, session) => jobs.add(itemsOf(y, meeting, (other) => other === session), { first: true });
  const loadWeekend = (meeting) => jobs.add(itemsOf(y, meeting, canLoad), { first: true });
  const loadSeason = () => jobs.add(meetings.flatMap((meeting) => itemsOf(y, meeting, canLoad)));

  const heading = h('h2', { class: 'season-title' });
  const champion = h('p', { class: 'soft' });
  const readyLine = h('p', { class: 'soft' });
  const seasonButton = h('button', { type: 'button', class: 'button', onclick: loadSeason });
  const seasonCost = h('span', { class: 'small' });
  const weekendButtons = new Map(); // meeting -> button
  let weekends = null;

  function drawSeason() {
    chips = new Map();
    weekendButtons.clear();
    const best = history?.champions[y];
    setText(heading, String(y));
    setText(champion, best?.driver ? put(t(best.team ? texts.championTeam : texts.champion),
      { driver: nameOf(best.driver), team: history.teams[best.team] }) : '');
    const [first, last] = [years[0], years.at(-1)];
    const step = (by, words, sign) => h('button', { type: 'button', class: 'button step', 'aria-label': t(words), disabled: y + by < first || y + by > last, onclick: () => go({ y: y + by }) }, sign);
    fill(season, 
      h('header', null,
        h('div', { class: 'title-line' }, step(-1, texts.before, '‹'), heading, step(1, texts.after, '›'), champion),
        h('div', { class: 'load-line' }, readyLine, seasonButton, seasonCost),
        y < FIRST_OPENF1 && h('p', { class: 'small' }, t(texts.onlyRaces)),
        h('p', { class: 'legend small', 'aria-hidden': 'true' },
          [['bundled', texts.legendReady], ['saved', texts.legendSaved], ['absent', texts.legendAbsent]].map(([state, words]) =>
            h('span', null, h('i', { class: `slot is-${state}` }, 'R'), t(words))))),
      weekends = h('ol', { class: 'weekends' }, meetings.map((meeting) => {
        const button = h('button', { type: 'button', class: 'plain-load', 'aria-label': put(t(texts.loadWeekendOf), { name: meeting.name }), onclick: () => loadWeekend(meeting) }, t(texts.loadWeekend));
        weekendButtons.set(meeting, button);
        return h('li', { class: meeting === chosen ? 'is-chosen' : null },
          h('span', { class: 'figures number' }, meeting.round ?? 'T'),
          h('button', { type: 'button', class: 'pick', 'aria-current': meeting === chosen ? 'true' : null, onclick: () => go({ y, s: meeting.sessions.at(-1).key }, true) },
            h('strong', null, meeting.name.replace(/ Grand Prix$/, ' GP')), h('small', null, `${meeting.place}, ${day.format(new Date(meeting.date))}`)),
          h('span', { class: 'slots' }, meeting.sessions.map((session) => chip(meeting, session))),
          meeting.sessions.length > 1 && button);
      })));
  }

  function showSeasonNote(...content) {
    chips = new Map();
    weekendButtons.clear();
    weekends = null;
    setText(heading, String(y));
    fill(season, h('header', null, h('div', { class: 'title-line' }, heading)), h('p', { class: 'notice' }, ...content));
    detail.replaceChildren();
  }

  /** Everything that changes while sessions arrive or go. */
  function paint() {
    for (const entry of chips.values()) paintChip(entry);
    for (const [meeting, button] of weekendButtons) button.classList.toggle('is-idle', !worthAll(meeting));
    weekends?.classList.toggle('is-complete', !meetings.some(worthAll));
    const all = meetings.flatMap((meeting) => meeting.sessions);
    const ready = all.filter((session) => isReady(stateOf(session))).length;
    const open = meetings.flatMap((meeting) => itemsOf(y, meeting, canLoad));
    setText(readyLine, ready === all.length ? put(t(texts.allReady), { n: all.length }) : put(t(texts.readyOf), { n: ready, all: all.length }));
    seasonButton.style.display = open.length ? '' : 'none';
    setText(seasonButton, t(ready ? texts.loadRest : texts.loadSeason));
    setText(seasonCost, open.length ? put(t(texts.cost), { sessions: say(open.length, 'sessionWords'), time: duration(jobs.left(open)) }) : '');
    drawJob();
  }

  // ---- What is being loaded --------------------------------------------------------------

  const bar = h('progress', { max: 1, value: 0 });
  const jobText = h('p', { class: 'job-text' });
  const jobNote = h('p', { class: 'small' });
  const jobButtons = h('div', { class: 'job-buttons' });
  strip.append(jobText, bar, jobNote, jobButtons);
  let jobLook = '';
  let doneBefore = 0;

  function drawJob() {
    const status = jobs.status();
    const rest = status.waiting.size;
    const look = status.running ? 'running' : rest ? 'stopped' : status.missing.length ? 'missing' : 'none';
    strip.style.display = look === 'none' ? 'none' : '';
    if (look !== jobLook) {
      const button = (words, action) => h('button', { type: 'button', class: 'button', onclick: action }, t(words));
      const focused = jobButtons.contains(document.activeElement);
      fill(jobButtons, ...{
        running: [button(texts.stop, () => jobs.stop())],
        stopped: [button(texts.goOn, () => jobs.go()), button(texts.forget, () => jobs.clear())],
        missing: [button(texts.close, () => jobs.clear())],
        none: [],
      }[look]);
      if (focused) jobButtons.firstChild?.focus();
      if (look !== 'none' && jobLook) setText(live, look === 'running' ? t(texts.jobStart) : put(t(texts.jobStopped), { n: status.done, all: status.total }));
      jobLook = look;
    }
    if (look === 'none') return;

    const { now, progress = now?.progress, problem } = status;
    // A weekend arrives in one piece, so its share grows with the questions asked.
    const part = progress?.total ? (progress.done / progress.total) * (now.keys.length || 1) : 0;
    bar.max = status.total || 1;
    bar.value = Math.min(status.total, status.done + part);
    bar.style.display = look === 'missing' ? 'none' : '';
    const missing = status.missing.length
      ? put(t(texts.jobMissing), { list: status.missing.map((item) => `${item.name} ${item.year}, ${t(texts.types[item.type])}`).join('; ') }) : '';
    if (look === 'running') {
      const amount = `${put(t(texts.jobDone), { n: status.done, all: status.total })}, ${put(t(texts.jobLeft), { time: duration(jobs.left()) })}`;
      setText(jobText, now.name ? `${put(t(texts.jobRunning), { name: now.name, year: now.year, step: progress?.text ? t(progress.text) : '…' })} · ${amount}` : t(texts.jobStart));
      setText(jobNote, progress?.wait > 2 ? put(t(texts.jobWait), { s: progress.wait }) : [t(texts.jobStays), missing].filter(Boolean).join(' '));
      if (status.done !== doneBefore) setText(live, put(t(texts.jobDone), { n: status.done, all: status.total }));
    } else if (look === 'stopped') {
      const refused = [401, 403].includes(problem?.status);
      setText(jobText, problem ? put(t(refused ? texts.jobRefused : texts.jobProblem), { n: say(rest, 'sessionWords') })
        : put(t(texts.jobStopped), { n: status.done, all: status.total }));
      setText(jobNote, missing);
    } else {
      setText(jobText, missing);
      setText(jobNote, '');
    }
    doneBefore = status.done;
  }

  // ---- One weekend ---------------------------------------------------------------------

  let detailTurn = 0;

  async function drawDetail() {
    detailTurn += 1;
    const mine = detailTurn;
    const meeting = chosen;
    if (!meeting) { detail.replaceChildren(); return; }
    const year = y;
    const race = history?.races.find((row) => row.y === year && row.c === trackId(meeting.circuit) && (row.r === meeting.round || year >= FIRST_OPENF1));
    const others = h('div', { class: 'through' });
    const sizes = new Map((await data.saved()).map((row) => [row.id, row.size]));
    if (mine !== detailTurn || gone) return;

    const rows = meeting.sessions.map((session) => sessionRow(meeting, session, year, sizes));
    const focus = detail.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    fill(detail, 
      h('h2', { class: 'weekend-title', tabindex: '-1' }, `${meeting.name} ${year}`),
      h('p', { class: 'soft' }, [meeting.round && put(t(texts.round), { n: meeting.round }), meeting.place, meeting.country].filter(Boolean).join(', ')),
      race && meeting.round !== null && h('p', null, storyOf(race)),
      h('table', { class: 'sessions' }, h('tbody', null, rows.map((row) => row.node))),
      others);
    if (focus) detail.querySelector(`[data-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    drawThrough(others, meeting, year);
    for (const row of rows) row.findOthers(() => mine === detailTurn && !gone);
  }

  function storyOf(race) {
    const values = { driver: nameOf(race.win), other: nameOf(race.shared), team: history.teams[race.team], grid: race.grid };
    const won = race.shared ? texts.wonShared : race.grid ? texts.won : texts.wonPit;
    return [put(t(won), values), race.pole && put(t(texts.pole), { driver: nameOf(race.pole) })].filter(Boolean).join(' ');
  }

  function sessionRow(meeting, session, year, sizes) {
    const state = stateOf(session);
    const name = typeName(meeting, session);
    const full = `${name}, ${meeting.name} ${year}`;
    // Old races have a day without an hour.
    const when = session.start.length > 10 ? moment.format(new Date(session.start)) : day.format(new Date(session.start));
    const compare = h('span', { class: 'compare' });
    const action = isReady(state)
      ? h('a', { class: 'button', href: ctx.link('race', { s: session.key }), 'data-focus': `act-${session.key}`, 'aria-label': put(t(texts.openThis), { session: full }) }, t(texts.open))
      : canLoad(session)
        ? h('button', { type: 'button', class: 'button', 'data-focus': `act-${session.key}`, 'aria-label': put(t(texts.loadThis), { session: full }), onclick: () => loadOne(meeting, session) }, t(texts.load))
        : null;
    const node = h('tr', null,
      h('th', { scope: 'row' }, name, h('small', null, when)),
      h('td', { class: 'soft' }, t(texts.states[state]), sizes.has(session.key) && h('small', null, size(sizes.get(session.key)),
        ' ', h('button', { type: 'button', class: 'plain', 'aria-label': put(t(texts.removeThis), { session: full }), onclick: () => data.remove(session.key) }, t(texts.remove)))),
      h('td', null, action),
      h('td', null, compare));

    async function findOthers(current) {
      if (state === 'future') return;
      // One year may have to be asked for while the other is known; each shows as soon as it can.
      const boxes = [h('span'), h('span')];
      await Promise.all([-1, 1].map(async (step, i) => {
        const other = await neighbour(meeting, session, year, step);
        if (!other || !current()) return;
        const own = { key: session.key, year };
        boxes[i].replaceChildren(compareLink(...(step < 0 ? [other, own] : [own, other]), other, name));
        compare.replaceChildren(h('small', null, t(texts.compareWith)), ...boxes);
      }));
    }
    return { node, findOthers };
  }

  /** The nearest year, back or ahead, that has the same session on the same track. */
  async function neighbour(meeting, session, year, step) {
    if (session.type === 'T') return null;
    const track = trackId(meeting.circuit);
    for (let other = year + step; other >= years[0] && other <= years.at(-1); other += step) {
      if (other < FIRST_OPENF1) {
        if (session.type !== 'R') return null;
        const near = racesAt(history ?? { races: [] }, track).filter((race) => race.y === other);
        const race = near.find((one) => one.name === meeting.name) || near[0];
        if (race) return { key: raceKey(race.y, race.r), year: other };
        continue;
      }
      const found = twin(await data.year(other).catch(() => []), meeting, session.type);
      if (found && endOf(found) < Date.now()) return { key: found.key, year: other };
    }
    return null;
  }

  /** A link when both are here, else a button that gets what is missing and then goes there. */
  function compareLink(a, b, other, name) {
    const label = put(t(texts.compareThis), { session: name, a: a.year, b: b.year });
    const box = h('span');
    const target = ctx.link('compare', { a: a.key, b: b.key });
    Promise.all([data.state(a.key), data.state(b.key)]).then((both) => {
      const absent = [a, b].filter((_, i) => both[i] === 'absent');
      fill(box, absent.length
        ? h('button', { type: 'button', class: 'plain', title: put(t(texts.compareLoad), { year: other.year }), 'aria-label': `${label}. ${put(t(texts.compareLoad), { year: other.year })}`, onclick: (event) => loadThenGo(event.currentTarget, absent, target) }, String(other.year), h('span', { class: 'down', 'aria-hidden': 'true' }, '↓'))
        : h('a', { href: target, 'aria-label': label }, String(other.year)));
    });
    return box;
  }

  async function loadThenGo(button, absent, target) {
    const control = new AbortController();
    leaving.add(control);
    button.disabled = true;
    const before = turn;
    try {
      for (const [i, { key }] of absent.entries()) {
        const total = absent.length;
        await data.load(key, {
          signal: control.signal,
          onProgress: ({ done, total: steps, wait }) => setText(button, wait > 2 ? put(t(texts.comparingWait), { s: wait })
            : put(t(texts.comparing), { n: i * steps + done, all: total * steps })),
        });
      }
      // Somebody who looked at another weekend meanwhile is not pulled away from it.
      if (!gone && before === turn) location.hash = target;
    } catch (error) {
      if (gone || error?.name === 'AbortError') return;
      console.warn(error);
      button.disabled = false;
      setText(button, t(error.status === 404 ? texts.failedNothing : texts.failed));
    } finally {
      leaving.delete(control);
    }
  }
  const leaving = new Set(); // loads that only this page wants

  // ---- One track through the years --------------------------------------------------------

  function drawThrough(box, meeting, year) {
    if (!history) return;
    const track = filter?.track ?? trackId(meeting.circuit);
    const races = filter?.gp
      ? history.races.filter((race) => race.name === filter.gp).sort((p, q) => q.y - p.y)
      : racesAt(history, track);
    if (!races.length) return;
    const shown = allYears ? races : races.slice(0, SHORT_LIST);
    const own = meeting.round !== null && meeting.sessions.find((session) => session.type === 'R');
    const total = say(races.length, 'raceWords');
    fill(box, 
      h('h2', null, t(texts.years)),
      h('p', { class: 'soft' }, filter?.gp ? put(t(texts.nameYears), { name: filter.gp, races: total }) : put(t(texts.yearsOf), { track: trackName(track), races: total })),
      h('table', { class: 'years-table' },
        h('thead', null, h('tr', null, [texts.year, filter?.gp ? texts.track : null, texts.winner, texts.poleShort].filter(Boolean).map((words) => h('th', { scope: 'col' }, t(words))),
          own && h('th', { scope: 'col' }, h('span', { class: 'hidden' }, t(texts.compare))))),
        h('tbody', null, shown.map((race) => {
          const same = race.y === year && (year >= FIRST_OPENF1 || race.r === meeting.round);
          return h('tr', { class: same ? 'is-chosen' : null },
            h('th', { scope: 'row' }, h('a', { href: hrefOf(race, filter), 'aria-current': same ? 'true' : null }, String(race.y))),
            filter?.gp && h('td', null, trackName(race.c)),
            h('td', null, nameOf(race.win), race.shared && `, ${nameOf(race.shared)}`),
            h('td', { class: 'soft' }, race.pole ? nameOf(race.pole) : NONE),
            own && h('td', null, !same && h('button', { type: 'button', class: 'plain', 'aria-label': put(t(texts.compareThis), { session: t(texts.types.R), a: Math.min(race.y, year), b: Math.max(race.y, year) }), onclick: (event) => compareRace(event.currentTarget, race, { key: own.key, year }) }, t(texts.compare))));
        }))),
      races.length > shown.length && h('button', { type: 'button', class: 'button', onclick: () => { allYears = true; drawThrough(box, meeting, year); } }, put(t(texts.showAll), { n: races.length })));
  }

  async function compareRace(button, race, own) {
    button.disabled = true;
    try {
      const other = race.y < FIRST_OPENF1 ? raceKey(race.y, race.r)
        : weekendOf(await data.year(race.y), { track: race.c })?.sessions.find((session) => session.type === 'R')?.key;
      if (!other) { setText(button, t(texts.failedNothing)); return; }
      const [a, b] = race.y <= own.year ? [other, own.key] : [own.key, other];
      const both = await Promise.all([a, b].map(async (key) => ({ key, state: await data.state(key) })));
      await loadThenGo(button, both.filter((one) => one.state === 'absent'), ctx.link('compare', { a, b }));
    } catch (error) {
      console.warn(error);
      setText(button, t(texts.failed));
      button.disabled = false;
    }
  }

  // ---- On this device --------------------------------------------------------------------

  let hereOpen = false;
  let sure = false;

  async function drawHere() {
    const [saved, laps] = await Promise.all([data.saved(), data.savedLaps()]);
    const places = await Promise.all(saved.map((row) => data.find(row.id).catch(() => null)));
    if (gone) return;
    const focused = here.contains(document.activeElement);
    const rows = saved.map((row, i) => ({ ...row, place: places[i] })).sort((p, q) => q.saved - p.saved);
    const label = ({ id, place }) => (place ? `${place.meeting.name} ${place.year}, ${typeName(place.meeting, place.session)}` : id);
    fill(here, 
      h('h2', null, t(texts.here)),
      rows.length ? h('details', { open: hereOpen, ontoggle: (event) => { hereOpen = event.currentTarget.open; } },
        h('summary', null, put(t(texts.hereSum), { sessions: say(rows.length, 'sessionWords'), size: size(rows.reduce((sum, row) => sum + row.size, 0)) })),
        h('ul', null, rows.map((row) => h('li', null,
          h('a', { href: ctx.link('race', { s: row.id }) }, label(row)), h('small', null, size(row.size), ' ',
            h('button', { type: 'button', class: 'plain', 'aria-label': put(t(texts.removeThis), { session: label(row) }), onclick: () => data.remove(row.id) }, t(texts.remove)))))),
        h('button', { type: 'button', class: 'button', onclick: async (event) => {
          if (!sure) { sure = true; setText(event.currentTarget, t(texts.removeSure)); return; }
          sure = false;
          for (const row of rows) await data.remove(row.id);
        } }, t(sure ? texts.removeSure : texts.removeAll)))
        : !laps.count && h('p', { class: 'small' }, t(texts.hereNone)),
      laps.count > 0 && h('p', null, put(t(texts.hereSum), { sessions: say(laps.count, 'lapWords'), size: size(laps.size) }), ' ',
        h('button', { type: 'button', class: 'plain', 'aria-label': t(texts.removeLaps), onclick: () => data.removeLaps() }, t(texts.remove))),
      rows.some((row) => !row.lasting) && h('p', { class: 'small' }, t(texts.hereMemory)));
    if (focused) here.querySelector('summary')?.focus({ preventScroll: true });
  }

  // ---- Choices -------------------------------------------------------------------------

  /** `move` brings the weekend into view where it stands below the list. */
  function go(patch, move = false) {
    ctx.setParams({ y: null, s: null, at: null, track: null, gp: null, ...patch });
    read(ctx.params, move);
  }

  async function refreshStates() {
    const keys = meetings.flatMap((meeting) => meeting.sessions.map((session) => session.key));
    const list = await Promise.all(keys.map((key) => data.state(key)));
    return new Map(keys.map((key, i) => [key, list[i]]));
  }

  async function read(params, move = false) {
    turn += 1;
    const mine = turn;
    const asked = Number(params.y);
    let next = years.includes(asked) ? asked : null;
    if (!next && params.s) next = (await data.find(params.s).catch(() => null))?.year ?? null;
    if (mine !== turn || gone) return;
    const sameYear = next === y && meetings.length;
    filter = params.gp ? { gp: params.gp } : params.track ? { track: params.track } : null;
    allYears = Boolean(filter);

    if (!sameYear) {
      let list = [];
      y = next ?? years.at(-1);
      drawYears();
      showSeasonNote(put(t(texts.asking), { year: y }));
      for (;;) {
        try { list = await data.year(y); } catch (error) {
          if (mine !== turn || gone) return;
          console.warn(error);
          if (next) {
            meetings = [];
            showSeasonNote(put(t(texts.seasonFailed), { year: y }), ' ', h('button', { type: 'button', class: 'button', onclick: () => read(ctx.params) }, t(texts.retry)));
            return;
          }
        }
        if (mine !== turn || gone) return;
        // Without a wish the page opens on the newest season that has begun.
        if (next || y <= years[0] || list.some((meeting) => Date.parse(meeting.date) < Date.now())) break;
        y -= 1;
        list = [];
      }
      meetings = list;
      drawYears();
    }
    if (!meetings.length) { showSeasonNote(put(t(texts.noSeason), { year: y })); return; }
    states = await refreshStates();
    if (mine !== turn || gone) return;
    chosen = weekendOf(meetings, { s: params.s, track: params.at ?? params.track, gp: params.at ? null : params.gp }) || lastHeld(meetings, Date.now());
    const focus = season.contains(document.activeElement) ? document.activeElement.closest('li') : null;
    drawSeason();
    paint();
    if (focus) season.querySelector('.is-chosen .pick')?.focus({ preventScroll: true });
    await drawDetail();
    if (move && matchMedia('(max-width: 1180px)').matches) {
      detail.scrollIntoView({ block: 'start' });
      detail.querySelector('h2')?.focus({ preventScroll: true });
    }
  }

  // Many sessions can arrive at the same moment; one drawing for all of them is enough.
  let planned = null;
  function sessionsChanged(key) {
    if (planned) return;
    planned = setTimeout(async () => {
      planned = null;
      if (gone) return;
      if (key === null) meetings = await data.year(y).catch(() => meetings);
      states = await refreshStates();
      if (gone) return;
      if (key === null) { read(ctx.params); return; }
      paint();
      drawDetail();
      drawHere();
      markYears();
    }, 30);
  }

  let jobKeys = '';
  function jobsChanged() {
    paint();
    // The rows of the weekend change only when another group of sessions is in work.
    const keys = `${jobs.status().running} ${jobs.status().waiting.size} ${jobs.status().now?.keys}`;
    if (keys !== jobKeys) { jobKeys = keys; drawDetail(); }
  }

  const stops = [data.onChange(sessionsChanged), jobs.onChange(jobsChanged)];
  // The guesses of time and the state "not held yet" move on by themselves.
  const beat = setInterval(() => { if (!document.hidden) paint(); }, 5000);

  drawYears();
  drawJob();
  drawHere();
  markYears();
  read(ctx.params);

  return {
    update(params) { clearSearch(); read(params); },
    unmount() {
      gone = true;
      clearInterval(beat);
      clearTimeout(planned);
      for (const stop of stops) stop();
      for (const control of leaving) control.abort(new DOMException('Left', 'AbortError'));
    },
  };
}

export default {
  id: 'library',
  title: { en: 'Sessions', ro: 'Sesiuni' },
  intro: {
    en: 'Every season since 1950: open a session, or load it first.',
    ro: 'Toate sezoanele din 1950 încoace: deschide o sesiune sau încarc-o întâi.',
  },
  mount,
};
