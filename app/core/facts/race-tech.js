// Facts about everything around the driving: stops, tyres, flags, stewards, weather, radio, points.
import { neutralBetween } from './race-order.js';
import { best, known, middle, range, sum, tops } from './read.js';
import {
  CARS, DEGREES, DRIVERS, KM, KMH, LAPS, MESSAGES, METRES, MINUTES, PERCENT, POINTS, SECONDS, STOPS, TIMES, TYRE, capital, de, duration,
  names, nth, say, tyreWord, tyres,
} from './words.js';

/** How it ended for a car: with a place, with a place but no flag, or not at all. */
export const finished = (car) => {
  if (car.pos === null) return say('It did not end with a finish.', 'La sosire n-a mai ajuns.');
  return car.flag ? say(`At the flag: ${nth(car.pos)}.`, `La sosire: locul ${car.pos}.`)
    : say(`Classified ${nth(car.pos)}, without reaching the flag.`, `În clasament: locul ${car.pos}, fără să ajungă la sosire.`);
};
/** Kilometres a second, on average over the race; null when a red flag stopped the clock of the road. */
const roadSpeed = (S) => (S.distance && !S.red && known(S.winner?.d.time) ? S.distance / S.winner.d.time : null);

/** Time penalties the stewards announced: [{ at, num, seconds }]. "PENALTY SERVED" repeats an old one. */
const penaltiesOf = (S) => S.timing.messages
  .map((m) => ({ at: m.at, num: m.num, seconds: Number(/STEWARDS: (\d+) SECOND TIME PENALTY FOR CAR/.exec(m.text ?? '')?.[1] ?? NaN) }))
  .filter((p) => known(p.seconds) && p.num !== null);

export const stop = {
  'stop.slowest'(S) {
    const given = penaltiesOf(S);
    // A penalty can be served standing still before the wheels are changed; that is not a slow stop.
    const clean = S.timed.filter((p) => !given.some((g) => g.num === p.car.num && g.at < p.at + 60));
    const long = tops(clean, (p) => p.stop);
    const slow = long[0];
    if (!slow || S.timed.length < 10 || slow.stop < 4) return null;
    let k = 0;
    while (k < S.timed.length && sum(S.timed.slice(0, k + 1).map((p) => p.stop)) <= slow.stop) k += 1;
    if (k <= 2 && long.length > 3) return null;
    // "The longest of the race" only when every stop is known and none was left out for a penalty.
    const left = S.timed.at(-1).stop > slow.stop;
    const of = say(S.allTimed ? 'of the race' : 'with a known time', S.allTimed ? 'al cursei' : 'cu timp cunoscut');
    const extra = say(left ? ', served penalties left out' : '', left ? ', fără opririle cu penalizare' : '');
    const all = say(names(long.map((p) => `${p.car.name} (lap ${p.lap})`)).en, names(long.map((p) => `${p.car.name} (turul ${p.lap})`)).ro);
    const speed = roadSpeed(S);
    const lost = slow.stop - S.timed[0].stop;
    return {
      value: slow.stop, about: k > 2 ? [slow.car.code] : [...new Set(long.map((p) => p.car.code))], link: S.link,
      text: k > 2
        ? say(`${slow.car.name} stood still for ${SECONDS(slow.stop, 1)} on lap ${slow.lap}: longer than the ${k} quickest stops ${of.en} put together.`, `${slow.car.name} a stat pe loc ${SECONDS(slow.stop, 1)} în turul ${slow.lap}: mai mult decât cele mai rapide ${k} opriri ${S.allTimed ? 'ale cursei' : 'cu timp cunoscut'} la un loc.`)
        : long.length > 1
          ? say(`The longest tyre changes ${of.en}${extra.en}: ${all.en}, ${SECONDS(slow.stop, 1)} each.`, `Cele mai lungi schimburi de pneuri ${S.allTimed ? 'ale cursei' : 'cu timp cunoscut'}${extra.ro}: ${all.ro}, câte ${SECONDS(slow.stop, 1)}.`)
          : say(`The longest tyre change ${of.en}${extra.en}: ${slow.car.name}, ${SECONDS(slow.stop, 1)} on lap ${slow.lap}.`, `Cel mai lung schimb de pneuri ${of.ro}${extra.ro}: ${slow.car.name}, ${SECONDS(slow.stop, 1)}, în turul ${slow.lap}.`),
      detail: speed
        ? say(`Against the quickest one (${SECONDS(S.timed[0].stop, 1)}) that is ${METRES(Math.round(lost * speed * 100) * 10)} on the road at the average speed of the race.`, `Față de cea mai rapidă (${SECONDS(S.timed[0].stop, 1)}), asta înseamnă ${METRES(Math.round(lost * speed * 100) * 10)} pe pistă, la viteza medie a cursei.`)
        : long.length > 1 && k <= 2 ? null : finished(slow.car),
      draw: { type: 'bars', rows: [S.timed[0], slow].map((p) => ({ label: p.car.code, value: p.stop, text: SECONDS(p.stop, 1), color: p.car.color, strong: p === slow })), note: say('standing still', 'timp pe loc') },
    };
  },

  'stop.quickest'(S) {
    const [quick, next] = S.timed;
    const speed = roadSpeed(S);
    if (!quick || S.timed.length < 10 || !speed || quick.stop === next.stop) return null;
    const n = S.timed.length;
    const of = S.allTimed ? say('', '') : say(` of the ${n} with a known time`, ` dintre cele ${n} cu timp cunoscut`);
    return {
      value: quick.stop, side: 'low', about: [quick.car.code], link: S.link,
      text: say(`The quickest stop${of.en}: ${SECONDS(quick.stop, 1)}, ${quick.car.name}, lap ${quick.lap}. At the average speed of the race a car covers ${METRES(quick.stop * speed * 1000)} in that time.`, `Cea mai rapidă oprire${of.ro}: ${SECONDS(quick.stop, 1)}, ${quick.car.name}, turul ${quick.lap}. În timpul acesta, la viteza medie a cursei, o mașină face ${METRES(quick.stop * speed * 1000)}.`),
      detail: say(`Team: ${quick.car.team}.`, `Echipa: ${quick.car.team}.`),
    };
  },

  'stop.total'(S) {
    if (!S.has('stops') || S.stops.length < 10 || S.stops.length !== S.timed.length) return null;
    const total = sum(S.timed.map((p) => p.stop));
    return {
      value: total, link: S.link,
      text: say(`All ${STOPS(S.stops.length).en} of the race together: ${duration(total)} of standing still.`, `Toate cele ${STOPS(S.stops.length).ro} ale cursei, la un loc: ${duration(total)} de stat pe loc.`),
      detail: say(`The median one took ${SECONDS(middle(S.timed.map((p) => p.stop)), 1)}.`, `Mediana unui schimb: ${SECONDS(middle(S.timed.map((p) => p.stop)), 1)}.`),
    };
  },

  'stop.no-lane'(S) {
    // Behind a safety car the field closes up again, and the seconds lost in the pits come back.
    if (!S.has('pits', 'flags') || S.neutrals.some((f) => f.kind !== 'VSC') || S.starts.length || !S.winner || S.type !== 'R') return null;
    const list = S.placed.filter((car) => known(car.d.time) && car.pits.every((p) => known(p.lane) && p.lane < 120))
      .map((car) => ({ car, lane: sum(car.pits.map((p) => p.lane)) })).map((x) => ({ ...x, time: x.car.d.time - x.lane })).sort((a, b) => a.time - b.time);
    // Everybody who finished on the lead lap has to be known, or the "winner" may be the wrong one.
    if (list.length < 3 || list.length !== S.placed.filter((car) => known(car.d.time)).length || list[0].car === S.winner) return null;
    const own = list.find((x) => x.car === S.winner);
    const [first] = list;
    if (own.time - first.time < 0.1) return null;
    return {
      value: own.time - first.time, about: [first.car.code, S.winner.code], link: S.link,
      text: say(`Take away the time spent in the pit lane, and the race goes to ${first.car.name}, not ${S.winner.name}, by ${SECONDS(own.time - first.time, 1)}.`, `Dacă scoatem timpul petrecut pe linia boxelor, cursa e câștigată de ${first.car.name}, nu de ${S.winner.name}, cu ${SECONDS(own.time - first.time, 1)}.`),
      detail: say(`In the pit lane: ${first.car.name} ${SECONDS(first.lane, 1)}, ${S.winner.name} ${SECONDS(own.lane, 1)}. In the real race ${first.car.name} was ${nth(first.car.pos)}.`, `Pe linia boxelor: ${first.car.name} ${SECONDS(first.lane, 1)}, ${S.winner.name} ${SECONDS(own.lane, 1)}. În cursa adevărată, ${first.car.name} a ieșit pe locul ${first.car.pos}.`),
    };
  },

  'stop.rush'(S) {
    if (!S.stops?.length) return null;
    const count = range(1, S.laps).map((n) => new Set(S.stops.filter((p) => p.lap === n).map((p) => p.car)).size);
    const most = Math.max(...count);
    const lap = count.indexOf(most) + 1;
    if (most < 5 || count.lastIndexOf(most) + 1 !== lap) return null;
    const why = neutralBetween(S, lap - 2, lap);
    return {
      value: most, link: S.link,
      text: say(`On lap ${lap}, ${most} cars came in for tyres at once.`, `În turul ${lap} au intrat la boxe pentru pneuri ${CARS(most).ro} deodată.`),
      detail: why ? say(`The reason: ${why.en}.`, `Motivul: ${why.ro}.`) : null,
      draw: { type: 'laps', values: count, marks: [lap], note: say('tyre changes, lap by lap', 'schimburi de pneuri, tur cu tur') },
    };
  },

  'stop.most'(S) {
    if (!S.stops) return null;
    const count = (car) => car.pits.filter((p) => p.kind === 'tyres').length;
    const car = best(S.home, (c) => count(c) - c.pos / 100);
    if (!car || count(car) < 3) return null;
    return {
      value: count(car), about: [car.code], link: S.link,
      text: say(`${car.name} came in for tyres ${TIMES(count(car)).en} and finished ${nth(car.pos)}.`, `${car.name} a oprit pentru pneuri ${TIMES(count(car)).ro} și a terminat pe locul ${car.pos}.`),
      draw: stints(S, [car]),
    };
  },

  'stop.none'(S) {
    if (!S.has('pits', 'stints') || S.type !== 'R') return null;
    const car = S.home.find((c) => c.pits.length === 0 && c.stints.length === 1 && c.stints[0].compound);
    if (!car) return null;
    return {
      value: 1, about: [car.code], link: S.link,
      text: say(`${car.name} finished ${nth(car.pos)} without coming in once: ${LAPS(car.done).en} on one set of ${tyres(car.stints[0].compound).en}.`, `${car.name} a terminat pe locul ${car.pos} fără nicio oprire: ${LAPS(car.done).ro} cu un singur set de ${tyres(car.stints[0].compound).ro}.`),
      draw: stints(S, [car]),
    };
  },

  'stop.unlucky'(S) {
    if (!S.stops || !S.has('flags')) return null;
    const list = S.neutrals.filter((f) => f.kind !== 'RED' && f.lap0 > 1).flatMap((f) => {
      const lucky = new Set(S.stops.filter((p) => known(p.at) && p.at >= f.from && p.at <= f.to).map((p) => p.car));
      return S.stops.filter((p) => known(p.at) && p.at < f.from && f.from - p.at < 180 && !lucky.has(p.car))
        .map((p) => ({ p, f, lucky: lucky.size, wait: f.from - p.at }));
    });
    const top = best(list.filter((x) => x.lucky >= 4), (x) => x.lucky - x.wait / 1000);
    if (!top) return null;
    const { p, f, lucky, wait } = top;
    return {
      value: wait, side: 'low', about: [p.car.code], link: S.link,
      text: say(`${p.car.name} came in for tyres ${duration(wait)} before the ${f.kind === 'SC' ? '' : 'virtual '}safety car. ${capital(CARS(lucky).en)} stopped behind it.`, `${p.car.name} a oprit pentru pneuri cu ${duration(wait)} înainte să iasă safety car-ul${f.kind === 'SC' ? '' : ' virtual'}. Sub el au oprit apoi ${CARS(lucky).ro}.`),
      detail: say(`Lap ${p.lap}. ${finished(p.car).en}`, `Turul ${p.lap}. ${finished(p.car).ro}`),
    };
  },

  'stop.late'(S) {
    if (!S.stops || S.type !== 'R') return null;
    const late = best(S.stops.filter((p) => p.car.pos !== null && p.car.done === S.laps && p.lap >= S.laps - 5), (p) => p.lap - p.car.pos / 100);
    if (!late) return null;
    const left = S.laps - late.lap;
    if (left < 1) return null;
    return {
      value: left, side: 'low', about: [late.car.code], link: S.link,
      text: say(`${late.car.name} changed tyres with ${LAPS(left).en} to go.`, `${late.car.name} a schimbat pneurile cu ${LAPS(left).ro} înainte de final.`),
      detail: finished(late.car),
    };
  },

  'stop.few'(S) {
    if (!S.stops || S.type !== 'R' || !S.has('stints') || S.red) return null;
    const n = S.stops.length;
    if (!n || n > S.placed.length * 1.2) return null;
    return {
      value: n / S.placed.length, side: 'low', link: S.link,
      text: say(`${capital(CARS(S.placed.length).en)} at the finish and only ${STOPS(n).en} in the whole race.`, `${capital(CARS(S.placed.length).ro)} la sosire și doar ${STOPS(n).ro} în toată cursa.`),
    };
  },
};

function stints(S, cars) {
  return {
    type: 'stints', total: S.laps, note: null,
    rows: cars.map((car) => ({ label: car.code, stints: car.stints.map((s) => ({ compound: s.compound, from: s.from, to: Math.min(s.to, car.done) })) })),
  };
}

const plan = (car) => car.stints.map((s) => s.compound).join('-');
const planWords = (car) => say(car.stints.map((s) => tyreWord(s.compound).en).join(', '), car.stints.map((s) => tyreWord(s.compound).ro).join(', '));
const allStints = (S) => S.cars.flatMap((car) => car.stints.filter((s) => s.compound).map((s) => ({ ...s, car, laps: Math.min(s.to, car.done) - s.from + 1 })));

export const tyre = {
  'tyre.longest'(S) {
    if (!S.has('stints') || S.type !== 'R') return null;
    const top = best(allStints(S), (s) => s.laps);
    if (!top || top.laps < S.laps * 0.5) return null;
    return {
      value: top.laps / S.laps, about: [top.car.code], link: S.link,
      text: S.km
        ? say(`${top.car.name} drove ${top.laps} of the ${LAPS(S.laps).en} on one set of ${tyres(top.compound).en}: ${KM(top.laps * S.km)}.`, `${top.car.name} a făcut ${top.laps} din cele ${LAPS(S.laps).ro} cu un singur set de ${tyres(top.compound).ro}: ${KM(top.laps * S.km)}.`)
        : say(`${top.car.name} drove ${top.laps} of the ${LAPS(S.laps).en} on one set of ${tyres(top.compound).en}.`, `${top.car.name} a făcut ${top.laps} din cele ${LAPS(S.laps).ro} cu un singur set de ${tyres(top.compound).ro}.`),
      detail: top.age ? say(`The set already had ${LAPS(top.age).en} in it before. ${finished(top.car).en}`, `Setul avea deja ${LAPS(top.age).ro} la activ. ${finished(top.car).ro}`) : finished(top.car),
      draw: stints(S, [top.car]),
    };
  },

  'tyre.softs'(S) {
    if (!S.has('stints') || S.type !== 'R') return null;
    const softs = allStints(S).filter((s) => s.compound === 'SOFT');
    const top = best(softs, (s) => s.laps);
    if (!top || softs.length < 3 || top.laps < S.laps * 0.2) return null;
    return {
      value: top.laps / S.laps, about: [top.car.code], link: S.link,
      text: say(`${top.car.name} made one set of softs last ${LAPS(top.laps).en}.`, `${top.car.name} a ținut un set de pneuri soft ${LAPS(top.laps).ro}.`),
      detail: say(`The median stint on softs in this race: ${LAPS(Math.round(middle(softs.map((s) => s.laps)))).en}. ${finished(top.car).en}`, `Mediana unui stint pe soft în această cursă: ${LAPS(Math.round(middle(softs.map((s) => s.laps)))).ro}. ${finished(top.car).ro}`),
      draw: stints(S, [top.car]),
    };
  },

  'tyre.odd-one'(S) {
    if (!S.has('stints', 'grid')) return null;
    const starters = S.starters.filter((car) => car.stints[0]);
    if (starters.length < 12 || starters.some((car) => !car.stints[0].compound)) return null;
    const alone = starters.filter((car) => starters.filter((c) => c.stints[0].compound === car.stints[0].compound).length === 1 && car.flag);
    const car = best(alone, (c) => S.start(c) - c.pos);
    if (!car) return null;
    const gain = S.start(car) - car.pos;
    if (gain < 1) return null;
    return {
      value: gain, about: [car.code], link: S.link,
      text: say(`${car.name} was the only one to start on ${tyres(car.stints[0].compound).en}. ${car.grid === 0 ? 'From the pit lane' : `From ${nth(car.grid)}`} up to ${nth(car.pos)}.`, `O singură mașină a pornit pe ${tyres(car.stints[0].compound).ro}: ${car.name}. ${car.grid === 0 ? 'De la boxe' : `De pe locul ${car.grid}`} a ajuns pe ${car.pos}.`),
      draw: stints(S, [car]),
    };
  },

  'tyre.same-plan'(S) {
    if (!S.has('stints') || S.type !== 'R') return null;
    const list = S.placed.filter((car) => car.stints.length && car.stints.every((s) => s.compound));
    if (list.length < 10 || list.length < S.placed.length) return null;
    const count = new Map();
    for (const car of list) count.set(plan(car), (count.get(plan(car)) ?? 0) + 1);
    const top = Math.max(...count.values());
    const car = list.find((c) => count.get(plan(c)) === top);
    if (top < list.length * 0.4) return null;
    return {
      value: top / list.length, link: S.link,
      text: say(`${top} of the ${CARS(list.length).en} at the finish had the same idea about tyres: ${planWords(car).en}.`, `${top} din cele ${CARS(list.length).ro} de la sosire au avut aceeași idee la pneuri: ${planWords(car).ro}.`),
      draw: stints(S, [car]),
    };
  },

  'tyre.plans'(S) {
    if (!S.has('stints') || S.type !== 'R') return null;
    const list = S.placed.filter((car) => car.stints.length && car.stints.every((s) => s.compound));
    if (list.length < 10 || list.length < S.placed.length) return null;
    const plans = new Set(list.map(plan)).size;
    if (plans < 6) return null;
    return {
      value: plans / list.length, link: S.link,
      text: say(`${capital(CARS(list.length).en)} at the finish, ${plans} different tyre plans.`, `${capital(CARS(list.length).ro)} la sosire, ${plans} strategii de pneuri diferite.`),
      detail: say('Counted by the order of the compounds.', 'Numărate după ordinea compușilor.'),
      draw: stints(S, S.placed.slice(0, 3)),
    };
  },

  'tyre.winner-alone'(S) {
    const { winner } = S;
    if (!S.has('stints') || S.type !== 'R' || !winner || winner.stints.some((s) => !s.compound) || !winner.stints.length) return null;
    const others = S.placed.filter((car) => car !== winner);
    if (others.some((car) => car.stints.some((s) => !s.compound)) || others.some((car) => plan(car) === plan(winner))) return null;
    return {
      value: 1, about: [winner.code], link: S.link,
      text: say(`Nobody else at the finish had driven the winning tyre plan of ${winner.name}: ${planWords(winner).en}.`, `Strategia câștigătoare a fost unică printre mașinile de la sosire: ${winner.name}, ${planWords(winner).ro}.`),
      draw: stints(S, S.placed.slice(0, 3)),
    };
  },

  'tyre.unused'(S) {
    if (!S.has('stints') || S.type !== 'R' || S.wet || S.cars.some((car) => car.stints.some((s) => !s.compound))) return null;
    const used = new Set(allStints(S).map((s) => s.compound));
    const left = ['SOFT', 'MEDIUM', 'HARD'].filter((c) => !used.has(c));
    if (left.length !== 1) return null;
    return {
      value: 1, link: S.link,
      text: say(`Nobody drove a single lap on ${tyres(left[0]).en}.`, `Niciun tur, al nimănui, pe ${tyres(left[0]).ro}.`),
      detail: say(`Laps on ${tyreWord([...used][0]).en} and ${tyreWord([...used][1]).en}: ${[...used].map((c) => sum(allStints(S).filter((s) => s.compound === c).map((s) => s.laps))).join(' and ')}.`, `Tururi pe ${tyreWord([...used][0]).ro} și ${tyreWord([...used][1]).ro}: ${[...used].map((c) => sum(allStints(S).filter((s) => s.compound === c).map((s) => s.laps))).join(' și ')}.`),
    };
  },

  'tyre.zoo'(S) {
    if (!S.has('stints')) return null;
    const used = Object.keys(TYRE).filter((c) => allStints(S).some((s) => s.compound === c && s.laps > 0));
    if (used.length < 4) return null;
    return {
      value: used.length, link: S.link,
      text: say(`${used.length} different kinds of tyres saw the track in one race: ${names(used.map((c) => tyreWord(c).en)).en}.`, `${used.length} feluri de pneuri pe pistă într-o singură cursă: ${names(used.map((c) => tyreWord(c).ro)).ro}.`),
    };
  },
};

const NAMES = { SC: say('safety car', 'safety car'), VSC: say('virtual safety car', 'safety car virtual'), RED: say('red flag', 'steag roșu') };

/** Cars on the lead lap in the order in which they crossed the line, before the stewards had a word. */
function onTheRoad(S) {
  const list = S.placed.filter((car) => known(car.d.gap));
  if (list.some((car) => car.penalty === null)) return null;
  return [...list].sort((a, b) => a.d.gap - a.penalty - (b.d.gap - b.penalty));
}

export const flag = {
  'flag.sc-laps'(S) {
    if (!S.has('flags', 'positions')) return null;
    const laps = S.behindCar();
    if (laps < 5) return null;
    return {
      value: laps / S.laps, link: S.link,
      text: say(`The safety car was out on ${laps} of the ${LAPS(S.laps).en}: ${PERCENT(laps / S.laps)} of the race.`, `Safety car-ul a fost pe pistă în ${laps} din cele ${LAPS(S.laps).ro}: ${PERCENT(laps / S.laps)} din cursă.`),
      detail: S.starts.length ? say('Laps behind it on the way to a start are not counted.', 'Fără tururile făcute în spatele lui înainte de un start.') : null,
    };
  },

  'flag.calm'(S) {
    if (!S.has('flags') || S.timing.flags.length) return null;
    return {
      value: 1, link: S.link,
      text: say(`${LAPS(S.laps).en} without a single yellow flag, safety car or red flag.`, `${LAPS(S.laps).ro} fără niciun steag galben, fără safety car, fără steag roșu.`),
    };
  },

  'flag.red-wait'(S) {
    if (!S.has('flags')) return null;
    const all = S.timing.flags.filter((f) => f.kind === 'RED' && f.from > 0);
    const long = best(all, (f) => f.to - f.from);
    if (!long || long.to - long.from < 300) return null;
    const wait = long.to - long.from;
    const minutes = Math.round(wait / 60);
    return {
      value: wait, link: S.link,
      text: all.length > 1
        ? say(`There were ${all.length} red flags. The longest stopped the race for ${MINUTES(minutes).en}.`, `Au fost ${all.length} steaguri roșii. Cel mai lung a oprit cursa timp de ${MINUTES(minutes).ro}.`)
        : say(`The red flag stopped the race for ${MINUTES(minutes).en}.`, `Steagul roșu a oprit cursa timp de ${MINUTES(minutes).ro}.`),
      detail: wait > long.from && long.lap0 && all.every((f) => f.from >= long.from)
        ? say(`Longer than they had raced until then: ${duration(long.from)}.`, `Mai mult decât se alergase până atunci: ${duration(long.from)}.`) : null,
    };
  },

  'flag.wiped'(S) {
    if (!S.has('flags', 'positions')) return null;
    const list = S.neutrals.filter((f) => f.kind !== 'VSC' && f.lap0 > 2 && f.lap1 < S.laps).map((f) => {
      const n = f.lap0 - 1;
      const car = S.leader(n);
      const gap = S.order(n)[1]?.lap(n).gap ?? null;
      const later = S.order(f.lap1);
      const after = later[0] === car ? later[1]?.lap(f.lap1).gap : 0;
      return { f, n, car, gap, after };
    }).filter((x) => x.car && known(x.gap) && known(x.after) && x.gap >= 6 && x.after < 3);
    const top = best(list, (x) => x.gap);
    if (!top) return null;
    const { car, n, gap, f } = top;
    return {
      value: gap, about: [car.code], link: S.link,
      text: say(`${car.name} led by ${SECONDS(gap, 1)} at the end of lap ${n}. Then came the ${NAMES[f.kind].en}.`, `${car.name} avea ${SECONDS(gap, 1)} avans la finalul turului ${n}. Apoi a venit ${f.kind === 'SC' ? 'safety car-ul' : 'steagul roșu'}.`),
      detail: car === S.winner ? say('It did not change the winner.', 'Victoria a rămas la fel.') : finished(car),
    };
  },

  'flag.early'(S) {
    // Behind the safety car from the first lap: that was no racing.
    if (!S.has('flags') || S.starts.some((f) => f.from <= 0)) return null;
    const first = S.neutrals.filter((f) => f.from > 0).sort((a, b) => a.from - b.from)[0];
    if (!first || first.from > 180) return null;
    return {
      value: first.from, side: 'low', link: S.link,
      text: say(`They raced for ${duration(first.from)} before the first ${NAMES[first.kind].en}.`, `S-a alergat ${duration(first.from)} până la primul ${NAMES[first.kind].ro}.`),
    };
  },

  'flag.deleted'(S) {
    const list = S.cars.map((car) => ({ car, n: car.laps.filter((lap) => lap.fl & 64).length })).filter((x) => x.n);
    const total = sum(list.map((x) => x.n));
    if (!S.has('messages') || total < 8) return null;
    const top = best(list, (x) => x.n);
    const alone = list.filter((x) => x.n === top.n).length === 1;
    return {
      value: total, about: alone ? [top.car.code] : [], link: S.link,
      text: say(`${total} lap times were deleted in one race.`, `${total}${total % 100 >= 20 || total % 100 === 0 ? ' de' : ''} timpi pe tur au fost șterși într-o singură cursă.`),
      detail: alone && top.n > 1 ? say(`Most often: ${top.car.name}, ${TIMES(top.n).en}.`, `Cel mai des: ${top.car.name}, ${TIMES(top.n).ro}.`) : null,
    };
  },

  'flag.penalty'(S) {
    const road = onTheRoad(S);
    if (!road) return null;
    const list = road.map((car, i) => ({ car, was: i + 1, lost: car.pos - (i + 1) })).filter((x) => x.car.penalty > 0);
    const top = best(list, (x) => x.lost);
    if (!top || top.lost < 1 || (top.was === 1 && S.wonAfterwards)) return null;
    const { car, was } = top;
    return {
      value: top.lost, about: [car.code], link: S.link,
      text: say(`${car.name} crossed the line ${nth(was)}. ${car.penalty} seconds of penalty later: ${nth(car.pos)}.`, `${car.name} a trecut linia pe locul ${was}. După o penalizare de ${car.penalty} s: locul ${car.pos}.`),
      draw: { type: 'places', n: Math.max(S.starters.length, was, car.pos), from: was, to: car.pos },
    };
  },

  'flag.won-later'(S) {
    const road = onTheRoad(S);
    if (!road || !road[0].penalty || road[0] === S.winner) return null;
    return {
      value: 1, about: [road[0].code, S.winner.code], link: S.link,
      text: say(`${road[0].name} crossed the line first. ${S.winner.name} won.`, `Linia a fost trecută mai întâi de ${road[0].name}. Cursa a fost câștigată de ${S.winner.name}.`),
      detail: say(`The difference: a penalty of ${road[0].penalty} seconds.`, `Diferența: o penalizare de ${road[0].penalty} s.`),
    };
  },

  'flag.seconds'(S) {
    if (!S.has('messages')) return null;
    const list = penaltiesOf(S);
    const total = sum(list.map((p) => p.seconds));
    if (total < 20) return null;
    const who = new Set(list.map((p) => p.num)).size;
    return {
      value: total, link: S.link,
      text: say(`The stewards handed out ${total} seconds of penalties, shared by ${DRIVERS(who).en}.`, `Comisarii au împărțit ${total}${total % 100 >= 20 || total % 100 === 0 ? ' de' : ''} secunde de penalizare la ${DRIVERS(who).ro}.`),
    };
  },

  'flag.all-home'(S) {
    if (!S.sureStart || S.starters.length < 15 || S.starters.some((car) => !car.flag)) return null;
    return {
      value: 1, link: S.link,
      text: say(`All ${CARS(S.starters.length).en} that started also finished.`, `Toate cele ${CARS(S.starters.length).ro} de la start au ajuns la sosire.`),
    };
  },

  'flag.few-home'(S) {
    const home = S.home.length;
    const lost = S.starters.length - home;
    if (!S.sureStart || S.starters.length < 10 || lost < 4) return null;
    return {
      value: lost / S.starters.length, link: S.link,
      text: say(`${S.starters.length} cars started, ${home} finished.`, `Au pornit ${CARS(S.starters.length).ro}, au ajuns ${home}.`),
    };
  },

  'flag.lap-one'(S) {
    const out = S.cars.filter((car) => car.d.status === 'dnf' && car.done === 0);
    if (out.length < 2) return null;
    return {
      value: out.length, about: out.map((c) => c.code), link: S.link,
      text: say(`${out.length} cars did not complete the first lap: ${names(out.map((c) => c.name)).en}.`, `${CARS(out.length).ro} nu au terminat nici primul tur: ${names(out.map((c) => c.name)).ro}.`),
    };
  },
};

export const air = {
  'air.turn'(S) {
    const list = during(S);
    if (list.length < 20) return null;
    const [a, b] = [list[0].track, list.at(-1).track];
    const change = Math.abs(a - b);
    if (change < 4) return null;
    return {
      value: change, link: S.link,
      text: b < a
        ? say(`Between the start and the flag the asphalt cooled from ${DEGREES(a)} to ${DEGREES(b)}.`, `De la start la sosire, asfaltul s-a răcit de la ${DEGREES(a)} la ${DEGREES(b)}.`)
        : say(`Between the start and the flag the asphalt warmed from ${DEGREES(a)} to ${DEGREES(b)}.`, `De la start la sosire, asfaltul s-a încălzit de la ${DEGREES(a)} la ${DEGREES(b)}.`),
      draw: { type: 'line', values: list.map((r) => r.track), marks: [], up: true, note: say('track temperature', 'temperatura asfaltului') },
    };
  },

  'air.hot'(S) {
    const list = during(S);
    if (list.length < 20) return null;
    const hot = Math.max(...list.map((r) => r.track));
    if (hot < 40) return null;
    return {
      value: hot, link: S.link,
      text: say(`The asphalt reached ${DEGREES(hot)}, the air ${DEGREES(Math.max(...list.map((r) => r.air)))}.`, `Asfaltul a ajuns la ${DEGREES(hot)}, aerul la ${DEGREES(Math.max(...list.map((r) => r.air)))}.`),
    };
  },

  'air.cold'(S) {
    const list = during(S);
    if (list.length < 20) return null;
    const hot = Math.max(...list.map((r) => r.track));
    if (hot > 25) return null;
    return {
      value: hot, side: 'low', link: S.link,
      text: say(`The asphalt never got warmer than ${DEGREES(hot)}.`, `Asfaltul n-a trecut niciun moment de ${DEGREES(hot)}.`),
    };
  },

  'air.rain-slicks'(S) {
    if (!S.has('stints', 'weather') || S.wet || S.cars.some((car) => car.stints.some((s) => !s.compound))) return null;
    const all = S.readings().filter((r) => known(r.rain)).length;
    const rain = S.readings().filter((r) => r.rain > 0).length;
    if (!rain) return null;
    return {
      value: rain, link: S.link,
      text: say('Rain was measured during the race, and nobody changed to rain tyres.', 'În timpul cursei s-a înregistrat ploaie, dar nimeni n-a trecut pe pneuri de ploaie.'),
      detail: say(`In ${rain} of the ${all} readings, one a minute.`, `În ${rain === 1 ? 'una' : rain} din cele ${all}${de(all)}citiri, una pe minut.`),
    };
  },
};

/** Weather readings between the start and the flag, only the complete ones. */
const during = (S) => S.readings().filter((r) => known(r.air) && known(r.track));

export const radio = {
  'radio.most'(S) {
    if (!S.has('radio') || S.timing.radio.length < 15) return null;
    const all = S.timing.radio.length;
    const count = (car) => S.timing.radio.filter((r) => r.num === car.num).length;
    const top = best(S.cars, count);
    if (S.cars.filter((c) => count(c) === count(top)).length > 1) return null;
    return {
      value: count(top) / all, about: [top.code], link: S.link,
      text: say(`${count(top)} of the ${MESSAGES(all).en} from the radio that were published came from the car of ${top.name}.`, `${count(top)} din cele ${MESSAGES(all).ro} radio publicate au venit din mașina cu ${top.name} la volan.`),
      detail: S.winner && S.winner !== top ? say(`From ${S.winner.name}, who won: ${count(S.winner) || 'none'}.`, `De la ${S.winner.name}, pe locul 1: ${count(S.winner) || 'niciunul'}.`) : null,
    };
  },
};

export const champ = {
  'champ.new-leader'(S) {
    const was = S.cars.find((car) => car.d.champ?.before[0] === 1);
    const now = S.cars.find((car) => car.d.champ?.after[0] === 1);
    if (!was || !now || was === now) return null;
    const more = now.d.champ.after[1] - was.d.champ.after[1];
    const behind = was.d.champ.before[1] - now.d.champ.before[1];
    return {
      value: 1, about: [now.code, was.code], link: { id: 'season', params: { y: S.year } },
      text: more > 0 && behind > 0
        ? say(`${now.name} arrived ${POINTS(behind).en} behind ${was.name} in the championship and left ${POINTS(more).en} ahead.`, `${now.name} a venit cu ${POINTS(behind).ro} mai puțin decât ${was.name} în campionat și a plecat cu ${POINTS(more).ro} mai mult.`)
        : say(`${now.name} took the lead of the championship from ${was.name}.`, `${now.name} a trecut pe primul loc în campionat, unde până atunci era ${was.name}.`),
      detail: say(`Points after the race: ${now.d.champ.after[1]} and ${was.d.champ.after[1]}.`, `Puncte după cursă: ${now.d.champ.after[1]} și ${was.d.champ.after[1]}.`),
    };
  },

  'champ.tie'(S) {
    if (!(S.timing.round >= 4)) return null;
    const list = S.cars.filter((car) => car.d.champ?.after[1] > 0).sort((a, b) => a.d.champ.after[0] - b.d.champ.after[0]);
    const i = list.findIndex((car, k) => list[k + 1]?.d.champ.after[1] === car.d.champ.after[1]);
    if (i < 0 || i > 7) return null;
    const a = list[i];
    const level = list.filter((car) => car.d.champ.after[1] === a.d.champ.after[1]);
    const all = names(level.map((car) => car.name));
    return {
      value: i + 1, side: 'low', about: level.map((car) => car.code), link: { id: 'season', params: { y: S.year } },
      text: say(`After round ${S.timing.round}, ${all.en} had exactly the same number of points: ${a.d.champ.after[1]}.`, `După etapa ${S.timing.round}, ${all.ro} aveau exact același număr de puncte: ${a.d.champ.after[1]}.`),
      detail: say(`That was for ${nth(a.d.champ.after[0])} place in the championship.`, `Era vorba de locul ${a.d.champ.after[0]} în campionat.`),
    };
  },

  'champ.first-points'(S) {
    if (!(S.timing.round >= 3)) return null;
    const car = S.placed.find((c) => c.d.champ?.before[1] === 0 && c.d.points > 0);
    if (!car) return null;
    return {
      value: S.timing.round, about: [car.code], link: { id: 'season', params: { y: S.year } },
      text: say(`${car.name} scored for the first time in ${S.year}, in round ${S.timing.round}.`, `Primele puncte din ${S.year} pentru ${car.name}, abia în etapa ${S.timing.round}.`),
      detail: finished(car),
    };
  },
};

const EQUATOR = 40075; // km, WGS 84
const MARATHON = 42.195; // km
/** Average speeds are compared with those of other tracks, so the street races are the slow ones. */
export const road = {
  'road.fast'(S) {
    const speed = roadSpeed(S);
    if (!speed || speed * 3600 < 215) return null;
    return {
      value: speed * 3600, about: [S.winner.code], link: S.link,
      text: say(`${S.winner.name} averaged ${KMH(speed * 3600)}, stops included: a marathon every ${duration(MARATHON / speed)}.`, `${S.winner.name} a mers în medie cu ${KMH(speed * 3600)}, cu tot cu opriri: un maraton la fiecare ${duration(MARATHON / speed)}.`),
    };
  },

  'road.slow'(S) {
    const speed = roadSpeed(S);
    if (!speed || speed * 3600 > 200) return null;
    return {
      value: speed * 3600, side: 'low', about: [S.winner.code], link: S.link,
      text: say(`${S.winner.name} won at an average of only ${KMH(speed * 3600)}. That is still a marathon every ${duration(MARATHON / speed)}.`, `${S.winner.name} a câștigat cu o medie de numai ${KMH(speed * 3600)}. Tot înseamnă un maraton la fiecare ${duration(MARATHON / speed)}.`),
    };
  },

  'road.together'(S) {
    if (!S.km) return null;
    const total = sum(S.cars.map((car) => car.done)) * S.km;
    return {
      value: total, link: S.link,
      text: say(`All cars together drove ${KM(total)}: ${PERCENT(total / EQUATOR)} of the way round the Earth.`, `Toate mașinile, la un loc, au făcut ${KM(total)}: ${PERCENT(total / EQUATOR)} din ocolul Pământului.`),
    };
  },
};
