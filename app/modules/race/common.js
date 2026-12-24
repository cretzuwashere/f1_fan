// Parts that every session has: the best laps, race control and the radio.
import { h, setText } from '../../core/dom.js';
import { lapTime, put, signed } from '../../core/format.js';
import { FLAGS } from '../../core/marks.js';
import { bests, isRace } from './model.js';
import { isMain, sayMessage } from './messages.js';
import { choice, section } from './page.js';
import texts from './texts.js';

const FIRST_TELEMETRY = 2023;
const LONGEST = 240; // the duel takes no laps with a wait in them

/** Address of a lap in the duel, or null when there is no telemetry for it. */
export function duelLink(page, one, other) {
  const { timing, ctx } = page;
  if (timing.source !== 'openf1' || timing.year < FIRST_TELEMETRY) return null;
  const ref = ({ i, n }) => {
    const { num, lap } = timing.drivers[i];
    const t = lap.t[lap.n.indexOf(n)];
    return t > 0 && t <= LONGEST ? `${timing.key}-${num}-${n}` : null;
  };
  const a = ref(one);
  const b = other && ref(other);
  return a && (b || !other) ? ctx.link('duel', { a, b: b || undefined }) : null;
}

/** 754 -> "12:34" */
export function clock(seconds) {
  const whole = Math.max(0, Math.round(seconds));
  const [hours, minutes, rest] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, String(whole % 60).padStart(2, '0')];
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

export function bestsPart(page) {
  const { t, timing, drivers } = page;
  const rows = bests(timing);
  if (!rows.length) return null;
  const has = new Set(timing.has);
  const sectors = has.has('sectors') && rows.some((row) => row.ideal !== null);
  const trap = has.has('trap');
  const least = (values) => Math.min(...values.filter((value) => value !== null));
  const top = {
    s: [0, 1, 2].map((k) => least(rows.map((row) => row.s[k]))), ideal: least(rows.map((row) => row.ideal)), speed: Math.max(...rows.map((row) => row.speed ?? 0)),
  };
  const best = rows[0];
  const mark = (is, text) => (is ? h('b', { class: 'is-best' }, '★ ', text) : text);
  const holders = [0, 1, 2].map((k) => rows.find((row) => row.s[k] === top.s[k])?.i);
  const allIdeal = top.s.reduce((sum, value) => sum + value, 0);
  const fastest = [...rows].sort((a, b) => (b.speed ?? 0) - (a.speed ?? 0))[0];
  const lead = [
    best.lap === null ? put(t(texts.bestLeadPlain), { name: drivers[best.i].name, time: lapTime(best.best) }) : put(t(texts.bestLead), { name: drivers[best.i].name, time: lapTime(best.best), n: best.lap }),
    trap && fastest.speed ? put(t(texts.speedLead), { name: drivers[fastest.i].name, n: fastest.speed }) : '',
  ].filter(Boolean).join(' ');
  const row = (one) => {
    const link = one.lap !== null && one !== best ? duelLink(page, { i: one.i, n: one.lap }, best.lap === null ? null : { i: best.i, n: best.lap }) : null;
    return h('tr', null,
      h('td', null, page.who(one.i)),
      h('td', null, mark(one === best, lapTime(one.best))),
      h('td', { class: 'soft' }, one === best ? '' : signed(one.best - best.best, 3)),
      h('td', { class: 'soft' }, one.lap ?? '–'),
      sectors && one.s.map((value, k) => h('td', null, mark(value !== null && value === top.s[k], lapTime(value)))),
      sectors && h('td', null, mark(one.ideal !== null && one.ideal === top.ideal, lapTime(one.ideal))),
      sectors && h('td', { class: 'soft' }, one.ideal === null ? '' : signed(one.best - one.ideal, 3)),
      trap && h('td', null, mark(one.speed !== null && one.speed === top.speed, one.speed ?? '–')),
      timing.source === 'openf1' && h('td', null, link && h('a', { href: link, 'aria-label': put(t(texts.duelWith), { a: drivers[one.i].name, b: drivers[best.i].name }) }, t(texts.duel))));
  };
  const head = [t(texts.driver), t(texts.bestHead), t(texts.gapShort), t(texts.lap), ...(sectors ? ['S1', 'S2', 'S3', t(texts.idealHead), t(texts.leftHead)] : []), ...(trap ? [t(texts.speedHead)] : []), ...(timing.source === 'openf1' ? [''] : [])];
  const table = (list) => h('table', { class: 'figures-table bests-table' }, h('thead', null, h('tr', null, head.map((one) => h('th', { scope: 'col' }, one)))), h('tbody', null, list.map(row)));
  return section('bests', t(timing.has.includes('sectors') ? texts.bestsTitle : texts.jump.bests), lead,
    h('div', { class: 'table-box' }, table(rows)),
    h('p', { class: 'note' }, sectors ? put(t(texts.idealNote), { time: lapTime(allIdeal), who: holders.map((i, k) => `S${k + 1} ${page.code(i)}`).join(', ') }) : '', ' ', timing.source === 'openf1' ? t(texts.duelNote) : ''));
}

const TAGS = { flag: 'tagFlag', sc: 'tagCar', penalty: 'tagPenalty', investigation: 'tagInvestigation', deleted: 'tagDeleted', status: 'tagStatus', other: 'tagOther' };
const colorOf = ({ kind, text }) => {
  if (kind === 'sc') return FLAGS.SC.color;
  if (kind === 'penalty') return '#f0f2ee';
  if (/^RED/.test(text)) return FLAGS.RED.color;
  if (/YELLOW/.test(text) && kind === 'flag') return FLAGS.YELLOW.color;
  if (/BLUE/.test(text)) return '#3d8bea';
  if (/^(CLEAR|TRACK CLEAR|GREEN)/.test(text)) return '#3fae49';
  return '#78818b';
};

/** Scrolls inside a list, never the page. */
function bringUp(list, node) {
  if (!node) return;
  const wanted = node.offsetTop - list.clientHeight / 3;
  if (Math.abs(list.scrollTop - wanted) > 4) list.scrollTop = wanted;
}

/** Is this moment, a message or a radio clip, on the lap of the cursor; or, in a session, near it? */
const isNow = (race, cursor, one) => (race ? one.lap === cursor : Math.abs(one.at - cursor) <= 30);
const stamp = (page, race, one) => (race ? (one.lap === null ? '–' : `${page.t(texts.lapLetter)}${one.lap}`) : clock(one.at));
const jump = (page, race, one) => { if (race ? one.lap !== null : true) page.setCursor(race ? one.lap : one.at); };

export function controlPart(page) {
  const { t, lang, timing } = page;
  if (!timing.messages.length) return null;
  const race = isRace(timing);
  const all = timing.messages.filter((one) => one.at >= (race ? 0 : -1) && !/HEAD PADDING|PASS HOLDERS|AWNINGS/.test(one.text));
  const groups = [
    ['main', texts.filterMain, isMain],
    ['flag', texts.filterFlags, (one) => one.kind === 'flag' && !/^(CLEAR|WAVED BLUE|GREEN)/.test(one.text)],
    ['car', texts.filterCar, (one) => one.kind === 'sc'],
    ['penalty', texts.filterPenalties, (one) => one.kind === 'penalty' || /^BLACK/.test(one.text)],
    ['investigation', texts.filterInvestigations, (one) => one.kind === 'investigation'],
    ['deleted', texts.filterDeleted, (one) => one.kind === 'deleted'],
    ['all', texts.filterAll, () => true],
  ].map(([key, words, test]) => ({ key, words, own: all.filter(test) })).filter((group) => group.own.length);
  let group = groups[0];
  const list = h('ol', { class: 'log', tabindex: 0, 'aria-label': t(texts.controlTitle) });
  let items = [];
  function mark(cursor, scroll = true) {
    let now = null;
    let before = null;
    for (const { one, node } of items) {
      const on = isNow(race, cursor, one);
      node.classList.toggle('is-now', on);
      if (on) now ??= node;
      if (race ? one.lap !== null && one.lap <= cursor : one.at <= cursor) before = node;
    }
    if (scroll) bringUp(list, now ?? before);
  }
  function draw() {
    items = group.own.map((one) => {
      const said = sayMessage(one.text, lang);
      return { one, node: h('li', { style: { '--flag': colorOf(one) } },
        h('button', { type: 'button', class: 'lap-link', onclick: () => jump(page, race, one) }, stamp(page, race, one)),
        h('span', { class: 'tag' }, t(texts[TAGS[one.kind]])),
        h('span', { lang: said ? null : 'en', title: one.text }, said ?? one.text)) };
    });
    list.replaceChildren(...items.map((item) => item.node));
    mark(page.cursor);
  }
  const buttons = choice(t(texts.controlFilter), groups.map((one) => [one.key, `${t(one.words)} ${one.own.length}`]), group.key, (key) => { group = groups.find((one) => one.key === key); draw(); });
  page.onCursor(mark);
  draw();
  requestAnimationFrame(() => mark(page.cursor));
  return h('div', { class: 'control' }, h('h3', null, t(texts.controlTitle)), buttons, list);
}

/** One player for all clips. Nothing is asked from the network before a click. */
export function makeRadio(page) {
  const { t } = page;
  const audio = h('audio', { preload: 'none', controls: true });
  const text = h('p', { role: 'status' });
  const bar = h('div', { class: 'player', hidden: true }, text, audio);
  let current = null;
  let name = '';
  const paint = () => { for (const node of page.root.querySelectorAll('[data-clip]')) node.classList.toggle('is-playing', node.dataset.clip === current?.url); };
  audio.addEventListener('error', () => { if (current) setText(text, put(t(texts.radioFailed), { name })); });
  audio.addEventListener('ended', () => { current = null; paint(); });
  function start(clip) {
    current = clip;
    const driver = page.drivers.find((one) => one.num === clip.num);
    name = driver?.name ?? '';
    setText(text, `${name}, ${isRace(page.timing) && clip.lap ? put(t(texts.lapN), { n: clip.lap }).toLowerCase() : clock(clip.at)}`);
    bar.hidden = false;
    audio.src = clip.url;
    audio.play().catch(() => { /* the error event tells the reader */ });
    paint();
  }
  return {
    bar,
    /** A button that plays a clip. */
    button(clip) {
      const i = page.drivers.findIndex((one) => one.num === clip.num);
      const code = i < 0 ? '?' : page.code(i);
      return h('button', { type: 'button', class: `clip${clip.url === current?.url ? ' is-playing' : ''}`, 'data-clip': clip.url, 'aria-label': put(t(texts.playRadio), { name: page.drivers[i]?.name ?? code }), onclick: () => start(clip) },
        h('span', { 'aria-hidden': 'true' }, '▶'), code);
    },
    stop() { audio.pause(); audio.removeAttribute('src'); },
  };
}

export function radioPart(page, radio) {
  const { t, timing } = page;
  const race = isRace(timing);
  const clips = timing.radio.filter((clip) => /^https:\/\//.test(clip.url));
  if (!clips.length) return null;
  const list = h('ol', { class: 'log radio-log', tabindex: 0, 'aria-label': t(texts.radioTitle) });
  let only = false;
  let items = [];
  function mark(cursor) {
    let before = null;
    for (const { one, node } of items) {
      node.classList.toggle('is-now', isNow(race, cursor, one));
      if (race ? one.lap === null || one.lap <= cursor : one.at <= cursor) before = node;
    }
    bringUp(list, items.find(({ one }) => isNow(race, cursor, one))?.node ?? before);
  }
  function draw() {
    const nums = new Set([...page.chosen].map((i) => page.drivers[i].num));
    const shown = only ? clips.filter((clip) => nums.has(clip.num)) : clips;
    items = shown.map((one) => ({ one, node: h('li', null,
      race && one.lap === null ? h('span', { class: 'soft' }, t(one.at < 0 ? texts.beforeStart : texts.afterEnd)) : h('button', { type: 'button', class: 'lap-link', onclick: () => jump(page, race, one) }, stamp(page, race, one)),
      radio.button(one)) }));
    list.replaceChildren(...(items.length ? items.map((item) => item.node) : [h('li', { class: 'soft' }, t(texts.noRadio))]));
    mark(page.cursor);
  }
  page.onCursor(mark);
  page.onChosen(() => { if (only) draw(); });
  draw();
  requestAnimationFrame(() => mark(page.cursor));
  return h('div', { class: 'radio' }, h('h3', null, t(texts.radioTitle)),
    choice(t(texts.radioTitle), [[false, `${t(texts.radioAll)} ${clips.length}`], [true, t(texts.radioChosen)]], only, (value) => { only = value; draw(); }), radio.bar, list,
    h('p', { class: 'note' }, t(texts.radioNote)));
}

export function wallPart(page, radio) {
  const parts = [controlPart(page), radioPart(page, radio)].filter(Boolean);
  if (!parts.length) return null;
  return section('wall', page.t(texts.wallTitle), page.t(isRace(page.timing) ? texts.wallLead : texts.wallLeadTime), h('div', { class: `two${parts.length > 1 ? ' is-wide' : ' is-one'}` }, parts));
}
