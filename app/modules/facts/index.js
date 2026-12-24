// Fun facts: one page of surprising and true sentences about a session, a season, two sessions or
// everything since 1950. The sentences come from app/core/facts; this file finds the data and shows them.
import { endOf, trackId } from '../../core/data.js';
import { h, reducedMotion, setText, useStyle } from '../../core/dom.js';
import { compareFacts, comparable, familyOf, historyFacts, seasonFacts, sessionFacts, topics } from '../../core/facts/index.js';
import { pick } from '../../core/facts/pick.js';
import { de } from '../../core/facts/words.js';
import { put } from '../../core/format.js';
import { openSession } from '../../core/gate.js';
import { numberParam } from '../../core/route.js';
import { drawing } from './draw.js';
import { bundled, lights, makeDeck, meetingIn, newestRace, otherYears, partner, readMode, sessionIn, shareOut, twiceDrawn } from './model.js';
import texts from './texts.js';

const MODES = ['race', 'season', 'compare', 'history'];
const LISTS = { circuit: 'circuits', driver: 'drivers', team: 'teams' };
const LETTER = { circuit: 'c', driver: 'd', team: 't' };
const LIGHTS = 5;

const anyOf = (list) => list[Math.floor(Math.random() * list.length)];
const quiet = (promise) => promise.catch(() => null);

async function mount(root, ctx) {
  const { t, lang, data } = ctx;
  const [calendar, history, keypoints] = await Promise.all([
    quiet(data.calendar()), quiet(data.history()), quiet(data.keypoints()), useStyle(new URL('./facts.css', import.meta.url)),
  ]);
  const years = data.years();
  const known = topics(history);
  // Day first in English too, as in the sentences.
  const day = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  let turn = 0;
  let stop = null; // ends the waiting for a session nobody wants any more
  let here = null; // { mode, year, place }: what the other tabs start from
  let watch = null; // of the width of the cards

  const tabs = h('nav', { class: 'fx-tabs', 'aria-label': t(texts.parts) });
  const dip = h('button', { type: 'button', class: 'button fx-dip', onclick: () => roll().catch(console.error) }, t(texts.dip));
  const choice = h('div', { class: 'fx-choice' });
  const body = h('div', { class: 'fx-body' });
  root.append(h('div', { class: 'fx' }, h('header', { class: 'fx-head' }, tabs, dip), choice, body));

  const go = (params) => { location.hash = ctx.link('facts', params); };

  // ---- Names ---------------------------------------------------------------------------

  const typeName = ({ meeting, session }) => (session.type === 'T'
    ? put(t(texts.testDay), { n: meeting.sessions.indexOf(session) + 1 }) : t(texts.types[session.type]));
  const placeName = (place) => `${place.meeting.name} ${place.year}`;
  const topicName = (topic, id) => known[LISTS[topic]].find((one) => one.id === id)?.name ?? null;

  // ---- One fact ------------------------------------------------------------------------

  function gantry(fact, big = false) {
    const on = lights(fact.weight);
    return h('span', { class: `fx-lights${big ? ' is-big' : ''}`, role: 'img', 'aria-label': put(t(texts.lights), { n: on, word: t(texts.rare[on - 1]) }), title: t(texts.rare[on - 1]) },
      Array.from({ length: LIGHTS }, (_, i) => h('i', { class: i < on ? 'is-on' : null, style: { '--i': i } })));
  }

  /** Where the fact can be seen in the app. Nothing when that is the page itself. */
  function seeLink({ link }) {
    if (!link) return null;
    const { id, params } = link;
    const href = ctx.link(id, params);
    if (id === 'facts') {
      const topic = Object.keys(LETTER).find((one) => params[LETTER[one]]);
      const own = params[LETTER[topic]];
      const name = topic && topicName(topic, own);
      if (!name || (here?.topic === topic && here.id === own)) return null;
      return h('a', { href }, put(t(texts.see.facts), { name }));
    }
    const isRace = id === 'race' && (/^h/.test(params.s) || ['R', 'S'].includes(here?.types?.get(params.s) ?? 'R'));
    return h('a', { href }, put(t(texts.see[id === 'race' && !isRace ? 'session' : id] ?? texts.see.session), { y: params.y }));
  }

  function copyButton(fact, about) {
    const button = h('button', { type: 'button', class: 'fx-plain', onclick: async () => {
      const words = t(fact.text);
      const done = await copy(about && !words.includes(about) ? `${words} (${about})` : words);
      setText(button, t(done ? texts.copied : texts.notCopied));
      setTimeout(() => setText(button, t(texts.copy)), 1600);
    } }, t(texts.copy));
    return button;
  }

  const topicOf = (fact) => texts.families[familyOf(fact)];

  function card(fact, about, { label = topicOf(fact) && t(topicOf(fact)), more = null, picture = true } = {}) {
    return h('article', { class: 'fx-card' },
      h('header', null, gantry(fact), label && h('span', null, label)),
      h('p', { class: 'fx-text' }, t(fact.text)),
      fact.detail && h('p', { class: 'fx-detail' }, t(fact.detail)),
      picture && drawing(fact.draw, t),
      h('footer', null, copyButton(fact, about), more ?? seeLink(fact)));
  }

  function leadOf(fact, about, onnext) {
    const label = topicOf(fact);
    const picture = drawing(fact.draw, t);
    return h('section', { class: `fx-lead${picture ? ' has-picture' : ''}` },
      h('header', null, gantry(fact, true), label && h('span', null, t(label)),
        onnext && h('button', { type: 'button', class: 'button fx-next', onclick: onnext }, t(texts.another))),
      h('div', { class: 'fx-lead-words', 'aria-live': 'polite' },
        h('p', { class: 'fx-lead-text' }, t(fact.text)),
        fact.detail && h('p', { class: 'fx-detail' }, t(fact.detail)),
        h('footer', null, copyButton(fact, about), seeLink(fact))),
      picture);
  }

  /** Cards in as many columns as there is room for, filled evenly. `lay()` when the box is on the page. */
  function columns(cards) {
    const box = h('div', { class: 'fx-columns' });
    let count = 0;
    const lay = () => {
      const wanted = Math.max(1, Math.min(4, Math.floor((box.clientWidth + 40) / 400)));
      if (!box.clientWidth || wanted === count) return;
      count = wanted;
      box.style.setProperty('--n', count);
      const rows = Array.from({ length: count }, () => h('div'));
      box.replaceChildren(...rows);
      rows[0].append(...cards);
      const places = shareOut(cards.map((one) => one.offsetHeight + 40), count);
      cards.forEach((one, i) => rows[places[i]].append(one));
    };
    const observer = new ResizeObserver(lay);
    observer.observe(box);
    return { box, lay, stop: () => observer.disconnect(), swap: (old, fresh) => { cards[cards.indexOf(old)] = fresh; old.replaceWith(fresh); } };
  }

  // ---- A page of facts -----------------------------------------------------------------

  /** Draws the facts under a title. `about` goes behind a copied sentence, `tail` under everything. */
  function show({ title, meta = null, facts, about, empty = texts.nothing, tail = null }) {
    watch?.stop();
    watch = null;
    const deck = makeDeck(facts);
    const heading = h('div', { class: 'fx-title' }, h('h2', null, title), meta && h('p', null, meta));
    if (!deck.lead) {
      body.replaceChildren(heading, h('p', { class: 'fx-empty' }, t(empty)), ...[tail, how()].filter(Boolean));
      return;
    }
    const strong = facts.filter((fact) => fact.weight >= 40);
    // Pages with little to say show all of it, the others keep the ordinary things folded.
    const first = strong.length >= 6 ? strong.slice(0, 25) : facts.slice(0, 13);
    const rest = facts.filter((fact) => !first.includes(fact));
    const again = twiceDrawn(facts);
    const small = (fact) => card(fact, about, { picture: !again.has(fact) });
    const cards = new Map(first.filter((fact) => fact !== deck.lead).map((fact) => [fact, small(fact)]));
    const grid = columns([...cards.values()]);
    watch = grid;

    const onnext = deck.more ? () => {
      const old = deck.lead;
      const fresh = deck.next();
      if (fresh === old) return;
      // The new one leaves its card to the one that was in the big place.
      const place = cards.get(fresh);
      if (place) {
        const back = small(old);
        cards.delete(fresh);
        cards.set(old, back);
        grid.swap(place, back);
      }
      const next = leadOf(fresh, about, onnext);
      if (!reducedMotion()) next.classList.add('is-new');
      lead.replaceWith(next);
      lead = next;
      lead.querySelector('.fx-next').focus();
    } : null;
    let lead = leadOf(deck.lead, about, onnext);
    if (!reducedMotion()) lead.classList.add('is-new');

    const more = rest.length > 0 && h('details', { class: 'fx-rest' },
      h('summary', null, put(texts.rest[lang][rest.length === 1 ? 0 : 1], { n: `${rest.length}${lang === 'ro' ? de(rest.length).trimEnd() : ''}` })));
    more && more.addEventListener('toggle', () => {
      if (!more.open || more.children.length > 1) return;
      const others = columns(rest.map(small));
      more.append(others.box);
      others.lay();
      const all = watch;
      watch = { stop() { all?.stop(); others.stop(); } };
    });
    body.replaceChildren(...[heading, lead, cards.size > 0 && grid.box, more, tail, how()].filter(Boolean));
    grid.lay();
  }

  const how = () => h('p', { class: 'fx-how' }, t(texts.how));

  function problem(words) {
    body.replaceChildren(h('div', { class: 'problem' }, h('p', null, t(words)), h('a', { class: 'button', href: ctx.link('facts') }, t(texts.toStart))));
  }

  // ---- Choosing a session --------------------------------------------------------------

  /** Year, Grand Prix and session. `onpick(key)` is called when one of them changes. */
  function sessionPicker(place, onpick, { name = '', side = null } = {}) {
    const held = (meetings) => meetings.filter((one) => one.sessions.some((session) => endOf(session) < Date.now()));
    const yearBox = h('select', { class: 'figures', 'aria-label': `${t(texts.year)} ${name}`.trim(), 'data-hold': `${name}year` },
      [...years].reverse().map((y) => h('option', { value: y, selected: y === place.year }, String(y))));
    const eventBox = h('select', { 'aria-label': `${t(texts.event)} ${name}`.trim(), 'data-hold': `${name}event` }, h('option', null, place.meeting.name));
    const group = h('div', { class: 'group', role: 'group', 'aria-label': `${t(texts.session)} ${name}`.trim() }, place.meeting.sessions.map((session, i) => h('button', {
      type: 'button', 'aria-pressed': String(session.key === place.session.key), title: typeName({ ...place, session }), 'data-hold': `${name}${session.type}${session.type === 'T' ? i : ''}`,
      onclick: () => onpick(session.key),
    }, session.type === 'T' ? `${t(texts.tabs.T)} ${i + 1}` : t(texts.tabs[session.type]))));
    let meetings = [place.meeting];
    quiet(data.year(place.year)).then((found) => {
      if (!found) return;
      meetings = held(found);
      const at = meetings.findIndex((one) => one.sessions.some((session) => session.key === place.session.key));
      eventBox.replaceChildren(...meetings.map((one, i) => h('option', { value: i, selected: i === at }, one.name)));
    });
    yearBox.addEventListener('change', async () => {
      const found = await quiet(data.year(Number(yearBox.value)));
      const session = found && sessionIn(meetingIn(held(found), place.meeting), place.session.type);
      if (session) onpick(session.key); else yearBox.value = String(place.year);
    });
    eventBox.addEventListener('change', () => {
      const session = sessionIn(meetings[eventBox.value], place.session.type);
      if (session) onpick(session.key);
    });
    return h('div', { class: 'fx-pick' }, side, yearBox, eventBox, place.meeting.sessions.length > 1 && group);
  }

  /** Everything about a session that its facts may need. */
  async function surroundings(timing) {
    const [season, circuit] = await Promise.all([quiet(data.season(timing.year)), quiet(data.circuit(timing.circuit))]);
    return { history, season, circuit, keypoints };
  }

  // ---- The four parts ------------------------------------------------------------------

  async function drawRace({ s }, mine, signal) {
    const place = s ? await quiet(data.find(s)) : newestRace(calendar);
    if (mine !== turn) return;
    if (!place) { frame({ mode: 'race' }); choice.replaceChildren(); problem(texts.noSuch); return; }
    frame({ mode: 'race', year: place.year, place, types: new Map(place.meeting.sessions.map((one) => [one.key, one.type])) });
    choose(sessionPicker(place, (key) => go({ s: key })));
    const timing = await openSession(ctx, place.session.key, body, { signal });
    const facts = sessionFacts(timing, await surroundings(timing));
    if (mine !== turn) return;
    const tail = h('div');
    show({
      title: placeName(place), meta: [typeName(place), day.format(new Date(place.session.type === 'R' ? place.meeting.date : place.session.start)), place.meeting.place].filter(Boolean).join(' · '),
      facts, about: `${placeName(place)}, ${typeName(place)}`, tail,
    });
    drawWeekend(tail, place, mine).catch(console.warn);
  }

  /** The best fact of every other session of the weekend that is already here. */
  async function drawWeekend(box, place, mine) {
    const others = place.meeting.sessions.filter((session) => session.key !== place.session.key).reverse();
    const found = await Promise.all(others.map(async (session) => {
      if (await quiet(data.state(session.key)) === 'absent') return null;
      const timing = await quiet(data.timing(session.key));
      if (!timing) return null;
      const [best] = pick(sessionFacts(timing, await surroundings(timing)), 1);
      return best && { session, best };
    }));
    if (mine !== turn || !found.some(Boolean)) return;
    const grid = columns(found.filter(Boolean).map(({ session, best }) => {
      const name = typeName({ ...place, session });
      return card(best, `${placeName(place)}, ${name}`, { label: name[0].toUpperCase() + name.slice(1), more: h('a', { href: ctx.link('facts', { s: session.key }) }, put(t(texts.allOf), { name })) });
    }));
    const before = watch;
    watch = { stop() { before?.stop(); grid.stop(); } };
    box.replaceChildren(h('h2', { class: 'fx-more' }, t(texts.weekend)), grid.box);
    grid.lay();
  }

  async function drawSeason({ y }, mine) {
    const year = numberParam(y, years[0], years.at(-1)) ?? years.at(-1);
    frame({ mode: 'season', year });
    const at = years.indexOf(year);
    const step = (to, sign, words) => h('button', { type: 'button', class: 'button fx-step', 'aria-label': t(words), title: t(words), disabled: !to, 'data-hold': sign, onclick: () => go({ y: to }) }, sign);
    const box = h('select', { class: 'figures', 'aria-label': t(texts.year), 'data-hold': 'year', onchange: () => go({ y: box.value }) },
      [...years].reverse().map((one) => h('option', { value: one, selected: one === year }, String(one))));
    choose(h('div', { class: 'fx-pick' }, step(years[at - 1], '‹', texts.before), box, step(years[at + 1], '›', texts.after)));
    const [season, previous] = await Promise.all([year, year - 1].map((one) => (one >= 2023 ? quiet(data.season(one)) : null)));
    if (mine !== turn) return;
    const title = put(t(texts.seasonHead), { y: year });
    const champion = history?.champions?.[year]?.driver;
    show({ title, meta: champion ? put(t(texts.title_of), { name: history.drivers[champion] }) : null, facts: seasonFacts(season, { history, previous, year }), about: String(year) });
  }

  async function drawCompare({ a, b }, mine, signal) {
    const [first, second] = await Promise.all([a, b].map((key) => quiet(data.find(key))));
    if (mine !== turn) return;
    if (!first || !second) { frame({ mode: 'compare' }); choice.replaceChildren(); problem(texts.noSuch); return; }
    frame({ mode: 'compare', year: second.year, place: second, pair: { a, b } });
    const pickers = [[first, 'a', (key) => go({ a: key, b })], [second, 'b', (key) => go({ a, b: key })]]
      .map(([place, side, onpick]) => sessionPicker(place, onpick, { name: side.toUpperCase(), side: h('b', { class: `fx-side is-${side}` }, side.toUpperCase()) }));
    const others = otherYears({ calendar, history, place: second }).filter((one) => one.key !== a);
    const shown = others.slice(0, 5);
    const older = others.slice(5);
    const rest = older.length > 0 && h('select', { 'aria-label': t(texts.otherYear), onchange: () => go({ a: rest.value, b }) },
      h('option', { value: '', selected: true, disabled: true }, t(texts.otherYear)), older.map((one) => h('option', { value: one.key }, `${one.year} (${t(texts.toLoad)})`)));
    choose(pickers, others.length > 0 && h('p', { class: 'fx-with' }, t(texts.with), shown.map((one) => h('a', { href: ctx.link('facts', { a: one.key, b }) }, String(one.year))), rest));
    if (a === b) { body.replaceChildren(h('p', { class: 'fx-empty' }, t(texts.same)), how()); return; }

    const older_ = await openSession(ctx, a, body, { signal });
    const newer = await openSession(ctx, b, body, { signal });
    if (mine !== turn) return;
    const names = [[first, older_], [second, newer]].sort(([, p], [, q]) => String(p.start).localeCompare(String(q.start))).map(([place]) => place);
    const twins = comparable(older_, newer);
    const title = names[0].meeting.name === names[1].meeting.name && twins
      ? `${names[0].meeting.name}, ${put(t(texts.versus), { a: names[0].year, b: names[1].year })}` : put(t(texts.versus), { a: placeName(names[0]), b: placeName(names[1]) });
    const kinds = [...new Set(names.map(typeName))].join(' / ');
    show({ title, meta: kinds, facts: compareFacts(older_, newer, { history }), about: `${title}, ${kinds}`, empty: twins ? texts.nothing : texts.thin });
  }

  async function drawHistory({ topic, id }) {
    frame({ mode: 'history', topic, id });
    const groups = [[null, texts.everything], ...Object.keys(LISTS).map((one) => [one, texts[one]])];
    const list = topic ? known[LISTS[topic]] : [];
    const box = topic && h('select', { 'aria-label': t(texts[topic]), 'data-hold': 'topic', onchange: () => go({ [LETTER[topic]]: box.value }) },
      !topicName(topic, id) && h('option', { selected: true, value: '' }, '–'),
      list.map((one) => h('option', { value: one.id, selected: one.id === id }, one.name)));
    choose(h('div', { class: 'fx-pick' },
      h('div', { class: 'group', role: 'group', 'aria-label': t(texts.parts) }, groups.map(([one, words]) => h('button', {
        type: 'button', 'aria-pressed': String(one === topic), 'data-hold': `group-${one}`, onclick: () => go(one ? { [LETTER[one]]: known[LISTS[one]][0]?.id } : { h: 'all' }),
      }, t(words)))), box));
    if (topic && !topicName(topic, id)) { body.replaceChildren(h('p', { class: 'fx-empty' }, t(texts.noTopic)), how()); return; }
    show({ title: topic ? topicName(topic, id) : t(texts.historyHead), facts: historyFacts(history, topic ? { [topic]: id } : {}), about: null });
  }

  const DRAW = { race: drawRace, season: drawSeason, compare: drawCompare, history: drawHistory };

  // ---- Frame ---------------------------------------------------------------------------

  /** The tabs lead to the same race, year or track that is being looked at. */
  function frame(now) {
    here = now;
    const place = now.place ?? null;
    const target = {
      race: place ? { s: place.session.key } : now.year ? raceOf(now.year) : {},
      season: { y: now.year ?? years.at(-1) },
      compare: now.pair ?? pairFor(place ?? newestRace(calendar)),
      history: now.mode === 'history' && now.topic ? { [LETTER[now.topic]]: now.id } : place && topicName('circuit', trackId(place.meeting.circuit)) ? { c: trackId(place.meeting.circuit) } : { h: 'all' },
    };
    tabs.replaceChildren(...MODES.map((mode) => h('a', { href: ctx.link('facts', target[mode]), 'aria-current': mode === now.mode ? 'page' : null }, t(texts[mode]))));
    dip.title = t(texts.dipTitle[now.mode]);
  }

  function raceOf(year) {
    const last = bundled(calendar).findLast((one) => one.year === year && one.session.type === 'R');
    const old = history?.races.findLast((race) => race.y === year);
    return last ? { s: last.session.key } : old ? { s: `h${old.y}-${old.r}` } : {};
  }

  function pairFor(place) {
    const other = place && partner(otherYears({ calendar, history, place }), place.year);
    if (other) return { a: other.key, b: place.session.key };
    // A testing day or a new track has no other year.
    const newest = newestRace(calendar);
    return newest && newest.session.key !== place?.session.key ? pairFor(newest) : {};
  }

  const choose = (...parts) => choice.replaceChildren(...parts.flat().filter(Boolean));

  /** Something else of the same part, by chance. */
  async function roll() {
    const races = bundled(calendar).filter((one) => one.session.type === 'R');
    if (here.mode === 'season') { go({ y: anyOf(years.filter((y) => y !== here.year)) }); return; }
    if (here.mode === 'race') { go({ s: anyOf(races.filter((one) => one.session.key !== here.place?.session.key)).session.key }); return; }
    if (here.mode === 'compare') {
      const ready = new Set(races.map((one) => one.session.key));
      const pairs = races.flatMap((place) => otherYears({ calendar, history: null, place }).filter((one) => one.year < place.year && ready.has(one.key)).map((one) => ({ a: one.key, b: place.session.key })));
      go(anyOf(pairs));
      return;
    }
    const all = Object.keys(LISTS).flatMap((topic) => known[LISTS[topic]].map(({ id }) => ({ topic, id })));
    let one = anyOf(all);
    // Many winners of a single race have but one thing to tell.
    for (let i = 0; i < 20 && historyFacts(history, { [one.topic]: one.id }).length < 3; i += 1) one = anyOf(all);
    go({ [LETTER[one.topic]]: one.id });
  }

  async function update(params) {
    turn += 1;
    const mine = turn;
    stop?.abort();
    stop = new AbortController();
    const asked = readMode(params);
    const hold = root.contains(document.activeElement) ? document.activeElement.dataset.hold : null;
    body.setAttribute('aria-busy', 'true');
    try {
      await DRAW[asked.mode](asked, mine, stop.signal);
    } catch (error) {
      if (error?.name === 'AbortError' || mine !== turn) return;
      console.error(error);
      problem(texts.noSuch);
    } finally {
      if (mine === turn) body.removeAttribute('aria-busy');
    }
    if (mine === turn && hold && document.activeElement === document.body) root.querySelector(`[data-hold="${CSS.escape(hold)}"]`)?.focus();
  }

  // The page is there at once; a session that has to be loaded first must not hold up the shell.
  update(ctx.params);
  return {
    update,
    unmount() {
      turn += 1;
      stop?.abort();
      watch?.stop();
    },
  };
}

/** To the clipboard; pages that are not served safely (a phone in the house) need the old way. */
async function copy(words) {
  try {
    await navigator.clipboard.writeText(words);
    return true;
  } catch {
    const field = h('textarea', { class: 'hidden', readonly: true });
    field.value = words;
    document.body.append(field);
    field.select();
    const done = document.execCommand('copy');
    field.remove();
    return done;
  }
}

export default { id: 'facts', title: texts.title, intro: texts.intro, mount };
