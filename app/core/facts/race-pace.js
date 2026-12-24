// Facts about racing itself: passes on the road, cars nose to tail, lap times.
import { lapTime } from '../format.js';
import { typical } from './engine.js';
import { finished } from './race-tech.js';
import { best, known, range, sum, tops } from './read.js';
import { CARS, KMH, LAPS, PASSES, RACES, SECONDS, TIMES, capital, few, names, nth, say } from './words.js';

/** Passes for each lap of the race, for the small drawing. */
const byLap = (S) => range(1, S.laps).map((n) => S.passes.filter((o) => o.lap === n).length);
const usual = (S, id) => {
  const all = S.type === 'R' ? typical('R', id) : null;
  return all && say(`The median of the ${all.n} races from ${all.from} to ${all.to} in this app: ${Math.round(all.value)}.`, `Mediana celor ${RACES(all.n).ro} din ${all.from}–${all.to} aflate în aplicație: ${Math.round(all.value)}.`);
};

function passesOf(S) {
  const list = new Map(S.cars.map((car) => [car.num, { car, by: 0, on: 0 }]));
  for (const o of S.passes) { list.get(o.by).by += 1; list.get(o.on).on += 1; }
  return [...list.values()];
}

export const pass = {
  'pass.many'(S) {
    if (!S.passes) return null;
    const n = S.passes.length;
    const others = S.type === 'R' && S.row ? S.season.rounds.filter((r) => r.type === 'R' && r !== S.row && known(r.overtakes)) : [];
    const most = others.length >= 9 && others.every((r) => r.overtakes < n);
    return {
      value: n, link: S.link,
      text: say(`${capital(PASSES(n).en)} on the road in ${LAPS(S.laps).en}: ${(n / S.laps).toFixed(1)} per lap.`, `${capital(PASSES(n).ro)} pe pistă în ${LAPS(S.laps).ro}: în medie, ${(n / S.laps).toFixed(1)} pe tur.`),
      detail: most ? say(`More than in any other of the ${others.length + 1} Grands Prix of ${S.year} with a count.`, `Mai multe decât în oricare alt Mare Premiu din cele ${others.length + 1} numărate în ${S.year}.`) : usual(S, 'pass.many'),
      draw: { type: 'laps', values: byLap(S), marks: [], note: say('passes, lap by lap', 'depășiri, tur cu tur') },
    };
  },

  'pass.few'(S) {
    if (!S.passes) return null;
    const n = S.passes.length;
    if (n > S.laps) return null;
    return {
      value: n, side: 'low', link: S.link,
      text: n === 0
        ? say(`After the first lap nobody passed anybody on the road, in ${LAPS(S.laps).en}.`, `După primul tur nu s-a mai făcut nicio depășire pe pistă, în ${LAPS(S.laps).ro}.`)
        : say(`Only ${PASSES(n).en} on the road in ${LAPS(S.laps).en}.`, `Doar ${PASSES(n).ro} pe pistă în ${LAPS(S.laps).ro}.`),
      detail: usual(S, 'pass.many'),
      draw: n ? { type: 'laps', values: byLap(S), marks: [], note: say('passes, lap by lap', 'depășiri, tur cu tur') } : null,
    };
  },

  'pass.burst'(S) {
    if (!S.passes || S.passes.length < 8) return null;
    const laps = byLap(S);
    const most = Math.max(...laps);
    const lap = laps.indexOf(most) + 1;
    if (most < 4 || laps.lastIndexOf(most) + 1 !== lap) return null;
    return {
      value: most, link: S.link,
      text: say(`${most} of the ${PASSES(S.passes.length).en} on the road came on one lap, number ${lap}.`, `${most} din cele ${PASSES(S.passes.length).ro} pe pistă s-au făcut într-un singur tur: ${lap}.`),
      draw: { type: 'laps', values: laps, marks: [lap], note: say('passes, lap by lap', 'depășiri, tur cu tur') },
    };
  },

  'pass.king'(S) {
    const top = S.passes ? tops(passesOf(S), (p) => p.by) : [];
    if (!top.length || top.length > 3 || top[0].by < 4) return null;
    const [{ car, by }] = top;
    const who = names(top.map((p) => p.car.name));
    if (top.length > 1) {
      return {
        value: by, about: top.map((p) => p.car.code), link: S.link,
        text: say(`Nobody made more passes on the road than ${who.en}: ${by} each.`, `Cele mai multe depășiri pe pistă: ${who.ro}, câte ${by}.`),
      };
    }
    return {
      value: by, about: [car.code], link: S.link,
      text: say(`Nobody made more passes on the road than ${car.name}: ${by}.`, `Cele mai multe depășiri pe pistă: ${car.name}, ${by}.`),
      detail: car.flag && S.start(car) !== null
        ? say(`Start: ${car.grid === 0 ? 'pit lane' : nth(car.grid)}. Finish: ${nth(car.pos)}.`, `Start: ${car.grid === 0 ? 'de la boxe' : `locul ${car.grid}`}. Sosire: locul ${car.pos}.`) : finished(car),
    };
  },

  'pass.treadmill'(S) {
    const same = S.passes && best(passesOf(S).filter(({ car }) => car.flag && car.grid === car.pos), (p) => p.by);
    if (!same || same.by < 3) return null;
    const { car, by } = same;
    return {
      value: by, about: [car.code], link: S.link,
      text: say(`${car.name} made ${PASSES(by).en} on the road and finished where the day had begun: ${nth(car.pos)}.`, `${car.name} a făcut ${PASSES(by).ro} pe pistă și a terminat exact unde începuse ziua: pe locul ${car.pos}.`),
    };
  },

  'pass.backwards'(S) {
    const back = S.passes && best(passesOf(S).filter(({ car }) => car.flag && car.grid > 0 && car.pos - car.grid >= 3), (p) => p.by);
    if (!back || back.by < 4) return null;
    const { car, by } = back;
    return {
      value: by, about: [car.code], link: S.link,
      text: say(`${car.name} passed ${TIMES(by).en} on the road, and still lost ${car.pos - car.grid} places: ${nth(car.grid)} at the start, ${nth(car.pos)} at the finish.`, `${car.name} a depășit ${TIMES(by).ro} pe pistă și tot a pierdut ${car.pos - car.grid} locuri: ${car.grid} la start, ${car.pos} la sosire.`),
    };
  },

  'pass.rivals'(S) {
    if (!S.passes) return null;
    const pairs = new Map();
    for (const o of S.passes) {
      const key = [o.by, o.on].sort((a, b) => a - b).join('/');
      if (!pairs.has(key)) pairs.set(key, { a: o.by, b: o.on, ab: 0, ba: 0 });
      const pair = pairs.get(key);
      if (pair.a === o.by) pair.ab += 1; else pair.ba += 1;
    }
    const top = best([...pairs.values()], (p) => p.ab + p.ba);
    if (!top || top.ab + top.ba < 3) return null;
    const [a, b] = [S.byNum.get(top.a), S.byNum.get(top.b)];
    const [first, other, n, m] = top.ab >= top.ba ? [a, b, top.ab, top.ba] : [b, a, top.ba, top.ab];
    return {
      value: n + m, about: [first.code, other.code], link: S.link,
      text: m
        ? say(`${first.name} and ${other.name} traded places on the road ${TIMES(n + m).en}.`, `${first.name} și ${other.name} au făcut schimb de locuri pe pistă ${TIMES(n + m).ro}.`)
        : say(`${first.name} passed ${other.name} on the road ${TIMES(n).en}, in the same race.`, `${first.name} a trecut de ${other.name} pe pistă ${TIMES(n).ro}, în aceeași cursă.`),
      detail: m ? say(`${first.name} got past ${TIMES(n).en}, ${other.name} ${TIMES(m).en}.`, `${first.name} a trecut ${TIMES(n).ro}, ${other.name} ${TIMES(m).ro}.`) : null,
    };
  },

  'pass.victim'(S) {
    const top = S.passes && best(passesOf(S), (p) => p.on);
    if (!top || top.on < 5) return null;
    const alone = passesOf(S).filter((p) => p.on === top.on).length === 1;
    return {
      value: top.on, about: [top.car.code], link: S.link,
      text: alone
        ? say(`${top.car.name} was passed on the road ${TIMES(top.on).en}, more often than anybody else.`, `De ${top.car.name} s-a trecut pe pistă ${TIMES(top.on).ro}, mai des decât de oricine.`)
        : say(`${top.car.name} was passed on the road ${TIMES(top.on).en}.`, `De ${top.car.name} s-a trecut pe pistă ${TIMES(top.on).ro}.`),
      detail: finished(top.car),
    };
  },

  'pass.place'(S) {
    if (!S.passes || S.passes.length < 15) return null;
    const count = new Map();
    for (const o of S.passes) if (known(o.pos)) count.set(o.pos, (count.get(o.pos) ?? 0) + 1);
    const top = Math.max(...count.values());
    const wanted = [...count].filter(([, n]) => n === top).map(([pos]) => pos);
    if (wanted.length > 1 || top < 4) return null;
    return {
      value: top, link: S.link,
      text: say(`The most wanted place of the race was ${nth(wanted[0])}: it changed hands on the road ${TIMES(top).en}.`, `Cel mai râvnit a fost locul ${wanted[0]}: s-a câștigat pe pistă ${TIMES(top).ro}.`),
    };
  },

  'pass.quiet'(S) {
    if (!S.passes || S.passes.length < 5) return null;
    const laps = byLap(S);
    const runs = [];
    let from = null;
    laps.forEach((n, i) => {
      if (i === 0) return;
      if (n === 0) from ??= i + 1;
      if (from !== null && (n > 0 || i === laps.length - 1)) { runs.push([from, n > 0 ? i : i + 1]); from = null; }
    });
    const run = best(runs, ([a, b]) => b - a);
    const long = run ? run[1] - run[0] + 1 : 0;
    if (long < 8) return null;
    return {
      value: long / S.laps, link: S.link,
      text: say(`From lap ${run[0]} to lap ${run[1]} nobody passed anybody on the road.`, `Din turul ${run[0]} până în turul ${run[1]} nu s-a depășit deloc pe pistă.`),
      draw: { type: 'laps', values: laps, marks: range(run[0], run[1]), note: say('passes, lap by lap', 'depășiri, tur cu tur') },
    };
  },

  'pass.for-lead'(S) {
    const list = S.passes?.filter((o) => o.pos === 1);
    if (!list || list.length < 2) return null;
    const who = [...new Set(list.map((o) => S.byNum.get(o.by)))];
    return {
      value: list.length, about: who.map((c) => c.code), link: S.link,
      text: say(`The lead was won on the road ${TIMES(list.length).en}, on laps ${names(list.map((o) => o.lap)).en}.`, `Conducerea s-a câștigat pe pistă ${TIMES(list.length).ro}, în tururile ${names(list.map((o) => o.lap)).ro}.`),
      detail: who.length === 1 ? say(`By ${who[0].name} each time.`, `De fiecare dată, ${who[0].name}.`) : say(`By ${names(who.map((c) => c.name)).en}.`, `Pe rând: ${names(who.map((c) => c.name)).ro}.`),
    };
  },

  'pass.not-the-lead'(S) {
    if (!S.passes || S.passes.length < 30 || S.passes.some((o) => o.pos === 1)) return null;
    return {
      value: S.passes.length, about: [S.winner.code], link: S.link,
      text: say(`${capital(PASSES(S.passes.length).en)} on the road, not one of them for the lead.`, `${capital(PASSES(S.passes.length).ro)} pe pistă, niciuna pentru primul loc.`),
    };
  },

  'pass.none-needed'(S) {
    const { winner } = S;
    if (!S.passes || !winner || !(winner.grid > 1) || S.passes.some((o) => o.by === winner.num)) return null;
    return {
      value: winner.grid, about: [winner.code], link: S.link,
      text: say(`${winner.name} started ${nth(winner.grid)} and won without a single pass on the road after the first lap.`, `${winner.name} a pornit de pe locul ${winner.grid} și a câștigat fără nicio depășire pe pistă după primul tur.`),
      detail: say('Places gained in the pits, on the first lap or behind a safety car do not count as passes here.', 'Locurile câștigate la boxe, în primul tur sau în spatele safety car-ului nu sunt numărate ca depășiri.'),
    };
  },

  'pass.lap-hero'(S) {
    if (!S.passes) return null;
    const passed = new Map();
    for (const o of S.passes) passed.set(`${o.by}/${o.lap}`, (passed.get(`${o.by}/${o.lap}`) ?? new Set()).add(o.on));
    const top = best([...passed], ([, cars]) => cars.size);
    if (!top || top[1].size < 3) return null;
    const [num, lap] = top[0].split('/').map(Number);
    const car = S.byNum.get(num);
    return {
      value: top[1].size, about: [car.code], link: S.link,
      text: say(`${car.name} passed ${CARS(top[1].size).en} on the road in a single lap, number ${lap}.`, `${car.name} a depășit pe pistă ${CARS(top[1].size).ro} într-un singur tur: ${lap}.`),
      detail: finished(car),
    };
  },
};

export const fight = {
  'fight.train'(S) {
    let top = null;
    for (const n of S.green) {
      let chain = [];
      const order = S.order(n);
      order.forEach((car, i) => {
        const near = i > 0 && known(car.lap(n).gap) && car.lap(n).gap - order[i - 1].lap(n).gap <= 0.95;
        chain = near ? [...chain, car] : [car];
        if (chain.length > (top?.cars.length ?? 0)) top = { n, cars: chain };
      });
    }
    if (!top || top.cars.length < 4) return null;
    const { n, cars } = top;
    return {
      value: cars.length, about: cars.map((c) => c.code), link: S.link,
      text: say(`At the end of lap ${n}, ${CARS(cars.length).en} ran in one train, from ${nth(cars[0].lap(n).pos)} to ${nth(cars.at(-1).lap(n).pos)}, each less than a second behind the one ahead.`, `La finalul turului ${n}, ${CARS(cars.length).ro} mergeau în trenuleț, de la locul ${cars[0].lap(n).pos} la locul ${cars.at(-1).lap(n).pos}, fiecare la mai puțin de o secundă de cea din față.`),
      draw: { type: 'train', cars: cars.map((c) => ({ label: c.code, color: c.color, gap: c.lap(n).gap - cars[0].lap(n).gap })), note: say('gaps at the line, to scale', 'distanțele la linie, la scară') },
    };
  },

  'fight.stuck'(S) {
    const count = new Map();
    for (const n of S.green) {
      S.order(n).forEach((car, i, order) => {
        if (i === 0 || !(car.lap(n).gap - order[i - 1].lap(n).gap <= 0.95)) return;
        const key = `${S.cars.indexOf(car)}/${S.cars.indexOf(order[i - 1])}`;
        count.set(key, (count.get(key) ?? 0) + 1);
      });
    }
    const list = [...count].map(([key, n]) => { const [a, b] = key.split('/').map((i) => S.cars[i]); return { a, b, n }; })
      .filter(({ a, b }) => a.pos !== null && b.pos !== null && a.pos > b.pos && S.passes && !S.passes.some((o) => o.by === a.num && o.on === b.num));
    const top = best(list, (p) => p.n);
    if (!top || top.n < 8) return null;
    const { a, b, n } = top;
    return {
      value: n / S.laps, about: [a.code, b.code], link: S.link,
      text: say(`${a.name} ended ${LAPS(n).en} less than a second behind ${b.name} and never made a pass stick.`, `${a.name} a încheiat ${LAPS(n).ro} la mai puțin de o secundă de ${b.name} și n-a reușit nicio depășire care să țină.`),
      detail: say(`At the flag: ${b.name} ${nth(b.pos)}, ${a.name} ${nth(a.pos)}.`, `La sosire: ${b.name} pe ${b.pos}, ${a.name} pe ${a.pos}.`),
    };
  },

  'fight.lonely'(S) {
    if (S.green.length < 20) return null;
    const alone = (car) => S.green.filter((n) => {
      const order = S.order(n);
      const i = order.indexOf(car);
      if (i < 1) return false;
      const own = car.lap(n).gap;
      return own - order[i - 1].lap(n).gap > 5 && (!order[i + 1] || order[i + 1].lap(n).gap - own > 5);
    }).length;
    const car = best(S.cars, alone);
    const laps = car ? alone(car) : 0;
    if (laps < S.laps * 0.3) return null;
    return {
      value: laps / S.laps, about: [car.code], link: S.link,
      text: say(`${car.name} ended ${LAPS(laps).en} with no rival within five seconds, ahead or behind.`, `${car.name} a încheiat ${LAPS(laps).ro} fără niciun rival la mai puțin de cinci secunde, nici în față, nici în spate.`),
      detail: say(`${finished(car).en} Lapped cars are not counted as rivals.`, `${finished(car).ro} Mașinile cu un tur pierdut nu sunt socotite rivali.`),
    };
  },

  'fight.duel'(S) {
    const close = S.green.filter((n) => S.order(n)[1]?.lap(n).gap <= 0.95);
    if (close.length < 5) return null;
    return {
      value: close.length / S.laps, about: [...new Set(close.flatMap((n) => S.order(n).slice(0, 2)))].map((c) => c.code), link: S.link,
      text: say(`The first two cars ended ${close.length} of the ${LAPS(S.laps).en} less than a second apart.`, `Primele două mașini au încheiat ${close.length} din cele ${LAPS(S.laps).ro} la mai puțin de o secundă una de alta.`),
      detail: S.second && known(S.second.d.gap) ? say(`At the flag: ${SECONDS(S.second.d.gap)}.`, `La sosire: ${SECONDS(S.second.d.gap)}.`) : null,
    };
  },
};

/** Fastest valid lap of each car that was not disqualified, the quickest first. */
const bests = (S) => S.cars.filter((car) => car.d.best?.lap && car.d.status !== 'dsq')
  .map((car) => ({ car, ...car.d.best })).sort((a, b) => a.time - b.time);
/** Clean laps with a time, as "thousandths" so that equal means equal. */
const clean = (car) => car.laps.filter((lap) => lap.clean);
const ms = (t) => Math.round(t * 1000);
/** The fastest lap of the race; null when two drivers share it. */
const fastest = (S) => { const [first, second] = bests(S); return first && !(second && ms(second.time) === ms(first.time)) ? first : null; };
/** The highest speed of each car at the trap, the fastest first. */
const trap = (cars) => cars.map((car) => ({ car, v: Math.max(0, ...car.laps.map((lap) => lap.v ?? 0)) })).filter((x) => x.v).sort((a, b) => b.v - a.v);

export const pace = {
  'pace.backmarker'(S) {
    if (!S.has('flags') || !S.winner || S.placed.length < 10) return null;
    const list = S.home.filter((car) => car.pos > S.placed.length * 0.65).map((car) => {
      const laps = S.green.filter((n) => car.lap(n)?.clean && S.winner.lap(n)?.clean);
      return { car, all: laps.length, quick: laps.filter((n) => car.lap(n).t < S.winner.lap(n).t).length };
    }).filter((r) => r.all >= S.laps * 0.4);
    const top = best(list, (r) => r.quick / r.all);
    if (!top || top.quick < 4) return null;
    return {
      value: top.quick / top.all, about: [top.car.code, S.winner.code], link: S.link,
      text: say(`${top.car.name} finished ${nth(top.car.pos)} and still went faster than ${S.winner.name}, who won, on ${top.quick} of ${LAPS(top.all).en}.`, `${top.car.name} a terminat pe locul ${top.car.pos}, dar în ${top.quick} din ${LAPS(top.all).ro} a mers mai repede decât ${S.winner.name}, pe locul 1.`),
      detail: say('Counted: laps without flags or pit stops for both. Fresher tyres help.', 'Numărate: tururile fără steaguri și fără opriri pentru ambele mașini. Pneurile mai noi ajută.'),
    };
  },

  'pace.echo'(S) {
    let top = null;
    for (const car of S.cars) {
      let run = [];
      for (const lap of car.laps) {
        const same = lap.clean && run.length && run.at(-1).n === lap.n - 1 && ms(run.at(-1).t) === ms(lap.t);
        run = same ? [...run, lap] : lap.clean ? [lap] : [];
        if (run.length > 1 && run.length > (top?.run.length ?? 1)) top = { car, run };
      }
    }
    if (!top) return null;
    const { car, run } = top;
    return {
      value: run.length, about: [car.code], link: S.link,
      text: say(`${car.name} drove laps ${names(run.map((l) => l.n)).en} in the same time to the thousandth: ${lapTime(run[0].t)}.`, `${car.name} a făcut tururile ${names(run.map((l) => l.n)).ro} în același timp, la miime: ${lapTime(run[0].t)}.`),
    };
  },

  'pace.mirror'(S) {
    for (const n of range(2, S.laps)) {
      const seen = new Map();
      for (const car of S.cars) {
        const lap = car.lap(n);
        if (!lap?.clean || !car.team) continue;
        const key = `${car.team}/${ms(lap.t)}`;
        if (seen.has(key)) {
          const mate = seen.get(key);
          return {
            value: 1, about: [mate.code, car.code], link: S.link,
            text: say(`Lap ${n}: ${mate.name} and ${car.name}, both in ${car.team} cars, needed the same time to the thousandth: ${lapTime(lap.t)}.`, `Turul ${n}: ${mate.name} și ${car.name}, cu cele două mașini ${car.team}, au scos același timp, la miime: ${lapTime(lap.t)}.`),
          };
        }
        seen.set(key, car);
      }
    }
    return null;
  },

  'pace.triplet'(S) {
    let top = null;
    for (const n of range(2, S.laps)) {
      const same = new Map();
      for (const car of S.cars) {
        const lap = car.lap(n);
        if (lap?.clean) same.set(ms(lap.t), [...(same.get(ms(lap.t)) ?? []), car]);
      }
      for (const cars of same.values()) if (cars.length > 2 && cars.length > (top?.cars.length ?? 0)) top = { n, cars };
    }
    if (!top) return null;
    const { n, cars } = top;
    return {
      value: cars.length, about: cars.map((c) => c.code), link: S.link,
      text: say(`On lap ${n}, ${names(cars.map((c) => c.name)).en} all set the same time to the thousandth: ${lapTime(cars[0].lap(n).t)}.`, `În turul ${n}, ${names(cars.map((c) => c.name)).ro} au scos același timp, la miime: ${lapTime(cars[0].lap(n).t)}.`),
    };
  },

  'pace.metronome'(S) {
    if (!S.has('flags')) return null;
    let top = null;
    for (const car of S.cars) {
      const laps = clean(car);
      let from = 0;
      for (let i = 0; i < laps.length; i += 1) {
        if (i && laps[i].n !== laps[i - 1].n + 1) from = i;
        const spread = () => { const t = laps.slice(from, i + 1).map((l) => ms(l.t)); return Math.max(...t) - Math.min(...t); };
        while (spread() > 100) from += 1;
        if (i - from + 1 > (top?.length ?? 0)) top = { car, length: i - from + 1, first: laps[from].n, last: laps[i].n };
      }
    }
    if (!top || top.length < 4) return null;
    return {
      value: top.length, about: [top.car.code], link: S.link,
      text: say(`${top.car.name} drove ${LAPS(top.length).en} in a row that all fit into a tenth of a second, from lap ${top.first} to lap ${top.last}.`, `${top.car.name} a făcut ${LAPS(top.length).ro} la rând care încap toate într-o zecime de secundă, din turul ${top.first} până în turul ${top.last}.`),
    };
  },

  'pace.fastest-far'(S) {
    const first = fastest(S);
    if (!first || !first.car.flag || first.car.pos < 8) return null;
    return {
      value: first.car.pos, about: [first.car.code], link: S.link,
      text: say(`The fastest lap of the race, ${lapTime(first.time)}, was driven by ${first.car.name}, who finished ${nth(first.car.pos)}.`, `Cel mai rapid tur al cursei, ${lapTime(first.time)}: ${first.car.name}, locul ${first.car.pos} la sosire.`),
    };
  },

  'pace.fastest-gap'(S) {
    const [first, second] = bests(S);
    if (!second || S.wet || !fastest(S)) return null;
    const gap = second.time - first.time;
    return {
      value: gap, about: [first.car.code, second.car.code], link: S.link,
      text: say(`The fastest lap of ${first.car.name} was ${SECONDS(gap)} better than the best anybody else managed.`, `Cel mai rapid tur, făcut de ${first.car.name}, a fost cu ${SECONDS(gap)} mai bun decât tot ce a reușit restul plutonului.`),
      detail: say(`${lapTime(first.time)} on lap ${first.lap}. Next: ${second.car.name}, ${lapTime(second.time)}.`, `${lapTime(first.time)} în turul ${first.lap}. Următorul timp: ${second.car.name}, ${lapTime(second.time)}.`),
    };
  },

  'pace.fastest-last'(S) {
    const first = fastest(S);
    if (!first || first.lap !== S.laps) return null;
    return {
      value: 1, about: [first.car.code], link: S.link,
      text: say(`The fastest lap of the race was the very last one: ${first.car.name}, lap ${first.lap}.`, `Cel mai rapid tur al cursei a fost chiar ultimul: ${first.car.name}, turul ${first.lap}.`),
      detail: say(`${lapTime(first.time)}.`, `${lapTime(first.time)}.`),
    };
  },

  'pace.fastest-early'(S) {
    const first = fastest(S);
    if (!first || !S.openf1 || S.wet || S.type !== 'R' || first.lap > S.laps * 0.5) return null;
    return {
      value: first.lap / S.laps, side: 'low', about: [first.car.code], link: S.link,
      text: say(`The fastest lap came on lap ${first.lap} of ${S.laps}, with the fuel for ${LAPS(S.laps - first.lap).en} still on board.`, `Cel mai rapid tur a venit în turul ${first.lap} din ${S.laps}, cu benzină în rezervor pentru încă ${LAPS(S.laps - first.lap).ro}.`),
      detail: say(`${first.car.name}, ${lapTime(first.time)}.`, `${first.car.name}, ${lapTime(first.time)}.`),
    };
  },

  'pace.tight'(S) {
    const list = bests(S).filter(({ car }) => car.done > S.laps / 2);
    if (list.length < 12) return null;
    const spread = list.at(-1).time - list[0].time;
    return {
      value: spread, side: 'low', about: [list[0].car.code, list.at(-1).car.code], link: S.link,
      text: say(`The best laps of all ${list.length} cars that got past half distance fit into ${SECONDS(spread)}.`, `Cele mai bune tururi ale tuturor celor ${CARS(list.length).ro} trecute de jumătatea cursei încap în ${SECONDS(spread)}.`),
    };
  },

  'pace.winner-slow'(S) {
    const own = bests(S).find(({ car }) => car === S.winner);
    const rank = own ? bests(S).filter((x) => ms(x.time) < ms(own.time)).length + 1 : 0;
    if (rank < 4) return null;
    return {
      value: rank, about: [S.winner.code], link: S.link,
      text: say(`In the list of fastest laps ${S.winner.name} is only ${nth(rank)}. In the race, 1st.`, `În lista celor mai rapide tururi, ${S.winner.name} apare abia pe locul ${rank}. În cursă, pe locul 1.`),
    };
  },

  'pace.jigsaw'(S) {
    if (!S.has('sectors') || S.wet) return null;
    const [first] = bests(S);
    const all = ['s1', 's2', 's3'].map((s) => tops(S.cars.filter((c) => c.d.status !== 'dsq').flatMap((car) => clean(car).filter((lap) => known(lap[s])).map((lap) => ({ car, t: lap[s] }))), (x) => -x.t));
    // Three sectors, three drivers: a sector that two of them share would make four.
    if (!first || all.some((p) => new Set(p.map((x) => x.car)).size !== 1)) return null;
    const parts = all.map(([p]) => p);
    if (new Set(parts.map((p) => p.car)).size < 3) return null;
    const diff = first.time - sum(parts.map((p) => p.t));
    if (diff <= 0) return null;
    return {
      value: diff, about: parts.map((p) => p.car.code), link: S.link,
      text: say(`On laps without flags or stops, the three best sectors belong to three drivers. Put together they make a lap ${SECONDS(diff)} faster than the fastest one of the race.`, `În tururile fără steaguri și fără opriri, cele mai bune trei sectoare au fost ale unor piloți diferiți. Puse cap la cap, dau un tur cu ${SECONDS(diff)} mai rapid decât cel mai rapid al cursei.`),
      detail: say(`${parts.map((p, i) => `Sector ${i + 1}: ${p.car.name}, ${SECONDS(p.t)}`).join('. ')}.`, `${parts.map((p, i) => `Sectorul ${i + 1}: ${p.car.name}, ${SECONDS(p.t)}`).join('. ')}.`),
    };
  },

  'pace.trap-winner'(S) {
    if (!S.has('trap') || !S.winner) return null;
    const list = trap(S.cars.filter((car) => car.done > S.laps / 2));
    const own = list.find((x) => x.car === S.winner);
    const rank = own && list.filter((x) => x.v > own.v).length + 1;
    if (!rank || rank < list.length * 0.5) return null;
    const first = list.filter((x) => x.v === list[0].v);
    const who = few(first.map((x) => x.car.name));
    return {
      value: rank / list.length, about: [S.winner.code, ...first.slice(0, 3).map((x) => x.car.code)], link: S.link,
      text: say(`At the speed trap ${S.winner.name} was only ${nth(rank)} of ${list.length}, with ${KMH(own.v)}. That was enough to win.`, `La radarul de viteză, ${S.winner.name} a fost abia pe locul ${rank} din ${list.length}, cu ${KMH(own.v)}. Pentru victorie a ajuns.`),
      detail: say(`Highest: ${who.en}, ${KMH(first[0].v)}. Counted: cars that got past half distance.`, `Cea mai mare viteză: ${who.ro}, ${KMH(first[0].v)}. Numărate: mașinile trecute de jumătatea cursei.`),
    };
  },

  'pace.trap-far'(S) {
    if (!S.has('trap')) return null;
    const [first, second] = trap(S.cars);
    if (!first || first.v === second?.v || !first.car.flag || first.car.pos < 10) return null;
    return {
      value: first.car.pos, about: [first.car.code], link: S.link,
      text: say(`Highest speed at the trap: ${first.car.name}, ${KMH(first.v)}. Place at the finish: ${first.car.pos}.`, `Cea mai mare viteză la radar: ${first.car.name}, ${KMH(first.v)}. Locul la sosire: ${first.car.pos}.`),
    };
  },
};
