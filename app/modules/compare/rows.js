// The list of differences: a sentence, the two values, and a bar for how big the difference is.
import { h, mark, markShape, svg } from '../../core/dom.js';
import { NONE, fixed, lapTime, put, signed } from '../../core/format.js';
import { tyre, tyreMark } from '../../core/marks.js';
import { isRace } from './model.js';
import { plural } from './words.js';
import texts from './texts.js';

const FULL = 5; // a bar this many usual differences long fills its side
const HALF = 100;

/** 5256.6 -> "1:27:37", 89 -> "1:29". */
export function duration(seconds) {
  const whole = Math.round(seconds);
  const [hours, minutes, rest] = [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60), String(whole % 60).padStart(2, '0')];
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}
const span = (seconds) => (seconds >= 3600 ? `${duration(seconds)} h` : seconds >= 60 ? `${duration(seconds)} min` : `${fixed(seconds, 0)} s`);
const share = (digits) => (value) => `${fixed(value, digits)}%`;
const whole = (value) => fixed(value, 0);
const seconds = (digits) => (value) => `${fixed(value, digits)} s`;
const place = (value) => `P${value}`;

/** How the value of a figure is written, and how many digits its difference gets. */
const FORMATS = {
  time: { value: duration, diff: span },
  speed: { value: (value) => `${fixed(value, 1)} km/h`, digits: 1 },
  pole: { value: lapTime, digits: 3 }, fastest: { value: lapTime, digits: 3 }, pace: { value: lapTime, digits: 2 },
  spread: { value: share(2) }, stops: { value: (value) => fixed(value, 1) },
  standing: { value: seconds(1), digits: 1 }, lane: { value: seconds(1), digits: 1 }, stood: { value: seconds(1), digits: 1 },
  margin: { value: seconds(3) }, from: { value: place }, clean: { value: share(0) },
  track: { value: (value) => `${fixed(value, 0)} °C`, digits: 0 }, topspeed: { value: (value) => `${fixed(value, 0)} km/h`, digits: 0 },
  evolution: { value: share(2) },
  finish: { value: place }, gained: { value: (value) => signed(value) },
  ownPace: { value: lapTime, digits: 2 }, best: { value: lapTime, digits: 3 },
  field: { value: (value) => `${signed(value, 2)}%` }, steady: { value: seconds(2) }, steadyShare: { value: share(2) },
  wear: { value: (value) => `${signed(value, 3)} s` },
  s1: { value: lapTime, digits: 3 }, s2: { value: lapTime, digits: 3 }, s3: { value: lapTime, digits: 3 },
  pitTime: { value: seconds(1), digits: 1 }, flag: { value: (value) => (value ? `+${fixed(value, 3)}` : '0'), digits: 1 },
};

export function tyreText({ t, lang }, { compound, age }) {
  const name = t(tyre(compound));
  if (age === null) return name;
  return age === 0 ? put(t(texts.newTyre), { name }) : put(plural(lang, age, texts.tyreAge), { name });
}

/**
 * The list as nodes. `two` holds describe() or describeDriver() of both sides, `words` the
 * { names, where } of the sides; `usual` is the text about the bars.
 */
export function figureList(ctx, { list, two, words, usual, title, drivers = false }) {
  const { t, lang } = ctx;
  const table = drivers ? texts.own : texts.figures;
  const counted = drivers ? texts.ownCounted : texts.counted;
  const races = isRace(two.a.timing) && isRace(two.b.timing);

  const pick = (texted) => texted[lang] || texted.en;
  const labelOf = ({ id }) => pick(id === 'margin' && !races ? table.poleMargin : table[id])[0];

  function sentence(figure) {
    const { id, a, b, to } = figure;
    const by = { w: words.where?.[to], x: words.names[to] };
    if (id === 'rain') {
      const [wet, other] = to === 'a' ? [a, b] : [b, a];
      const text = wet > 5 && other <= 5 ? texts.rain.only : wet > 0 && Math.max(a, b) > 5 ? texts.rain.more : texts.rain.drops;
      return put(t(text), by);
    }
    if (counted[id]) return put(plural(lang, Math.abs(b - a), counted[id]), by);
    const { diff, digits = 0 } = FORMATS[id] || {};
    const amount = Math.abs(b - a);
    const race = isRace(two.a.timing) && two.a.timing.type === two.b.timing.type ? two.a.timing.type : 'R';
    return put(pick(id === 'margin' && !races ? table.poleMargin : table[id])[1], {
      ...by, d: diff ? diff(amount) : fixed(amount, digits), race: t(texts.race[race]),
      list: figure.only?.map((compound) => t(tyre(compound))).join(', '),
    });
  }

  function valueOf(figure, side) {
    const { id } = figure;
    const own = two[side];
    if (id === 'compounds') return h('span', { class: 'tyres' }, figure[side].map(tyreMark), h('span', { class: 'hidden' }, figure[side].map((one) => t(tyre(one))).join(', ')));
    if (id === 'rain') return figure[side] > 0 ? share(0)(figure[side]) : t(figure.rained[side] ? texts.rain.some : texts.rain.dry);
    if (id === 'margin' && own.margin.text) return own.margin.text.replace(' LAP', lang === 'ro' ? ' TUR' : ' LAP').replace('TURS', 'TURURI');
    if (drivers && id === 'stops') return whole(figure[side]);
    return (FORMATS[id]?.value || whole)(figure[side]);
  }

  const lapOf = (driver, lap) => (lap ? put(t(texts.details.lap), { name: driver.code, n: lap }) : driver.code);
  /** The small line under a value: who it was, or out of how many. */
  function detail(figure, side) {
    const { id } = figure;
    const own = two[side];
    if (id === 'rain') return figure[side] > 0 ? t(texts.rain.share) : '';
    if (drivers) {
      if (id === 'best' && own.bestLap) return [put(t(texts.lapN), { n: own.bestLap }), own.bestTyre && t(tyre(own.bestTyre.compound))].filter(Boolean).join(', ');
      if (id === 'wear') return t(texts.details.perLap).replace(/^s /, '');
      return '';
    }
    if (id === 'pole' || id === 'fastest') return lapOf(own[id].driver, id === 'pole' && isRace(own.timing) ? null : own[id].lap);
    if (id === 'topspeed') return own.topspeed.driver.code;
    if (id === 'from' || id === 'time') return own.winner.code;
    if (id === 'margin' && races) return `${own.winner.code} – ${own.second.code}`;
    if (id === 'standing') return put(t(texts.details.best), { t: own.standing.best.stop.toFixed(1), name: own.standing.best.driver.team });
    if (id === 'slowed') return [own.sc && `${own.sc} SC`, own.vsc && `${own.vsc} VSC`].filter(Boolean).join(', ');
    if (id === 'dnf') return put(t(texts.details.ofStarted), { n: own.started });
    if (id === 'spread' || id === 'evolution') return t(texts.details.ofLap);
    return '';
  }

  function note(one) {
    const values = { ...one, name: words.names[one.side] };
    if (one.id === 'tyres') { values.a = tyreText(ctx, one.a); values.b = tyreText(ctx, one.b); }
    if (one.id === 'slowStop') values.n = fixed(one.n, 1);
    const text = put(texts.notesCounted[one.id] ? plural(lang, one.n, texts.notesCounted[one.id]) : t(texts.notes[one.id]), values);
    return text[0].toUpperCase() + text.slice(1); // a side may be called "race"
  }

  function bar({ size, to }) {
    const length = (Math.min(size, FULL) / FULL) * HALF * (to === 'a' ? -1 : 1);
    const end = HALF + 8 + length;
    return svg('svg', { class: 'size', viewBox: `0 0 ${2 * HALF + 16} 28`, 'aria-hidden': 'true' },
      svg('rect', { class: 'size-usual', x: HALF + 8 - HALF / FULL, width: (2 * HALF) / FULL, y: 2, height: 24 }),
      svg('rect', { class: `size-bar fill-${to}`, x: Math.min(HALF + 8, end), width: Math.abs(length), y: 10, height: 8 }),
      svg('line', { class: 'size-zero', x1: HALF + 8, x2: HALF + 8, y1: 0, y2: 28 }),
      svg('g', { class: `fill-${to}`, transform: `translate(${end} 14)` }, markShape(to, 6)));
  }

  const value = (figure, side) => {
    const more = detail(figure, side);
    return h('div', { class: `value value-${side}${figure.to === side ? ' is-named' : ''}` },
      h('span', { class: 'hidden' }, `${words.names[side]}: `), h('strong', { class: 'figures' }, valueOf(figure, side)), more && h('small', null, more));
  };

  const row = (figure) => h('li', null,
    h('div', { class: 'said' },
      h('small', null, labelOf(figure)),
      h('p', null, sentence(figure)),
      figure.notes.length > 0 && h('ul', { class: 'marks' }, figure.notes.map((one) => h('li', null, note(one))))),
    value(figure, 'a'), bar(figure), value(figure, 'b'));

  // Values that read the same are the same: "0.11 s and 0.11 s" is no difference to a reader.
  const isLevel = (figure) => !figure.to
    || (figure.id !== 'compounds' && figure.id !== 'rain' && valueOf(figure, 'a') === valueOf(figure, 'b'));
  const level = list.filter(isLevel);
  const apart = list.filter((figure) => !isLevel(figure));
  let big = apart.filter((figure) => figure.size >= 1);
  if (!big.length) big = apart.slice(0, 3);
  const small = apart.filter((figure) => !big.includes(figure));
  if (!list.length) return h('p', null, t(texts.nothing));

  const head = h('div', { class: 'list-head' },
    h('div', null, h('h2', null, title), h('p', { class: 'soft' }, usual)),
    h('span', { class: 'value-a figures' }, words.names.a, mark('a')), h('span'), h('span', { class: 'value-b figures' }, mark('b'), words.names.b));
  return h('section', { class: 'differences' },
    head,
    h('ol', { class: 'rows' }, big.map(row)),
    small.length > 0 && [h('h3', null, t(texts.small)), h('ol', { class: 'rows is-small' }, small.map(row))],
    level.length > 0 && h('p', { class: 'level' }, h('span', { class: 'soft' }, `${t(texts.equal)}: `),
      level.map((figure) => `${labelOf(figure).toLowerCase()} (${valueOf(figure, 'a') || NONE})`).join(', '), '.'));
}
