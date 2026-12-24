// One race against all Grands Prix since 1950. The history knows winners, podiums, poles and the
// grid place of the winner, so only such sentences may say "first since". Everything is told as it
// stood on the day of the race: later races do not count.
import { before, share, since, until } from './past.js';
import { DRIVERS, GPS, RACES, TIMES, WINS, YEARS, capital, few, names, nth, nthRo, say } from './words.js';

/** The race, all races up to it, and how to name people of today and of 1957. */
function frame(S) {
  if (!S.past) return null;
  const { H, past: race } = S;
  const own = new Map([[race.win, S.winner.name]]);
  for (const car of S.cars) { const id = H.find(car.name); if (id) own.set(id, car.name); }
  const code = (id) => S.cars.find((car) => own.get(id) === car.name)?.code;
  return {
    H, race, i: race.i, all: H.races.slice(0, race.i + 1), name: (id) => own.get(id) ?? H.driver(id), about: (...ids) => ids.map(code).filter(Boolean),
    winner: S.winner.name, team: H.team(race.team),
  };
}
const history = (params) => ({ id: 'facts', params });

/** For every race: what `measure` says of it; kept, because many facts ask for the same list. */
const lists = new WeakMap();
function overAll(H, name, measure) {
  if (!lists.has(H)) lists.set(H, new Map());
  const own = lists.get(H);
  if (!own.has(name)) own.set(name, H.races.map(measure));
  return own.get(name);
}
/** Share of the races up to i of which `measure` is at least `value`. */
const atLeast = (H, name, measure, i, value) => share(overAll(H, name, measure).slice(0, i + 1), (v) => v >= value);

const streakOf = (H, key) => (race) => { let k = 1; while (H.races[race.i - k]?.[key] === race[key]) k += 1; return k; };
const waitOf = (H, map, key) => (race) => { const last = before(map.get(race[key]), race.i); return last === null ? 0 : race.i - last - 1; };
const trio = (race) => [...race.podium].sort().join('/');

export const past = {
  'past.grid'(S) {
    const F = frame(S);
    // In a shared car the grid place is that of the car, not of both drivers.
    if (!F || !(F.race.grid >= 3) || F.race.shared) return null;
    const { race, all, H } = F;
    const last = all.slice(0, -1).findLast((r) => r.grid >= race.grid && !r.shared);
    return {
      p: share(all, (r) => r.grid >= race.grid), about: F.about(race.win), link: S.link,
      text: last
        ? say(`${F.winner} won from ${nth(race.grid)} on the grid. The last win from that far back or further: ${F.name(last.win)}, ${H.label(last)}, from ${nth(last.grid)}.`, `${F.winner} a câștigat de pe locul ${race.grid} al grilei. Ultima victorie de cel puțin la fel de departe: ${F.name(last.win)}, ${H.label(last)}, de pe locul ${last.grid}.`)
        : say(`${F.winner} won from ${nth(race.grid)} on the grid. Nobody had done that from so far back in the ${GPS(all.length - 1).en} before.`, `${F.winner} a câștigat de pe locul ${race.grid} al grilei. În cele ${GPS(all.length - 1).ro} de până atunci, nimeni nu mai câștigase de atât de departe.`),
      detail: last ? say(`${capital(GPS(race.i - last.i).en)} earlier.`, `Cu ${GPS(race.i - last.i).ro} înainte.`) : null,
      draw: { type: 'places', n: Math.max(S.starters.length, race.grid), from: race.grid, to: 1 },
    };
  },

  'past.pole-curse'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, all } = F;
    const here = H.circuits.get(race.c).filter((k) => k <= race.i).map((k) => H.races[k]);
    const q = share(all, (r) => r.grid === 1);
    const older = here.slice(0, -1);
    const last = older.findLastIndex((r) => r.grid === 1);
    const dry = older.length - 1 - last;
    if (race.grid === 1) {
      if (dry < 3 || last < 0) return null;
      return {
        p: (1 - q) ** dry, about: F.about(race.win), link: history({ c: race.c }),
        text: say(`The first win from pole at ${H.place(race.c)} since ${older[last].y}. In between: ${RACES(dry).en} won from elsewhere.`, `Prima victorie din pole la ${H.place(race.c)} din ${older[last].y} încoace. Între ele, ${RACES(dry).ro} fără victorie din pole.`),
        detail: say(`${older[last].y}: ${F.name(older[last].win)}. ${race.y}: ${F.winner}.`, `${older[last].y}: ${F.name(older[last].win)}. ${race.y}: ${F.winner}.`),
        draw: poleRow(here.slice(last)),
      };
    }
    if (dry < 2) return null;
    return {
      p: (1 - q) ** (dry + 1), about: F.about(race.win, race.pole), link: history({ c: race.c }),
      text: last < 0
        ? say(`Nobody has ever won from pole at ${H.place(race.c)}: ${RACES(dry + 1).en} so far${since(here[0]).en}.`, `La ${H.place(race.c)} încă nu s-a câștigat niciodată din pole, după ${RACES(dry + 1).ro}${since(here[0]).ro}.`)
        : say(`The ${nth(dry + 1)} race in a row at ${H.place(race.c)} that was not won from pole.`, `A ${dry + 1}-a cursă la rând la ${H.place(race.c)} care nu se câștigă din pole.`),
      detail: last < 0 ? null : say(`The last one: ${F.name(older[last].win)}, ${older[last].y}.`, `Ultima din pole: ${F.name(older[last].win)}, ${older[last].y}.`),
      draw: poleRow(here.slice(Math.max(0, last))),
    };
  },

  'past.pole-run'(S) {
    const F = frame(S);
    if (!F || F.race.grid !== 1) return null;
    const { race, H, all } = F;
    const here = H.circuits.get(race.c).filter((k) => k <= race.i).map((k) => H.races[k]);
    const last = here.findLastIndex((r) => r.grid !== 1);
    const run = here.length - 1 - last;
    if (run < 3) return null;
    return {
      p: share(all, (r) => r.grid === 1) ** run, about: F.about(race.win), link: history({ c: race.c }),
      text: say(`At ${H.place(race.c)} pole has now won ${run} times in a row.`, `La ${H.place(race.c)} s-a câștigat din pole de ${run} ori la rând.`),
      detail: last < 0 ? null : say(`The last to win from another place: ${F.name(here[last].win)}, ${here[last].y}, from ${nth(here[last].grid)}.`, `Ultima victorie de pe alt loc: ${F.name(here[last].win)}, ${here[last].y}, de pe ${here[last].grid}.`),
      draw: poleRow(here.slice(Math.max(0, last))),
    };
  },

  'past.first-win'(S) {
    const F = frame(S);
    if (!F || until(F.H.wins.get(F.race.win), F.i) !== 1) return null;
    const { race, H, i } = F;
    const first = [...H.wins.values()].filter((list) => list[0] <= i);
    const podiums = until(H.podiums.get(race.win), i) - 1;
    return {
      p: share(H.races.slice(0, i + 1), (r) => H.wins.get(r.win)[0] === r.i), about: F.about(race.win), link: history({ d: race.win }),
      text: say(`A first: ${F.winner} is driver number ${first.length} to win a Grand Prix since 1950.`, `Premieră: ${F.winner} e pilotul cu numărul ${first.length} care câștigă un Mare Premiu din 1950 încoace.`),
      detail: podiums > 0
        ? say(`Podiums before this win: ${podiums}. The Indianapolis 500 of the fifties counts too.`, `Podiumuri înainte de această victorie: ${podiums}. Se numără și cursele de 500 de mile de la Indianapolis din anii '50.`)
        : say('It was also the first podium.', 'A fost și primul podium.'),
    };
  },

  'past.first-podium'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, i } = F;
    const fresh = race.podium.filter((id) => id !== race.win && H.podiums.get(id)[0] === i);
    if (!fresh.length || race.y < 1951) return null;
    const usual = overAll(H, 'fresh', (r) => r.podium.filter((id) => H.podiums.get(id)?.[0] === r.i).length).slice(0, i + 1);
    return {
      p: share(usual, (n) => n >= fresh.length), about: F.about(...fresh), link: history({ d: fresh[0] }),
      text: say(`First podium${since(race).en}: ${names(fresh.map(F.name)).en}.`, `Primul podium${since(race).ro}: ${names(fresh.map(F.name)).ro}.`),
      detail: say(`Until that day ${[...H.podiums.values()].filter((l) => l[0] < i).length} drivers had stood on one since 1950.`, `Până în ziua aceea, din 1950 încoace, ajunseseră pe podium ${DRIVERS([...H.podiums.values()].filter((l) => l[0] < i).length).ro}.`),
    };
  },

  'past.podium-again'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, i } = F;
    const wait = (r, id) => { const last = before(H.podiums.get(id), r.i); return last === null ? 0 : r.i - last - 1; };
    const top = race.podium.map((id) => ({ id, n: wait(race, id) })).sort((a, b) => b.n - a.n)[0];
    if (!top || top.n < 15) return null;
    const last = H.races[before(H.podiums.get(top.id), i)];
    return {
      p: atLeast(H, 'podium-wait', (r) => Math.max(...r.podium.filter(Boolean).map((id) => wait(r, id))), i, top.n), about: F.about(top.id), link: history({ d: top.id }),
      text: say(`${F.name(top.id)} was back on a podium after ${GPS(top.n).en} without one.`, `${F.name(top.id)} a revenit pe podium după ${GPS(top.n).ro} de pauză.`),
      detail: say(`The one before: ${H.label(last)}.`, `Podiumul anterior: ${H.label(last)}.`),
      draw: { type: 'years', from: last.d, to: race.d, marks: [last.d, race.d] },
    };
  },

  'past.level'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, i } = F;
    const n = until(H.wins.get(race.win), i);
    const counts = [...H.wins].map(([id, list]) => ({ id, n: until(list, i) })).filter((x) => x.n);
    const same = counts.filter((x) => x.n === n && x.id !== race.win);
    if (n < 4 || !same.length || same.length > 3) return null;
    const more = counts.filter((x) => x.n > n).length;
    return {
      p: (more + same.length + 1) / counts.length, about: F.about(race.win), link: history({ d: race.win }),
      text: say(`Win number ${n} for ${F.winner}: now level with ${names(same.map((x) => F.name(x.id))).en}.`, `Victoria cu numărul ${n} pentru ${F.winner}: exact câte ${same.length > 1 ? 'au' : 'are'} ${names(same.map((x) => F.name(x.id))).ro}.`),
      detail: say(`Drivers with more wins on that day: ${more}.`, `Piloți cu mai multe victorii la acea dată: ${more}.`),
    };
  },

  'past.driver-wait'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, i } = F;
    const measure = waitOf(H, H.wins, 'win');
    const n = measure(race);
    if (n < 15) return null;
    const last = H.races[before(H.wins.get(race.win), i)];
    return {
      p: atLeast(H, 'driver-wait', measure, i, n), about: F.about(race.win), link: history({ d: race.win }),
      text: say(`${capital(GPS(n).en)} went by between two wins of ${F.winner}.`, `${F.winner} a câștigat din nou după ${GPS(n).ro} fără victorie.`),
      detail: say(`The one before: ${H.label(last)}.`, `Victoria anterioară: ${H.label(last)}.`),
      draw: { type: 'years', from: last.d, to: race.d, marks: [last.d, race.d] },
    };
  },

  'past.team-wait'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, i } = F;
    const measure = waitOf(H, H.teams, 'team');
    const n = measure(race);
    if (n < 15) return null;
    const last = H.races[before(H.teams.get(race.team), i)];
    return {
      p: atLeast(H, 'team-wait', measure, i, n), about: F.about(race.win), link: history({ t: race.team }),
      text: say(`${F.team} had not won for ${GPS(n).en}.`, `${F.team} nu mai câștigase de ${GPS(n).ro}.`),
      detail: say(`The win before: ${F.name(last.win)}, ${H.label(last)}.`, `Victoria anterioară: ${F.name(last.win)}, ${H.label(last)}.`),
      draw: { type: 'years', from: last.d, to: race.d, marks: [last.d, race.d] },
    };
  },

  'past.team-first'(S) {
    const F = frame(S);
    if (!F || F.H.teams.get(F.race.team)[0] !== F.i || F.race.y < 1951) return null;
    const { H, i } = F;
    return {
      p: share(H.races.slice(0, i + 1), (r) => H.teams.get(r.team)[0] === r.i), about: F.about(F.race.win), link: history({ t: F.race.team }),
      text: say(`The first Grand Prix win for ${F.team}.`, `Prima victorie ${F.team} într-un Mare Premiu.`),
      // Renault won a Grand Prix in 1906, Ferrari in 1949.
      detail: say('Counted since 1950.', 'Se numără cursele din 1950 încoace.'),
    };
  },

  'past.here-again'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, i } = F;
    const winsHere = (id, k) => H.wins.get(id).filter((j) => j <= k && H.races[j].c === race.c);
    const own = winsHere(race.win, i);
    if (own.length < 2) return null;
    const all = [...new Set(H.circuits.get(race.c).filter((k) => k <= i).flatMap((k) => H.winnersOf(H.races[k])))].map((id) => ({ id, n: winsHere(id, i).length }));
    const record = Math.max(...all.map((x) => x.n));
    const same = few(all.filter((x) => x.n === record && x.id !== race.win).map((x) => F.name(x.id)));
    const measure = (r) => H.wins.get(r.win).filter((j) => j <= r.i && H.races[j].c === r.c).length;
    return {
      p: atLeast(H, 'here', measure, i, own.length), about: F.about(race.win), link: history({ c: race.c }),
      text: say(`${F.winner} has now won at ${H.place(race.c)} ${TIMES(own.length).en}: ${names(own.map((j) => H.races[j].y)).en}.`, `${F.winner} a câștigat la ${H.place(race.c)} ${TIMES(own.length).ro}: ${names(own.map((j) => H.races[j].y)).ro}.`),
      detail: own.length < record ? say(`The record there since 1950: ${WINS(record).en}, ${same.en}.`, `Recordul circuitului din 1950 încoace: ${WINS(record).ro}, ${same.ro}.`)
        : say(`${same.en && `As often as ${same.en}. `}Nobody has won there more often since 1950.`, `${same.ro && `La fel de des ca ${same.ro}. `}Din 1950 încoace, nimeni n-a câștigat acolo mai des.`),
    };
  },

  'past.streak'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, i } = F;
    const measure = streakOf(H, 'win');
    const n = measure(race);
    if (n < 3) return null;
    return {
      p: atLeast(H, 'streak', measure, i, n), about: F.about(race.win), link: history({ d: race.win }),
      text: say(`The ${nth(n)} Grand Prix in a row won by ${F.winner}.`, `Al ${n}-lea Mare Premiu la rând câștigat de ${F.winner}.`),
      detail: say(`Since ${H.label(H.races[i - n + 1])}.`, `Începând cu ${H.label(H.races[i - n + 1])}.`),
    };
  },

  'past.streak-over'(S) {
    const F = frame(S);
    if (!F || F.i < 1) return null;
    const { race, H, i } = F;
    const measure = streakOf(H, 'win');
    const last = H.races[i - 1];
    const n = measure(last);
    if (last.win === race.win || n < 3) return null;
    const broken = overAll(H, 'streak-over', (r) => (r.i && H.races[r.i - 1].win !== r.win ? measure(H.races[r.i - 1]) : 0));
    return {
      p: share(broken.slice(0, i + 1), (v) => v >= n), about: F.about(race.win, last.win), link: history({ d: last.win }),
      text: say(`${F.winner} put an end to ${WINS(n).en} in a row by ${F.name(last.win)}.`, `${F.winner} a oprit seria: înainte, ${WINS(n).ro} la rând pentru ${F.name(last.win)}.`),
    };
  },

  'past.team-streak'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, i } = F;
    const measure = streakOf(H, 'team');
    const n = measure(race);
    if (n < 4) return null;
    const who = [...new Set(H.races.slice(i - n + 1, i + 1).map((r) => F.name(r.win)))];
    if (who.length < 2) return null;
    return {
      p: atLeast(H, 'team-streak', measure, i, n), about: F.about(race.win), link: history({ t: race.team }),
      text: say(`The ${nth(n)} Grand Prix in a row for ${F.team}.`, `${F.team}: ${n}${n >= 20 ? ' de' : ''} Mari Premii câștigate la rând.`),
      detail: say(`With ${names(who).en}.`, `Cu ${names(who).ro}.`),
    };
  },

  'past.carousel'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, i } = F;
    const measure = (r) => { const seen = new Set(); let k = r.i; while (k >= 0 && !seen.has(H.races[k].win)) { seen.add(H.races[k].win); k -= 1; } return seen.size; };
    const n = measure(race);
    if (n < 4) return null;
    return {
      p: atLeast(H, 'carousel', measure, i, n), about: F.about(race.win), link: { id: 'season', params: { y: race.y } },
      text: say(`${n} Grands Prix in a row, ${n} different winners.`, `${n} Mari Premii la rând, ${n} câștigători diferiți.`),
      detail: say(`${names(H.races.slice(i - n + 1, i + 1).map((r) => F.name(r.win))).en}.`, `${names(H.races.slice(i - n + 1, i + 1).map((r) => F.name(r.win))).ro}.`),
    };
  },

  'past.trio'(S) {
    const F = frame(S);
    if (!F || F.race.podium.length !== 3) return null;
    const { race, H, i } = F;
    const count = new Map();
    const times = overAll(H, 'trio', (r) => { const key = trio(r); count.set(key, (count.get(key) ?? 0) + 1); return count.get(key); });
    const n = times[i];
    if (n < 2) return null;
    const last = H.races.slice(0, i).findLast((r) => trio(r) === trio(race));
    return {
      p: share(times.slice(0, i + 1), (v) => v >= n), about: F.about(...race.podium), link: S.link,
      text: say(`The same three on the podium for the ${nth(n)} time: ${names(race.podium.map(F.name)).en}.`, `Aceiași trei pe podium pentru ${nthRo(n)} oară: ${names(race.podium.map(F.name)).ro}.`),
      detail: say(`In any order. The time before: ${H.label(last)}.`, `În orice ordine. Data trecută: ${H.label(last)}.`),
    };
  },

  'past.years-ago'(S) {
    const F = frame(S);
    if (!F) return null;
    const { race, H, all } = F;
    const then = (r, n) => H.circuits.get(r.c).map((k) => H.races[k]).find((o) => o.y === r.y - n) ?? null;
    const n = [70, 60, 50, 40, 30, 25, 20].find((k) => then(race, k));
    if (!n) return null;
    const old = then(race, n);
    return {
      p: share(all, (r) => then(r, n)), about: [], link: { id: 'race', params: { s: `h${old.y}-${old.r}` } },
      text: say(`${YEARS(n).en} earlier at ${H.place(race.c)}, ${H.driver(old.win)} won for ${H.team(old.team)}, from ${old.grid === 1 ? 'pole' : `${nth(old.grid)} on the grid`}.`, `Cu ${YEARS(n).ro} mai devreme, la ${H.place(race.c)}, ${H.driver(old.win)} câștiga pentru ${H.team(old.team)}, ${old.grid === 1 ? 'din pole' : `de pe locul ${old.grid}`}.`),
      detail: old.podium.length === 3 ? say(`The podium of ${old.y}: ${names(old.podium.map(H.driver)).en}.`, `Podiumul din ${old.y}: ${names(old.podium.map(H.driver)).ro}.`) : null,
    };
  },
};

/** One dot for each race at a track: filled when it was won from pole. */
const poleRow = (races) => ({
  type: 'dots', dots: races.slice(-24).map((r) => ({ on: r.grid === 1, label: String(r.y) })),
  note: say('filled: won from pole', 'plin: victorie din pole'),
});
