// Facts about two sessions side by side: the same race in two years, or any two races (qualifyings).
import { lapTime } from '../format.js';
import { trackId } from '../jolpica.js';
import { simple } from './past.js';
import { best, known, middle, readSession, sum, tops } from './read.js';
import { DEGREES, KMH, LAPS, PASSES, PERCENT, POINTS, SECONDS, STOPS, capital, few, names, nth, say } from './words.js';

/** The same kind of session on the same track. */
export const comparable = (a, b) => a.type === b.type && trackId(a.circuit) === trackId(b.circuit);

/** Two sessions made ready, the older one first, with a name for each. */
export function pairOf(a, b, options = {}) {
  const [A, B] = [a, b].sort((p, q) => String(p.start).localeCompare(String(q.start))).map((timing) => readSession(timing, options));
  const track = trackId(a.circuit) === trackId(b.circuit);
  const years = track && A.year !== B.year;
  const name = (S) => (years ? String(S.year) : A.type !== B.type || A.event === B.event ? `${S.event} (${S.type})` : S.event);
  const people = new Map(B.cars.map((car) => [simple(car.name), car]));
  return {
    A, B, track, same: comparable(a, b), races: A.race && B.race, both: (...what) => A.has(...what) && B.has(...what),
    a: name(A), b: name(B), inA: years ? say(`in ${A.year}`, `în ${A.year}`) : say(`at ${name(A)}`, `la ${name(A)}`),
    inB: years ? say(`in ${B.year}`, `în ${B.year}`) : say(`at ${name(B)}`, `la ${name(B)}`),
    /** Drivers who took part in both: [car then, car now]. */
    twice: A.cars.map((car) => [car, people.get(simple(car.name))]).filter(([, other]) => other),
    link: { id: 'compare', params: { a: A.timing.key, b: B.timing.key } },
  };
}

const quickest = (S) => S.cars.filter((car) => known(car.d.best?.time) && car.d.status !== 'dsq').sort((x, y) => x.d.best.time - y.d.best.time);
const ratio = (x, y) => Math.max(x, y) / Math.min(x, y);
/** The two sessions with the larger value first: { big, small, inBig, inSmall, x, y }. */
const order = (P, x, y) => (x >= y
  ? { x, y, big: P.a, small: P.b, inBig: P.inA, inSmall: P.inB } : { x: y, y: x, big: P.b, small: P.a, inBig: P.inB, inSmall: P.inA });
const wetTyres = (S) => S.cars.some((car) => car.stints.some((s) => s.compound === 'INTERMEDIATE' || s.compound === 'WET'));
const track = (S) => middle(S.readings().map((r) => r.track).filter(known));
const bars = (P, x, y, text, note) => ({ type: 'bars', rows: [{ label: P.a, value: x, text: text(x) }, { label: P.b, value: y, text: text(y), strong: true }], note });

export const COMPARE = {
  'cmp.ghost'(P) {
    const { A, B } = P;
    if (!P.same || !P.races || A.red || B.red || A.laps !== B.laps || !known(A.winner?.d.time) || !known(B.winner?.d.time)) return null;
    const diff = Math.abs(A.winner.d.time - B.winner.d.time);
    const [fast, slow] = A.winner.d.time < B.winner.d.time ? [A, B] : [B, A];
    const laps = diff / (slow.winner.d.time / slow.laps);
    const neutral = (S) => S.behindCar(true);
    const size = say(`${laps.toFixed(1)} ${laps < 1 ? 'of a lap' : 'laps'}`, `adică ${laps.toFixed(1)} ${laps < 1 ? 'dintr-un tur' : 'tururi'}`);
    const alone = simple(fast.winner.name) === simple(slow.winner.name);
    return {
      value: diff, about: [fast.winner.code, slow.winner.code], link: P.link,
      text: alone
        ? say(`The same ${LAPS(A.laps).en}, the same winner: ${fast.winner.name} was ${SECONDS(diff, 1)} faster in ${fast.year} than in ${slow.year}, ${size.en}.`, `Aceleași ${LAPS(A.laps).ro}, același nume pe primul loc: ${fast.winner.name} a mers în ${fast.year} cu ${SECONDS(diff, 1)} mai repede decât în ${slow.year}, ${size.ro}.`)
        : say(`The same ${LAPS(A.laps).en}, two winners: ${fast.winner.name} in ${fast.year} was ${SECONDS(diff, 1)} faster than ${slow.winner.name} in ${slow.year}, ${size.en}.`, `Aceleași ${LAPS(A.laps).ro}, două victorii: ${fast.winner.name} în ${fast.year} a mers cu ${SECONDS(diff, 1)} mai repede decât ${slow.winner.name} în ${slow.year}, ${size.ro}.`),
      detail: P.both('flags', 'positions') ? say(`Laps behind a safety car, virtual ones included: ${neutral(A)} in ${A.year}, ${neutral(B)} in ${B.year}.`, `Tururi cu safety car, inclusiv virtual: ${neutral(A)} în ${A.year}, ${neutral(B)} în ${B.year}.`) : null,
    };
  },

  'cmp.fastest'(P) {
    const { A, B } = P;
    if (!P.same || !P.races || wetTyres(A) || wetTyres(B)) return null;
    const [a, b] = [quickest(A), quickest(B)];
    if (a.length < 5 || b.length < 5) return null;
    const diff = b[0].d.best.time - a[0].d.best.time;
    const [slow, slowTime, other, otherList] = diff > 0 ? [B, b[0].d.best.time, A, a] : [A, a[0].d.best.time, B, b];
    const rank = otherList.filter((car) => car.d.best.time < slowTime).length + 1;
    if (Math.abs(diff) < 0.3) return null;
    return {
      value: Math.abs(diff), about: [a[0].code, b[0].code], link: P.link,
      text: rank > otherList.length
        ? say(`The fastest lap of ${slow.year} would have been the slowest of all best laps in ${other.year}.`, `Cel mai rapid tur din ${slow.year} ar fi fost, în ${other.year}, mai slab decât cel mai bun tur al oricui.`)
        : say(`The fastest lap of ${slow.year} would have been only ${nth(rank)} in ${other.year}.`, `Cel mai rapid tur din ${slow.year} ar fi fost abia al ${rank}-lea în ${other.year}.`),
      detail: say(`${A.year}: ${lapTime(a[0].d.best.time)}, ${a[0].name}. ${B.year}: ${lapTime(b[0].d.best.time)}, ${b[0].name}.`, `${A.year}: ${lapTime(a[0].d.best.time)}, ${a[0].name}. ${B.year}: ${lapTime(b[0].d.best.time)}, ${b[0].name}.`),
    };
  },

  'cmp.pole'(P) {
    const { A, B } = P;
    if (!P.same || P.races || !['Q', 'SQ'].includes(A.type) || wetTyres(A) || wetTyres(B)) return null;
    const sheet = (S) => S.cars.filter((car) => known(car.d.time) && car.pos !== null).sort((x, y) => x.pos - y.pos);
    const [a, b] = [sheet(A), sheet(B)];
    if (a.length < 10 || b.length < 10) return null;
    const diff = b[0].d.time - a[0].d.time;
    if (Math.abs(diff) < 0.2) return null;
    const [slow, time, other, list] = diff > 0 ? [B, b[0].d.time, A, a] : [A, a[0].d.time, B, b];
    const rank = list.filter((car) => Math.min(...car.d.q.filter(known)) < time).length + 1;
    return {
      value: Math.abs(diff), about: [a[0].code, b[0].code], link: P.link,
      text: rank > list.length
        ? say(`The pole lap of ${slow.year} would have been last on the grid of ${other.year}.`, `Turul de pole din ${slow.year} ar fi fost ultimul pe grila din ${other.year}.`)
        : say(`The pole lap of ${slow.year} would have been the ${nth(rank)} best in ${other.year}.`, `Turul de pole din ${slow.year} ar fi fost al ${rank}-lea ca viteză în ${other.year}.`),
      detail: say(`${A.year}: ${lapTime(a[0].d.time)}, ${a[0].name}. ${B.year}: ${lapTime(b[0].d.time)}, ${b[0].name}.`, `${A.year}: ${lapTime(a[0].d.time)}, ${a[0].name}. ${B.year}: ${lapTime(b[0].d.time)}, ${b[0].name}.`),
    };
  },

  'cmp.same-pole'(P) {
    const { A, B } = P;
    const first = (S) => S.cars.find((car) => car.pos === 1);
    if (P.races || A.type !== 'Q' || B.type !== 'Q' || !first(A) || simple(first(A).name) !== simple(first(B)?.name)) return null;
    return {
      value: 1, about: [first(A).code], link: P.link,
      text: say(`Pole both times: ${first(A).name}.`, `Pole de fiecare dată: ${first(A).name}.`),
      detail: say(`${P.a}: ${lapTime(first(A).d.time)}. ${P.b}: ${lapTime(first(B).d.time)}.`, `${P.a}: ${lapTime(first(A).d.time)}. ${P.b}: ${lapTime(first(B).d.time)}.`),
    };
  },

  'cmp.passes'(P) {
    if (!P.races || !P.A.passes?.length || !P.B.passes?.length) return null;
    const [x, y] = [P.A.passes.length, P.B.passes.length];
    if (ratio(x, y) < 1.5) return null;
    const o = order(P, x, y);
    return {
      value: ratio(x, y), link: P.link,
      text: say(`${capital(PASSES(o.x).en)} on the road ${o.inBig.en}, ${o.y} ${o.inSmall.en}.`, `${capital(PASSES(o.x).ro)} pe pistă ${o.inBig.ro}, ${o.y} ${o.inSmall.ro}.`),
      detail: say(`${ratio(x, y).toFixed(1).replace('.0', '')} times as many.`, `De ${ratio(x, y).toFixed(1).replace('.0', '')} ori mai multe.`),
      draw: bars(P, x, y, String, say('passes on the road', 'depășiri pe pistă')),
    };
  },

  'cmp.stops'(P) {
    if (!P.races || !P.A.stops?.length || !P.B.stops?.length || P.A.red || P.B.red) return null;
    const [x, y] = [P.A.stops.length, P.B.stops.length];
    if (ratio(x, y) < 1.4) return null;
    const o = order(P, x, y);
    return {
      value: ratio(x, y), link: P.link,
      text: say(`${capital(STOPS(o.x).en)} ${o.inBig.en}, only ${o.y} ${o.inSmall.en}.`, `${capital(STOPS(o.x).ro)} ${o.inBig.ro}, doar ${o.y} ${o.inSmall.ro}.`),
      draw: bars(P, x, y, String, say('tyre changes', 'schimburi de pneuri')),
    };
  },

  'cmp.same-place'(P) {
    const same = P.twice.filter(([a, b]) => a.pos !== null && a.pos === b.pos);
    if (!P.same || same.length < 2) return null;
    return {
      value: same.length, about: same.map(([a]) => a.code), link: P.link,
      text: say(`${same.length} drivers got the same place both times: ${names(same.map(([a]) => `${a.name} (${a.pos})`)).en}.`, `${same.length} piloți au luat același loc de ambele dăți: ${names(same.map(([a]) => `${a.name} (${a.pos})`)).ro}.`),
    };
  },

  'cmp.up'(P) {
    const list = P.twice.filter(([a, b]) => a.pos !== null && b.pos !== null && a.pos - b.pos >= 5);
    const top = best(list, ([a, b]) => a.pos - b.pos);
    if (!top || !P.same) return null;
    const [a, b] = top;
    return {
      value: a.pos - b.pos, about: [b.code], link: P.link,
      text: say(`${b.name}: ${nth(a.pos)} ${P.inA.en}, ${nth(b.pos)} ${P.inB.en}.`, `${b.name}: locul ${a.pos} ${P.inA.ro}, locul ${b.pos} ${P.inB.ro}.`),
      detail: a.team !== b.team ? say(`First with ${a.team}, then with ${b.team}.`, `Întâi la ${a.team}, apoi la ${b.team}.`) : say(`Both times with ${b.team}.`, `De ambele dăți la ${b.team}.`),
      draw: { type: 'places', n: Math.max(P.A.cars.length, P.B.cars.length), from: a.pos, to: b.pos },
    };
  },

  'cmp.down'(P) {
    const list = P.twice.filter(([a, b]) => a.pos !== null && b.pos !== null && b.pos - a.pos >= 5 && a.pos > 1);
    const top = best(list, ([a, b]) => b.pos - a.pos);
    if (!top || !P.same) return null;
    const [a, b] = top;
    return {
      value: b.pos - a.pos, about: [b.code], link: P.link,
      text: say(`${b.name}: ${nth(a.pos)} ${P.inA.en}, but ${nth(b.pos)} ${P.inB.en}.`, `${b.name}: locul ${a.pos} ${P.inA.ro}, dar locul ${b.pos} ${P.inB.ro}.`),
      detail: a.team !== b.team ? say(`First with ${a.team}, then with ${b.team}.`, `Întâi la ${a.team}, apoi la ${b.team}.`) : say(`Both times with ${b.team}.`, `De ambele dăți la ${b.team}.`),
      draw: { type: 'places', n: Math.max(P.A.cars.length, P.B.cars.length), from: a.pos, to: b.pos },
    };
  },

  'cmp.winner-fate'(P) {
    const pair = P.races && P.twice.find(([a]) => a === P.A.winner);
    if (!pair) return null;
    const now = pair[1];
    if (now.pos !== null && now.pos < 5) return null;
    return {
      value: now.pos ?? P.B.cars.length, about: [now.code], link: P.link,
      text: now.pos === null
        ? say(`${now.name} won ${P.inA.en}. ${capital(P.inB.en)} there was no finish at all.`, `${now.name} a câștigat ${P.inA.ro}. ${capital(P.inB.ro)} n-a mai ajuns la sosire.`)
        : say(`${now.name} won ${P.inA.en} and finished ${nth(now.pos)} ${P.inB.en}.`, `${now.name} a câștigat ${P.inA.ro} și a terminat pe locul ${now.pos} ${P.inB.ro}.`),
    };
  },

  'cmp.same-winner'(P) {
    const { A, B } = P;
    if (!P.races || !A.winner || !B.winner || simple(A.winner.name) !== simple(B.winner.name)) return null;
    return {
      value: 1, about: [A.winner.code], link: P.link,
      text: say(`Two races, one winner: ${A.winner.name}.`, `Două curse, același nume pe primul loc: ${A.winner.name}.`),
      detail: known(A.second?.d.gap) && known(B.second?.d.gap)
        ? say(`By ${SECONDS(A.second.d.gap)} ${P.inA.en}, by ${SECONDS(B.second.d.gap)} ${P.inB.en}.`, `Cu ${SECONDS(A.second.d.gap)} ${P.inA.ro}, cu ${SECONDS(B.second.d.gap)} ${P.inB.ro}.`) : null,
    };
  },

  'cmp.podium'(P) {
    if (!P.races) return null;
    const [a, b] = [P.A, P.B].map((S) => S.placed.slice(0, 3).map((car) => simple(car.name)));
    if (a.length < 3 || b.length < 3) return null;
    const same = a.filter((name) => b.includes(name)).length;
    if (same === 1 || same === 2) return null;
    const list = (S) => names(S.placed.slice(0, 3).map((car) => car.name));
    return {
      value: same === 3 ? 2 : 1, about: P.B.placed.slice(0, 3).map((c) => c.code), link: P.link,
      text: same === 3
        ? say(`The same three drivers on both podiums: ${list(P.A).en}.`, `Aceiași trei piloți pe ambele podiumuri: ${list(P.A).ro}.`)
        : say(`Not one driver stood on both podiums.`, `Niciun nume comun pe cele două podiumuri.`),
      detail: same === 3 ? null : say(`${P.a}: ${list(P.A).en}. ${P.b}: ${list(P.B).en}.`, `${P.a}: ${list(P.A).ro}. ${P.b}: ${list(P.B).ro}.`),
    };
  },

  'cmp.margin'(P) {
    const [x, y] = [P.A.second?.d.gap, P.B.second?.d.gap];
    if (!P.races || !(x > 0) || !(y > 0) || ratio(x, y) < 3) return null;
    const o = order(P, x, y);
    return {
      value: ratio(x, y), about: [P.A.winner.code, P.B.winner.code], link: P.link,
      text: say(`Winning margin ${o.inBig.en}: ${SECONDS(o.x)}. ${capital(o.inSmall.en)}: ${SECONDS(o.y)}.`, `Avansul la sosire ${o.inBig.ro}: ${SECONDS(o.x)}. ${capital(o.inSmall.ro)}: ${SECONDS(o.y)}.`),
      draw: bars(P, x, y, (v) => SECONDS(v), say('winning margin', 'avansul la sosire')),
    };
  },

  'cmp.safety'(P) {
    if (!P.races || !P.both('flags', 'positions')) return null;
    const [x, y] = [P.A.behindCar(), P.B.behindCar()];
    if (Math.abs(x - y) < 5) return null;
    const o = order(P, x, y);
    return {
      value: Math.abs(x - y), link: P.link,
      text: say(`The safety car was out for ${LAPS(o.x).en} ${o.inBig.en} and ${o.y ? `for ${o.y}` : 'not at all'} ${o.inSmall.en}.`, `Safety car-ul a stat pe pistă ${LAPS(o.x).ro} ${o.inBig.ro} și ${o.y ? o.y : 'deloc'} ${o.inSmall.ro}.`),
      draw: bars(P, x, y, String, say('laps with a safety car', 'tururi cu safety car')),
    };
  },

  'cmp.heat'(P) {
    if (!P.both('weather')) return null;
    const [x, y] = [track(P.A), track(P.B)];
    if (!known(x) || !known(y) || Math.abs(x - y) < 6) return null;
    const o = order(P, x, y);
    return {
      value: Math.abs(x - y), link: P.link,
      text: say(`The asphalt was ${DEGREES(Math.abs(x - y))} warmer ${o.inBig.en} than ${o.inSmall.en}.`, `Asfaltul a fost cu ${DEGREES(Math.abs(x - y))} mai cald ${o.inBig.ro} decât ${o.inSmall.ro}.`),
      detail: say(`Median: ${DEGREES(x)} ${P.inA.en}, ${DEGREES(y)} ${P.inB.en}.`, `Mediana: ${DEGREES(x)} ${P.inA.ro}, ${DEGREES(y)} ${P.inB.ro}.`),
      draw: bars(P, x, y, (v) => DEGREES(v), say('track temperature', 'temperatura asfaltului')),
    };
  },

  'cmp.rain'(P) {
    if (!P.same || !P.races || !P.both('stints') || wetTyres(P.A) === wetTyres(P.B)) return null;
    const wet = wetTyres(P.A) ? P.inA : P.inB;
    const dry = wetTyres(P.A) ? P.inB : P.inA;
    return {
      value: 1, link: P.link,
      text: say(`Same track, other sky: rain tyres were needed ${wet.en}, not ${dry.en}.`, `Aceeași pistă, alt cer: ${wet.ro} a fost nevoie de pneuri de ploaie, ${dry.ro} nu.`),
    };
  },

  'cmp.retired'(P) {
    if (!P.races) return null;
    const count = (S) => S.cars.filter((car) => car.d.status === 'dnf').length;
    const [x, y] = [count(P.A), count(P.B)];
    if (Math.abs(x - y) < 4) return null;
    const o = order(P, x, y);
    return {
      value: Math.abs(x - y), link: P.link,
      text: say(`${o.x} cars gave up ${o.inBig.en}, ${o.y || 'none'} ${o.inSmall.en}.`, `${o.x} abandonuri ${o.inBig.ro}, ${o.y || 'niciunul'} ${o.inSmall.ro}.`),
      draw: bars(P, x, y, String, say('retirements', 'abandonuri')),
    };
  },

  'cmp.stop-median'(P) {
    if (!P.races || P.A.timed.length < 10 || P.B.timed.length < 10) return null;
    const [x, y] = [P.A, P.B].map((S) => middle(S.timed.map((p) => p.stop)));
    if (Math.abs(x - y) < 0.2) return null;
    const o = order(P, x, y);
    return {
      value: Math.abs(x - y), link: P.link,
      text: say(`The median tyre change took ${SECONDS(o.x, 1)} ${o.inBig.en} and ${SECONDS(o.y, 1)} ${o.inSmall.en}.`, `Un schimb de pneuri a durat, ca mediană, ${SECONDS(o.x, 1)} ${o.inBig.ro} și ${SECONDS(o.y, 1)} ${o.inSmall.ro}.`),
      draw: bars(P, x, y, (v) => SECONDS(v, 1), say('median tyre change', 'mediana schimbului de pneuri')),
    };
  },

  'cmp.softs'(P) {
    if (!P.races || !P.both('stints') || !P.same || wetTyres(P.A) || wetTyres(P.B)) return null;
    const part = (S) => { const all = S.cars.flatMap((car) => car.stints.map((s) => [s.compound, Math.min(s.to, car.done) - s.from + 1])); return sum(all.filter(([c]) => c === 'SOFT').map(([, n]) => n)) / sum(all.map(([, n]) => n)); };
    const [x, y] = [part(P.A), part(P.B)];
    if (Math.abs(x - y) < 0.1) return null;
    const o = order(P, x, y);
    return {
      value: Math.abs(x - y), link: P.link,
      text: say(`Softs covered ${PERCENT(o.x)} of all laps ${o.inBig.en} and ${PERCENT(o.y)} ${o.inSmall.en}.`, `Pe soft s-au făcut ${PERCENT(o.x)} din toate tururile ${o.inBig.ro} și ${PERCENT(o.y)} ${o.inSmall.ro}.`),
      draw: bars(P, x, y, PERCENT, say('laps on softs', 'tururi pe soft')),
    };
  },

  'cmp.trap'(P) {
    if (!P.same || !P.both('trap')) return null;
    const top = (S) => {
      const list = tops(S.cars.map((car) => ({ car, v: Math.max(0, ...car.laps.map((lap) => lap.v ?? 0)) })), (x) => x.v);
      return { v: list[0].v, who: few(list.map((x) => x.car.name)), codes: list.slice(0, 3).map((x) => x.car.code) };
    };
    const [a, b] = [top(P.A), top(P.B)];
    if (Math.abs(a.v - b.v) < 6) return null;
    const o = order(P, a.v, b.v);
    return {
      value: Math.abs(a.v - b.v), about: [...a.codes, ...b.codes], link: P.link,
      text: say(`The highest speed at the trap: ${KMH(o.x)} ${o.inBig.en}, ${KMH(o.y)} ${o.inSmall.en}.`, `Cea mai mare viteză la radar: ${KMH(o.x)} ${o.inBig.ro}, ${KMH(o.y)} ${o.inSmall.ro}.`),
      detail: say(`${P.a}: ${a.who.en}. ${P.b}: ${b.who.en}.`, `${P.a}: ${a.who.ro}. ${P.b}: ${b.who.ro}.`),
    };
  },

  'cmp.team'(P) {
    if (!P.races || !P.same) return null;
    const points = (S) => { const map = new Map(); for (const car of S.cars) if (car.team && known(car.d.points)) map.set(car.team, (map.get(car.team) ?? 0) + car.d.points); return map; };
    const [a, b] = [points(P.A), points(P.B)];
    const list = [...a].filter(([team]) => b.has(team)).map(([team, x]) => ({ team, x, y: b.get(team) }));
    const top = best(list, (t) => Math.abs(t.x - t.y));
    if (!top || Math.abs(top.x - top.y) < 15) return null;
    return {
      value: Math.abs(top.x - top.y), link: P.link,
      text: say(`${top.team}: ${POINTS(top.x).en} ${P.inA.en}, ${top.y} ${P.inB.en}.`, `${top.team}: ${POINTS(top.x).ro} ${P.inA.ro}, ${top.y} ${P.inB.ro}.`),
      detail: say('Both cars together.', 'Ambele mașini la un loc.'),
      draw: bars(P, top.x, top.y, String, say('points of the team', 'punctele echipei')),
    };
  },
};
