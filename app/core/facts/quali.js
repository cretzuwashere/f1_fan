// Facts about qualifying (and sprint qualifying), practice and testing, and about the key points of
// the telemetry (data/keypoints.json).
import { lapTime } from '../format.js';
import { share, until } from './past.js';
import { best, known, middle, sum, tops } from './read.js';
import { CARS, DRIVERS, KM, KMH, LAPS, PERCENT, RACES, SECONDS, capital, names, nth, say } from './words.js';

const ms = (t) => Math.round(t * 1000);
const timedCars = (S) => S.cars.filter((car) => known(car.d.time)).sort((a, b) => a.pos - b.pos);
/** Q1, Q2, Q3, or SQ1 to SQ3 before a sprint. */
const part = (S, k) => `${S.type}${k + 1}`;
const short = (metres) => (metres < 1 ? `${Math.round(metres * 100)}\u00a0cm` : `${metres.toFixed(metres < 10 ? 1 : 0)}\u00a0m`);
/** Rain or a drying track: the last part was slower than an earlier one by far, and times say nothing. */
const turned = (S) => { const last = inPart(S, 2)[0]; const early = Math.min(...[0, 1].flatMap((k) => inPart(S, k).slice(0, 1).map((x) => x.t))); return Boolean(last) && last.t - early > 1.5; };
/** The best time of each car in one part of qualifying, the quickest first. */
const inPart = (S, k) => S.cars.filter((car) => known(car.d.q?.[k])).map((car) => ({ car, t: car.d.q[k] })).sort((a, b) => a.t - b.t);

export const QUALI = {
  'quali.close'(S) {
    const [first, second] = timedCars(S);
    if (!second || first.pos !== 1 || second.pos !== 2 || !S.km) return null;
    const gap = second.d.time - first.d.time;
    if (gap < 0) return null;
    const metres = gap * (S.km * 1000 / second.d.time);
    return {
      value: gap, side: 'low', about: [first.code, second.code], link: S.link,
      text: gap === 0
        ? say(`${first.name} and ${second.name} drove the same time to the thousandth. Pole went to the one set first.`, `${first.name} și ${second.name} au scos același timp, la miime. Pole-ul a mers la timpul făcut mai devreme.`)
        : say(`Pole for ${first.name} by ${SECONDS(gap)}: ${short(metres)} at the average speed of the lap.`, `Pole pentru ${first.name}, la ${SECONDS(gap)}: ${short(metres)} la viteza medie a turului.`),
      detail: gap === 0 ? null : say(`Second: ${second.name}.`, `Pe locul 2: ${second.name}.`),
    };
  },

  'quali.clear'(S) {
    const [first, second] = timedCars(S);
    if (!second || first.pos !== 1) return null;
    const gap = second.d.time - first.d.time;
    const equal = timedCars(S).filter((car) => car !== first && car.d.time - second.d.time <= gap).length;
    if (gap < 0.2) return null;
    return {
      value: gap, about: [first.code, second.code], link: S.link,
      text: say(`${first.name} took pole by ${SECONDS(gap)}.${equal > 2 ? ` The next ${equal} drivers fit into the same gap.` : ''}`, `${first.name} a luat pole-ul cu ${SECONDS(gap)} avans.${equal > 2 ? ` În același interval au încăput următorii ${DRIVERS(equal).ro}.` : ''}`),
      detail: say(`Second: ${second.name}.`, `Pe locul 2: ${second.name}.`),
    };
  },

  'quali.ten'(S) {
    const list = inPart(S, 2);
    if (list.length < 10) return null;
    const spread = list[9].t - list[0].t;
    return {
      value: spread, side: 'low', about: [list[0].car.code, list[9].car.code], link: S.link,
      text: say(`In ${part(S, 2)} ten drivers fit into ${SECONDS(spread)}.`, `În ${part(S, 2)}, zece piloți au încăput în ${SECONDS(spread)}.`),
      detail: say(`From ${list[0].car.name} to ${list[9].car.name}.`, `De la ${list[0].car.name} la ${list[9].car.name}.`),
      draw: { type: 'bars', rows: list.slice(0, 10).map(({ car, t }) => ({ label: car.code, value: t - list[0].t, text: t === list[0].t ? lapTime(t) : `+${(t - list[0].t).toFixed(3)}`, color: car.color, strong: car === list[0].car })), note: say('behind pole', 'în spatele pole-ului') },
    };
  },

  'quali.twins'(S) {
    const list = timedCars(S);
    const i = list.findIndex((car, k) => list[k + 1] && ms(list[k + 1].d.time) === ms(car.d.time));
    if (i < 1) return null;
    const a = list[i];
    const equal = list.filter((car) => ms(car.d.time) === ms(a.d.time));
    const all = names(equal.map((car) => car.name));
    return {
      value: a.pos, side: 'low', about: equal.map((car) => car.code), link: S.link,
      text: say(`${all.en}: ${lapTime(a.d.time)} each, equal to the thousandth. ${capital(nth(a.pos))} went to the time that was set first.`, `${all.ro}: același timp, ${lapTime(a.d.time)}, egal la miime. Locul ${a.pos} l-a luat timpul făcut mai devreme.`),
    };
  },

  'quali.wrong-part'(S) {
    const last = inPart(S, 2);
    if (last.length < 5 || turned(S)) return null;
    const list = last.filter(({ car, t }) => known(car.d.q[1]) && car.d.q[1] < t).map(({ car, t }) => {
      const place = last.filter((x) => x.car !== car && x.t <= car.d.q[1]).length + 1;
      return { car, t, place, gain: car.pos - place };
    });
    const top = best(list, (x) => x.gain + 1 / (x.place + 1));
    if (!top || top.gain < 1) return null;
    const { car, t, place } = top;
    return {
      value: top.gain, about: [car.code], link: S.link,
      text: say(`${car.name} was ${SECONDS(t - car.d.q[1])} faster in ${part(S, 1)} than in ${part(S, 2)}. The same lap in ${part(S, 2)}: ${place === 1 ? 'pole' : nth(place)}. The real place: ${nth(car.pos)}.`, `${car.name} a mers în ${part(S, 1)} cu ${SECONDS(t - car.d.q[1])} mai repede decât în ${part(S, 2)}. Cu acel tur în ${part(S, 2)}: ${place === 1 ? 'pole' : `locul ${place}`}. Locul real: ${car.pos}.`),
    };
  },

  'quali.out-by'(S) {
    const list = [0, 1].flatMap((k) => {
      const on = S.cars.filter((car) => known(car.d.q?.[k + 1]) && known(car.d.q[k]));
      if (on.length < 5) return [];
      const cut = Math.max(...on.map((car) => car.d.q[k]));
      return S.cars.filter((car) => !known(car.d.q?.[k + 1]) && known(car.d.q?.[k]) && car.d.q[k] >= cut).map((car) => ({ car, k, gap: car.d.q[k] - cut }));
    });
    const top = best(list, (x) => -x.gap);
    if (!top || top.gap > 0.1) return null;
    const { car, k, gap } = top;
    return {
      value: gap, side: 'low', about: [car.code], link: S.link,
      text: gap === 0
        ? say(`${car.name} went out in ${part(S, k)} with the same time, to the thousandth, as the last car that went through.`, `${car.name} a rămas în ${part(S, k)} cu același timp, la miime, ca ultima mașină care a mers mai departe.`)
        : say(`${car.name} missed ${part(S, k + 1)} by ${SECONDS(gap)}.`, `${car.name} a ratat ${part(S, k + 1)} la ${SECONDS(gap)}.`),
      detail: say(`Place in qualifying: ${car.pos}.`, `Locul în calificări: ${car.pos}.`),
    };
  },

  'quali.mates-far'(S) {
    const pairs = matesOf(S).filter(([a, b]) => known(a.d.time) && known(b.d.time));
    const top = best(pairs, ([a, b]) => b.pos - a.pos);
    if (!top) return null;
    const [a, b] = top;
    if (b.pos - a.pos < 8) return null;
    return {
      value: b.pos - a.pos, about: [a.code, b.code], link: S.link,
      text: say(`Same car, another world: ${a.name} ${nth(a.pos)}, ${b.name} ${nth(b.pos)}, both ${a.team}.`, `Aceeași mașină, altă lume: ${a.name} pe ${a.pos}, ${b.name} pe ${b.pos}, ambele ${a.team}.`),
    };
  },

  'quali.mates-close'(S) {
    const list = matesOf(S).flatMap(([a, b]) => {
      const k = [2, 1, 0].find((i) => known(a.d.q?.[i]) && known(b.d.q?.[i]));
      return k === undefined ? [] : [{ a, b, k, gap: Math.abs(a.d.q[k] - b.d.q[k]) }];
    });
    const top = best(list, (x) => -x.gap);
    if (!top || top.gap > 0.05) return null;
    const { a, b, k, gap } = top;
    return {
      value: gap, side: 'low', about: [a.code, b.code], link: S.link,
      text: gap === 0
        ? say(`Team mates ${a.name} and ${b.name} drove the same time to the thousandth in ${part(S, k)}.`, `Cele două mașini ${a.team}, cu ${a.name} și ${b.name}, au scos același timp, la miime, în ${part(S, k)}.`)
        : say(`${SECONDS(gap)} between team mates ${a.name} and ${b.name} in ${part(S, k)}.`, `Diferența dintre cele două mașini ${a.team} în ${part(S, k)}: ${SECONDS(gap)}, ${a.name} și ${b.name}.`),
    };
  },

  'quali.no-sector'(S) {
    const [pole] = timedCars(S);
    if (!pole || pole.pos !== 1 || !S.has('sectors') || !pole.d.best?.lap || turned(S)) return null;
    const lap = pole.lap(pole.d.best.lap);
    // Every lap of the session counts, also the earlier ones of the driver on pole.
    const laps = S.cars.flatMap((car) => car.laps.filter((l) => !(l.fl & 64)).map((l) => ({ car, l })));
    const parts = ['s1', 's2', 's3'].map((s) => [...new Set(tops(laps.filter((x) => known(x.l[s])), (x) => -x.l[s]).map((x) => x.car))]);
    if (parts.some((p) => !p.length || p.includes(pole)) || ['s1', 's2', 's3'].some((s) => !known(lap?.[s]))) return null;
    const who = parts.map((p) => names(p.map((car) => car.name)));
    return {
      value: 1, about: [pole.code], link: S.link,
      text: say(`${pole.name} took pole without the best time in any of the three sectors.`, `${pole.name} a luat pole-ul fără cel mai bun timp în vreunul dintre cele trei sectoare.`),
      detail: say(`${who.map((w, i) => `Sector ${i + 1}: ${w.en}`).join('. ')}.`, `${who.map((w, i) => `Sectorul ${i + 1}: ${w.ro}`).join('. ')}.`),
    };
  },

  'quali.not-the-fastest'(S) {
    const [pole] = timedCars(S);
    const early = [0, 1].flatMap((k) => inPart(S, k).map((x) => ({ ...x, k })));
    const [top, ...same] = tops(early, (x) => -x.t);
    if (same.some((x) => x.car !== top.car)) return null;
    if (!pole || pole.pos !== 1 || !top || !known(pole.d.q?.[2]) || top.t >= pole.d.q[2] || turned(S)) return null;
    return {
      value: pole.d.q[2] - top.t, about: [top.car.code, pole.code], link: S.link,
      text: say(`The fastest lap of the day was not the pole lap: ${top.car.name} was ${SECONDS(pole.d.q[2] - top.t)} quicker in ${part(S, top.k)}.`, `Cel mai rapid tur al zilei n-a fost cel de pole: ${top.car.name} a mers cu ${SECONDS(pole.d.q[2] - top.t)} mai repede în ${part(S, top.k)}.`),
      detail: say(`${lapTime(top.t)} against ${lapTime(pole.d.q[2])} for pole.`, `${lapTime(top.t)}, față de ${lapTime(pole.d.q[2])} pentru pole.`),
    };
  },

  'quali.deleted'(S) {
    const [pole] = timedCars(S);
    if (!pole || pole.pos !== 1) return null;
    const list = S.cars.flatMap((car) => car.laps.filter((l) => l.fl & 64 && known(l.t) && l.t < pole.d.time).map((l) => ({ car, l })));
    const top = best(list, (x) => -x.l.t);
    if (!top || !S.has('messages') || turned(S)) return null;
    return {
      value: 1, about: [top.car.code, pole.code], link: S.link,
      text: say(`The quickest lap on paper does not count: ${top.car.name}, ${lapTime(top.l.t)}, was taken away. Pole was won with ${lapTime(pole.d.time)}.`, `Cel mai rapid tur nu se pune: ${top.car.name}, ${lapTime(top.l.t)}, șters. Pole-ul s-a câștigat cu ${lapTime(pole.d.time)}.`),
    };
  },

  'quali.first-part'(S) {
    const list = inPart(S, 0);
    if (list.length < 18 || S.cars.some((car) => car.laps.length && !known(car.d.q?.[0]))) return null;
    const near = list.filter((x) => x.t - list[0].t <= 1).length;
    if (near < 12) return null;
    const first = names(list.filter((x) => x.t === list[0].t).map((x) => x.car.name));
    return {
      value: near / list.length, about: [list[0].car.code, list[near - 1].car.code], link: S.link,
      text: say(`In ${part(S, 0)}, ${near} of ${list.length} cars were within one second.`, `În ${part(S, 0)}, ${near} din ${CARS(list.length).ro} au încăput într-o secundă.`),
      detail: say(`The best: ${first.en}, ${lapTime(list[0].t)}.`, `Cel mai bun timp: ${first.ro}, ${lapTime(list[0].t)}.`),
    };
  },

  'quali.sheet'(S) {
    // Two rows, two teams: the sheet looks like the order of the garages.
    const list = timedCars(S).slice(0, 10);
    if (list.length < 10 || list.some((car) => !car.team)) return null;
    let n = 0;
    while (n < 10 && list[n].team === list[n + 1].team) n += 2;
    if (n < 2) return null;
    const teams = Array.from({ length: n / 2 }, (_, i) => list[2 * i].team);
    return {
      value: n / 2, about: list.slice(0, n).map((c) => c.code), link: S.link,
      text: n === 2
        ? say(`The first two places for one team: ${teams[0]}, ${list[0].name} ahead of ${list[1].name}.`, `Primele două locuri, aceeași echipă: ${teams[0]}, cu ${list[0].name} și ${list[1].name}.`)
        : say(`The first ${n} came in pairs: ${names(teams).en}.`, `Primele ${n} mașini au venit două câte două: ${names(teams).ro}.`),
    };
  },

  'quali.grow'(S) {
    if (turned(S)) return null;
    const list = S.cars.filter((car) => known(car.d.q?.[0]) && known(car.d.q[2])).map((car) => {
      const was = inPart(S, 0).findIndex((x) => x.car === car) + 1;
      return { car, was, gain: was - car.pos };
    });
    const top = best(list, (x) => x.gain);
    if (!top || top.gain < 7) return null;
    const { car, was } = top;
    return {
      value: top.gain, about: [car.code], link: S.link,
      text: say(`${car.name} was only ${nth(was)} in ${part(S, 0)} and ended up ${nth(car.pos)}.`, `${car.name}: abia locul ${was} în ${part(S, 0)}, la final locul ${car.pos}.`),
    };
  },

  'quali.pole-count'(S) {
    const [pole] = timedCars(S);
    const race = S.type === 'Q' && S.H ? S.H.at(S.year, S.timing.round) : null;
    if (!pole || pole.pos !== 1 || !race || S.H.find(pole.name) !== race.pole) return null;
    const n = until(S.H.poles.get(race.pole), race.i);
    const counts = [...S.H.poles].map(([id, list]) => ({ id, n: until(list, race.i) })).filter((x) => x.n);
    const same = counts.filter((x) => x.n === n && x.id !== race.pole);
    const first = n === 1;
    if (!first && (n < 3 || !same.length || same.length > 2)) return null;
    return {
      p: first ? share(S.H.races.slice(0, race.i + 1), (r) => S.H.poles.get(r.pole)?.[0] === r.i) : counts.filter((x) => x.n >= n).length / counts.length,
      about: [pole.code], link: { id: 'facts', params: { d: race.pole } },
      text: first
        ? say(`The first pole for ${pole.name}, driver number ${counts.length} to take one since 1950.`, `Primul pole pentru ${pole.name}, pilotul cu numărul ${counts.length} care reușește asta din 1950 încoace.`)
        : say(`Pole number ${n} for ${pole.name}: now level with ${names(same.map((x) => S.H.driver(x.id))).en}.`, `Pole-ul cu numărul ${n} pentru ${pole.name}: exact câte ${same.length > 1 ? 'au' : 'are'} ${names(same.map((x) => S.H.driver(x.id))).ro}.`),
    };
  },
};

/** "al 21-lea", for places from the second on. */
const nthTime = (n) => `al ${n}-lea`;

/** Team mates who both took part, the better placed first. */
function matesOf(S) {
  const teams = new Map();
  for (const car of S.cars) if (car.team && car.pos !== null) teams.set(car.team, [...(teams.get(car.team) ?? []), car]);
  return [...teams.values()].filter((list) => list.length === 2).map((list) => list.sort((a, b) => a.pos - b.pos));
}

export const PRACTICE = {
  'practice.busy'(S) {
    const top = tops(S.cars, (car) => car.done);
    if (!S.km || !top.length || top.length > 3 || top[0].done < 10) return null;
    const { done } = top[0];
    const who = names(top.map((car) => car.name));
    return {
      value: done, about: top.map((car) => car.code), link: S.link,
      text: top.length === 1
        ? say(`${who.en} drove the most: ${LAPS(done).en}, ${KM(done * S.km)}.`, `Cel mai mult a mers ${who.ro}: ${LAPS(done).ro}, ${KM(done * S.km)}.`)
        : say(`${who.en} drove the most: ${LAPS(done).en} each, ${KM(done * S.km)}.`, `Cel mai mult au mers ${who.ro}: câte ${LAPS(done).ro}, ${KM(done * S.km)}.`),
      draw: { type: 'bars', rows: [...S.cars].sort((a, b) => b.done - a.done).slice(0, 6).map((car) => ({ label: car.code, value: car.done, color: car.color, strong: car.done === done })), note: say('laps', 'tururi') },
    };
  },

  'practice.together'(S) {
    if (!S.km) return null;
    const all = sum(S.cars.map((car) => car.done));
    if (all * S.km < 610) return null;
    return {
      value: all, link: S.link,
      text: say(`Together they drove ${LAPS(all).en}, ${KM(all * S.km)}: enough for ${Math.floor(all * S.km / 305)} races of 305 km.`, `Împreună au făcut ${LAPS(all).ro}, adică ${KM(all * S.km)}: cât ${RACES(Math.floor(all * S.km / 305)).ro} de câte 305 km.`),
    };
  },

  'practice.close'(S) {
    const list = timedCars(S);
    if (list.length < 10) return null;
    const gap = list[9].d.time - list[0].d.time;
    return {
      value: gap, side: 'low', about: [list[0].code, list[9].code], link: S.link,
      text: say(`The first ten were within ${SECONDS(gap)}.`, `Primii zece au încăput în ${SECONDS(gap)}.`),
      detail: say(`From ${list[0].name} to ${list[9].name}.`, `De la ${list[0].name} la ${list[9].name}.`),
    };
  },

  'practice.clear'(S) {
    const [first, second] = timedCars(S);
    const gap = second ? second.d.time - first.d.time : 0;
    if (!(ms(gap) > 0)) return null;
    return {
      value: gap, about: [first.code, second.code], link: S.link,
      text: say(`${first.name} was ${SECONDS(gap)} faster than anybody else.`, `${first.name} a fost pe primul loc cu ${SECONDS(gap)} avans.`),
      detail: say(`Next: ${second.name}.`, `Următorul timp: ${second.name}.`),
    };
  },

  'practice.twins'(S) {
    const list = timedCars(S);
    const i = list.findIndex((car, k) => list[k + 1] && ms(list[k + 1].d.time) === ms(car.d.time));
    if (i < 0) return null;
    const a = list[i];
    const equal = list.filter((car) => ms(car.d.time) === ms(a.d.time));
    const all = names(equal.map((car) => car.name));
    return {
      value: a.pos, side: 'low', about: equal.map((car) => car.code), link: S.link,
      text: say(`${all.en} ended the session with the same best lap to the thousandth: ${lapTime(a.d.time)}.`, `${all.ro} au încheiat sesiunea cu același timp, la miime: ${lapTime(a.d.time)}.`),
    };
  },

  'practice.spread'(S) {
    if (!S.has('trap')) return null;
    const list = S.cars.map((car) => ({ car, v: Math.max(0, ...car.laps.map((l) => l.v ?? 0)) })).filter((x) => x.v).sort((a, b) => b.v - a.v);
    if (list.length < 10 || list[0].v === list[1].v || list[0].car.pos === null || list[0].car.pos < 8) return null;
    return {
      value: list[0].car.pos, about: [list[0].car.code], link: S.link,
      text: say(`${list[0].car.name} had the highest speed at the trap, ${KMH(list[0].v)}, and only the ${nth(list[0].car.pos)} time.`, `${list[0].car.name} a avut cea mai mare viteză la radar, ${KMH(list[0].v)}, și abia ${nthTime(list[0].car.pos)} timp.`),
    };
  },
};

/** What the telemetry of qualifying says: `row` is one line of data/keypoints.json, `rows` all of them. */
export const KEYS = {
  'key.pole-step'({ row, rows, link }) {
    const old = row.previous;
    if (!old || !known(old.poleDelta) || row.rain || old.rain || Math.abs(old.poleDelta) < 0.3) return null;
    const dry = rows.filter((r) => r.previous && !r.rain && !r.previous.rain && known(r.previous.poleDelta));
    const slower = old.poleDelta > 0;
    const size = Math.abs(old.poleDelta);
    return {
      p: share(dry, (r) => r.year === row.year && Math.abs(r.previous.poleDelta) >= size) || 1 / (dry.length + 1), about: [row.pole.code], link,
      text: slower
        ? say(`Pole was ${SECONDS(size)} slower than a year before on the same track.`, `Pole-ul a fost cu ${SECONDS(size)} mai lent decât cu un an înainte, pe aceeași pistă.`)
        : say(`Pole was ${SECONDS(size)} faster than a year before on the same track.`, `Pole-ul a fost cu ${SECONDS(size)} mai rapid decât cu un an înainte, pe aceeași pistă.`),
      detail: say(`${row.pole.name}, ${lapTime(row.pole.time)}. Both sessions were dry.`, `${row.pole.name}, ${lapTime(row.pole.time)}. Ambele sesiuni pe uscat.`),
    };
  },

  'key.trap'({ row, S, link }) {
    const car = S?.cars.find((c) => c.code === row.vmax?.code);
    if (!car || car.pos === null || car.pos < 8) return null;
    return {
      value: car.pos, about: [car.code], link,
      // The file names one driver only: whether somebody else was just as fast is not known.
      text: say(`On the best lap of each driver in qualifying, nobody was faster at any point than ${car.name}: ${KMH(row.vmax.speed)}. Place: ${car.pos}.`, `Pe cel mai bun tur al fiecărui pilot din calificări, nimeni n-a atins o viteză mai mare decât ${car.name}: ${KMH(row.vmax.speed)}. Locul: ${car.pos}.`),
    };
  },

  'key.fade'({ row, rows, link }) {
    const loss = row.fade?.loss;
    const known_ = rows.filter((r) => known(r.fade?.loss));
    if (!known(loss) || loss < 15 || row.rain) return null;
    const old = row.previous?.fade?.loss;
    return {
      p: share(known_, (r) => r.fade.loss >= loss), about: [], link: { id: 'battery', params: { circuit: row.circuit } },
      text: say(`With the pedal flat on the floor, the first ten cars typically lost ${KMH(loss)} somewhere on the lap.`, `Cu accelerația la podea, primele zece mașini au pierdut, ca mediană, ${KMH(loss)} undeva pe tur.`),
      detail: known(old) ? say(`A year before: ${KMH(old)}. Median of the best laps, telemetry of qualifying.`, `Cu un an înainte: ${KMH(old)}. Mediana celor mai bune tururi, din telemetria calificărilor.`) : null,
    };
  },

  'key.flat-out'({ row, rows, link }) {
    if (!known(row.full) || row.rain) return null;
    const list = rows.filter((r) => known(r.full) && !r.rain);
    const high = row.full >= middle(list.map((r) => r.full));
    return {
      p: share(list, (r) => (high ? r.full >= row.full : r.full <= row.full)), about: [], link,
      text: say(`The first ten spent ${PERCENT(row.full)} of the lap flat out${high ? '' : ', and that was all'}.`, `Primii zece au mers ${PERCENT(row.full)} din timpul unui tur cu accelerația la podea${high ? '' : ', nu mai mult'}.`),
      detail: say(`Median of ${list.length} dry qualifying sessions here: ${PERCENT(middle(list.map((r) => r.full)))}.`, `Mediana celor ${list.length}${list.length % 100 >= 20 ? ' de' : ''} calificări pe uscat din aplicație: ${PERCENT(middle(list.map((r) => r.full)))}.`),
    };
  },

  'key.coast'({ row, rows, link }) {
    if (!known(row.coast) || row.rain || row.coast < 1) return null;
    const list = rows.filter((r) => known(r.coast) && !r.rain);
    return {
      p: share(list, (r) => r.coast >= row.coast), about: [], link,
      text: say(`For ${SECONDS(row.coast, 1)} of a lap the first ten touched neither pedal.`, `Timp de ${SECONDS(row.coast, 1)} pe tur, primii zece n-au atins nicio pedală.`),
      detail: say(`Median of the best laps. The usual here: ${SECONDS(middle(list.map((r) => r.coast)), 1)}.`, `Mediana celor mai bune tururi. De obicei: ${SECONDS(middle(list.map((r) => r.coast)), 1)}.`),
    };
  },
};
