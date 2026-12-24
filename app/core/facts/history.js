// Facts about a track, a driver or a team over all Grands Prix since 1950, from data/history.json:
// winners, podiums, poles and the grid place of each winner. Without a choice: the best of all.
import { counted, readHistory, share, since, yearsBetween } from './past.js';
import { best, chains, tops } from './read.js';
import { DRIVERS, GPS, PERCENT, PODIUMS, POLES, TEAMS, TIMES, TRACKS, WINS, YEARS, capital, day, few, names, nth, say } from './words.js';

const cache = new WeakMap();
/** Figures of every track, driver and team, so that one can be ranked among all. */
function figures(H) {
  if (!cache.has(H)) {
    const drivers = new Map(Object.keys(H.history.drivers).map((id) => [id, driver(H, id)]));
    cache.set(H, {
      tracks: new Map([...H.circuits].map(([id, list]) => [id, track(H, id, list.map((i) => H.races[i]))])),
      drivers,
      winners: [...drivers.values()].filter((d) => d.wins.length),
      teams: new Map([...H.teams].map(([id, list]) => [id, team(H, id, list.map((i) => H.races[i]))])),
    });
  }
  return cache.get(H);
}

const tally = (list) => {
  const count = new Map();
  for (const key of list) count.set(key, (count.get(key) ?? 0) + 1);
  return [...count].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n);
};
/** All that share the first place of a tally. */
const firsts = (list) => list.filter((x) => x.n === list[0]?.n);
/** The longest wait between two entries of a list of races: { from, to, n } with n races in between. */
const longestWait = (races) => best(races.slice(1).map((to, k) => ({ from: races[k], to, n: to.i - races[k].i - 1 })), (x) => x.n);
/** The wins from furthest back. In a shared car the grid place is that of the car, not of both drivers: then none. */
const deepest = (races) => { const list = tops(races, (r) => r.grid ?? 0); return list.some((r) => r.shared) ? [] : list; };
/** The longest rows of races without another one in between, all that are equally long. */
const streaks = (races) => chains(races, (a, b) => b.i === a.i + 1);

function track(H, id, races) {
  const wins = tally(races.flatMap(H.winnersOf));
  // The longest rows of wins of one driver here, all that are equally long: [{ id, races }].
  const runs = tops(wins.flatMap((w) => chains(races.filter((r) => H.winnersOf(r).includes(w.id)), (a, b) => races.indexOf(b) === races.indexOf(a) + 1)
    .map((list) => ({ id: w.id, races: list }))), (run) => run.races.length).sort((a, b) => a.races[0].i - b.races[0].i);
  const won = new Set(wins.map((w) => w.id));
  const podiums = tally(races.flatMap((r) => r.podium).filter((d) => d && !won.has(d)));
  const poles = tally(races.map((r) => r.pole).filter((d) => d && !won.has(d)));
  const gap = best(races.slice(1).map((to, k) => ({ from: races[k], to, n: to.y - races[k].y })), (x) => x.n);
  return {
    id, races, wins, teams: tally(races.map((r) => r.team)), podiums, poles, runs, gap, pole: share(races, (r) => r.grid === 1),
    deep: deepest(races), fresh: races.flatMap((r) => H.winnersOf(r).filter((d) => H.wins.get(d)[0] === r.i).map((d) => ({ id: d, y: r.y }))),
  };
}

function driver(H, id) {
  const of = (map) => (map.get(id) ?? []).map((i) => H.races[i]);
  const [wins, podiums, poles] = [of(H.wins), of(H.podiums), of(H.poles)];
  const mates = tally(podiums.flatMap((r) => r.podium.filter((d) => d && d !== id)));
  const homes = tally(wins.map((r) => r.c));
  const never = tally(podiums.map((r) => r.c).filter((c) => !homes.some((h) => h.id === c)));
  return {
    id, wins, podiums, poles, streaks: streaks(wins), mates, homes, never, teams: tally(wins.map((r) => r.team)), years: tally(wins.map((r) => r.y)),
    titles: Object.entries(H.history.champions ?? {}).filter(([, c]) => c.driver === id).map(([y]) => Number(y)),
    before: wins.length ? podiums.filter((r) => r.i < wins[0].i).length : podiums.length, wait: longestWait(wins), deep: deepest(wins),
    fromPole: wins.filter((r) => r.pole === id).length,
  };
}

function team(H, id, races) {
  return { id, races, drivers: tally(races.flatMap(H.winnersOf)), years: tally(races.map((r) => r.y)), wait: longestWait(races), streaks: streaks(races) };
}

const link = (params) => ({ id: 'facts', params });
const list = (H, all) => names(all.map((x) => H.driver(x.id)));
const span = (from, to) => ({ type: 'years', from: from.d, to: to.d, marks: [from.d, to.d] });

/** The longest rows of wins of a driver or a team: one is told, two are both told, of more the latest. */
function inARow(H, who, runs) {
  const n = GPS(runs[0].length);
  const from = (run) => say(`from ${H.label(run[0])} to ${H.label(run.at(-1))}`, `de la ${H.label(run[0])} până la ${H.label(run.at(-1))}`);
  if (runs.length === 1) return say(`${who} once won ${n.en} in a row, ${from(runs[0]).en}.`, `${who} a câștigat o dată ${n.ro} la rând, ${from(runs[0]).ro}.`);
  if (runs.length === 2) return say(`${who} twice won ${n.en} in a row: ${names(runs.map((run) => from(run).en)).en}.`, `${who} a câștigat de două ori câte ${n.ro} la rând: ${names(runs.map((run) => from(run).ro)).ro}.`);
  return say(`${who} won ${n.en} in a row ${TIMES(runs.length).en}. The latest: ${from(runs.at(-1)).en}.`, `${who} a câștigat ${TIMES(runs.length).ro} câte ${n.ro} la rând. Ultima serie: ${from(runs.at(-1)).ro}.`);
}

/**
 * Until 1960 the Indianapolis 500 was a race of the championship, almost always without the others of
 * the year. It ends a run here; where the run is longer without it (Ascari: 7 and 9), that is said too.
 */
function countedRuns(H, races, runs) {
  const indy = (race) => race.c === 'indianapolis' && race.y <= 1960;
  const rest = H.races.filter((race) => !indy(race));
  const n = chains(races.filter((race) => !indy(race)), (a, b) => rest.indexOf(b) === rest.indexOf(a) + 1)[0]?.length ?? 0;
  return n > runs[0].length
    ? say(`Counted since 1950, the Indianapolis 500 included. Without it: ${n} in a row.`, `Numărate din 1950 încoace, cu tot cu cursa de 500 de mile de la Indianapolis. Fără ea: ${n} la rând.`)
    : counted(races[0]);
}

export const TRACK = {
  'track.once'({ H, all, own }) {
    if (own.races.length !== 1 || own.races[0].y >= H.last) return null;
    const [race] = own.races;
    return {
      p: share([...all.tracks.values()], (t) => t.races.length === 1), link: link({ c: own.id }),
      text: say(`Exactly one Grand Prix at ${H.place(own.id)} since 1950: ${day(race.d).en}, won by ${H.driver(race.win)}.`, `Un singur Mare Premiu la ${H.place(own.id)} din 1950 încoace: ${day(race.d).ro}, câștigat de ${H.driver(race.win)}.`),
    };
  },

  'track.count'({ H, all, own }) {
    const n = own.races.length;
    if (n < 20) return null;
    const rank = [...all.tracks.values()].filter((t) => t.races.length > n).length + 1;
    return {
      p: rank / all.tracks.size, link: link({ c: own.id }),
      text: rank === 1
        ? say(`No track has seen more Grands Prix than ${H.place(own.id)}: ${n} since 1950.`, `Niciun circuit n-a avut mai multe curse decât ${H.place(own.id)}: ${n} din 1950 încoace.`)
        : say(`${capital(GPS(n).en)} at ${H.place(own.id)} since 1950. Only ${rank - 1} ${rank === 2 ? 'track has' : 'tracks have'} seen more.`, `${capital(GPS(n).ro)} la ${H.place(own.id)} din 1950 încoace. Mai multe ${rank === 2 ? 'a avut doar un circuit' : `au avut doar ${rank - 1} circuite`}.`),
    };
  },

  'track.king'({ H, all, own }) {
    const top = firsts(own.wins);
    if (top[0].n < 3 || top.length > 2) return null;
    return {
      p: share([...all.tracks.values()], (t) => t.wins[0].n >= top[0].n), link: link({ c: own.id }),
      text: say(`${H.place(own.id)} belongs to ${list(H, top).en}: ${top[0].n} wins${top.length > 1 ? ' each' : ''} in ${GPS(own.races.length).en}${since(own.races[0]).en}.`, `Cele mai multe victorii la ${H.place(own.id)}: ${list(H, top).ro}, ${top[0].n}${top.length > 1 ? ' fiecare' : ''}, în ${GPS(own.races.length).ro}${since(own.races[0]).ro}.`),
      detail: top.length === 1 ? say(`In ${names(own.races.filter((r) => H.winnersOf(r).includes(top[0].id)).map((r) => r.y)).en}.`, `În ${names(own.races.filter((r) => H.winnersOf(r).includes(top[0].id)).map((r) => r.y)).ro}.`) : null,
      draw: { type: 'bars', rows: own.wins.slice(0, 5).map((w) => ({ label: H.driver(w.id), value: w.n, strong: w.n === top[0].n })), note: say('wins', 'victorii') },
    };
  },

  'track.team'({ H, all, own }) {
    const [top, ...rest] = own.teams;
    const next = firsts(rest);
    if (top.n < 5 || next[0]?.n === top.n) return null;
    const second = few(next.map((x) => H.team(x.id)), TEAMS);
    return {
      p: share([...all.tracks.values()], (t) => t.teams[0].n >= top.n), link: link({ c: own.id }),
      text: say(`${H.team(top.id)} won ${top.n} of the ${GPS(own.races.length).en} at ${H.place(own.id)}${since(own.races[0]).en}.`, `${H.team(top.id)} a câștigat ${top.n} din cele ${GPS(own.races.length).ro} de la ${H.place(own.id)}${since(own.races[0]).ro}.`),
      detail: next.length ? say(`Next: ${second.en}, ${next[0].n}${next.length > 1 ? ' each' : ''}.`, `Pe locul 2: ${second.ro}, ${next.length > 1 ? 'câte ' : ''}${next[0].n}.`) : null,
      draw: { type: 'bars', rows: own.teams.slice(0, 5).map((w) => ({ label: H.team(w.id), value: w.n, strong: w === top })), note: say('wins', 'victorii') },
    };
  },

  'track.pole'({ H, all, own }) {
    if (own.races.length < 8) return null;
    const usual = share(H.races, (r) => r.grid === 1);
    const high = own.pole >= usual;
    if (Math.abs(own.pole - usual) < 0.1) return null;
    const known = [...all.tracks.values()].filter((t) => t.races.length >= 8);
    const n = own.races.filter((r) => r.grid === 1).length;
    return {
      p: share(known, (t) => (high ? t.pole >= own.pole : t.pole <= own.pole)), link: link({ c: own.id }),
      text: high
        ? say(`At ${H.place(own.id)} pole is worth a lot: ${n} of ${GPS(own.races.length).en}${since(own.races[0]).en} were won from there.`, `La ${H.place(own.id)}, pole-ul contează: ${n} din ${GPS(own.races.length).ro}${since(own.races[0]).ro} s-au câștigat de acolo.`)
        : say(`At ${H.place(own.id)} pole promises little: ${n} of ${GPS(own.races.length).en}${since(own.races[0]).en} were won from there.`, `La ${H.place(own.id)}, pole-ul nu promite mult: ${n} din ${GPS(own.races.length).ro}${since(own.races[0]).ro} s-au câștigat de acolo.`),
      detail: say(`${PERCENT(own.pole)}. All tracks since 1950: ${PERCENT(usual)}.`, `${PERCENT(own.pole)}. Pe toate circuitele, din 1950: ${PERCENT(usual)}.`),
      draw: { type: 'dots', dots: own.races.slice(-30).map((r) => ({ on: r.grid === 1, label: String(r.y) })), note: say('filled: won from pole', 'plin: victorie din pole') },
    };
  },

  'track.deep'({ H, own }) {
    const [race, ...others] = own.deep;
    if (!race || race.grid < 7) return null;
    const who = others.length ? names(own.deep.map((r) => `${H.driver(r.win)} (${r.y})`)) : say(`${H.driver(race.win)}, ${race.y}`, `${H.driver(race.win)}, ${race.y}`);
    return {
      p: share(H.races, (r) => r.grid >= race.grid), link: { id: 'race', params: { s: `h${race.y}-${race.r}` } },
      text: say(`From ${nth(race.grid)} on the grid to the win at ${H.place(own.id)}: ${who.en}.`, `De pe locul ${race.grid} al grilei la victorie, la ${H.place(own.id)}: ${who.ro}.`),
      detail: say('Nobody has won there from further back since 1950.', 'Din 1950 încoace, nimeni n-a câștigat acolo de mai departe.'),
      draw: { type: 'places', n: Math.max(20, race.grid), from: race.grid, to: 1 },
    };
  },

  'track.away'({ H, all, own }) {
    if (!own.gap || own.gap.n < 8) return null;
    const { from, to, n } = own.gap;
    return {
      p: share([...all.tracks.values()], (t) => (t.gap?.n ?? 0) >= n), link: link({ c: own.id }),
      text: say(`For ${YEARS(n).en}, from ${from.y} to ${to.y}, there was no Grand Prix at ${H.place(own.id)}.`, `Între ${from.y} și ${to.y}, ${YEARS(n).ro}, la ${H.place(own.id)} nu s-a ținut niciun Mare Premiu.`),
      detail: say(`Last winner before: ${H.driver(from.win)}. First winner after: ${H.driver(to.win)}.`, `Ultima victorie dinainte: ${H.driver(from.win)}. Prima de după: ${H.driver(to.win)}.`),
      draw: span(from, to),
    };
  },

  'track.run'({ H, all, own }) {
    const [run, ...others] = own.runs;
    const n = run.races.length;
    if (n < 3) return null;
    const years = (x) => `${H.driver(x.id)} (${x.races[0].y}–${x.races.at(-1).y})`;
    return {
      p: share([...all.tracks.values()], (t) => t.runs[0].races.length >= n), link: link({ c: own.id }),
      text: others.length
        ? say(`${n} wins in a row at ${H.place(own.id)}: ${names(own.runs.map(years)).en}.`, `${n} victorii la rând la ${H.place(own.id)}: ${names(own.runs.map(years)).ro}.`)
        : say(`${H.driver(run.id)} won ${n} races in a row at ${H.place(own.id)}, from ${run.races[0].y} to ${run.races.at(-1).y}.`, `${H.driver(run.id)} a câștigat ${n} curse la rând la ${H.place(own.id)}, din ${run.races[0].y} până în ${run.races.at(-1).y}.`),
    };
  },

  'track.unlucky'({ H, all, own }) {
    const top = firsts(own.podiums);
    if (!top.length || top[0].n < 3 || top.length > 2) return null;
    return {
      p: share([...all.tracks.values()], (t) => (t.podiums[0]?.n ?? 0) >= top[0].n), link: link({ c: own.id }),
      text: say(`${list(H, top).en}: on the podium at ${H.place(own.id)} ${TIMES(top[0].n).en}${top.length > 1 ? ' each' : ''}, never on the top step.`, `${list(H, top).ro}: ${PODIUMS(top[0].n).ro}${top.length > 1 ? ' fiecare' : ''} la ${H.place(own.id)}, niciodată pe treapta de sus.`),
      detail: counted(own.races.find((r) => top.some((x) => r.podium.includes(x.id)))),
    };
  },

  'track.pole-no-win'({ H, all, own }) {
    const top = firsts(own.poles);
    if (!top.length || top[0].n < 2 || top.length > 2) return null;
    return {
      p: share([...all.tracks.values()], (t) => (t.poles[0]?.n ?? 0) >= top[0].n), link: link({ c: own.id }),
      text: say(`${list(H, top).en} took ${POLES(top[0].n).en}${top.length > 1 ? ' each' : ''} at ${H.place(own.id)} and never won there.`, `${list(H, top).ro}: ${POLES(top[0].n).ro}${top.length > 1 ? ' fiecare' : ''} la ${H.place(own.id)}, nicio victorie.`),
      detail: counted(own.races.find((r) => top.some((x) => r.pole === x.id))),
    };
  },

  'track.first-wins'({ H, all, own }) {
    if (own.fresh.length < 3) return null;
    return {
      p: share([...all.tracks.values()], (t) => t.fresh.length >= own.fresh.length), link: link({ c: own.id }),
      text: say(`${DRIVERS(own.fresh.length).en} won their first Grand Prix at ${H.place(own.id)}.`, `${DRIVERS(own.fresh.length).ro} au câștigat primul lor Mare Premiu la ${H.place(own.id)}.`),
      detail: say(`Counted since 1950: ${names(own.fresh.map((x) => `${H.driver(x.id)} (${x.y})`)).en}.`, `Numărate din 1950 încoace: ${names(own.fresh.map((x) => `${H.driver(x.id)} (${x.y})`)).ro}.`),
    };
  },
};

export const DRIVER = {
  'driver.rank'({ H, all, own }) {
    const n = own.wins.length;
    if (n < 5) return null;
    const rank = all.winners.filter((d) => d.wins.length > n).length + 1;
    const same = all.winners.filter((d) => d !== own && d.wins.length === n);
    return {
      p: rank / all.winners.length, link: link({ d: own.id }),
      text: rank === 1 && !same.length
        ? say(`${H.driver(own.id)}: ${WINS(n).en}, more than anybody since 1950.`, `${H.driver(own.id)}: ${WINS(n).ro}, mai multe decât oricine din 1950 încoace.`)
        : say(`${H.driver(own.id)}: ${WINS(n).en}, ${nth(rank)} on the list since 1950.`, `${H.driver(own.id)}: ${WINS(n).ro}, locul ${rank} pe lista din 1950 încoace.`),
      detail: same.length ? say(`Level with ${list(H, same).en}.`, `La egalitate cu ${list(H, same).ro}.`) : null,
    };
  },

  'driver.no-win'({ H, all, own }) {
    if (own.wins.length || own.podiums.length < 3) return null;
    const without = [...all.drivers.values()].filter((d) => !d.wins.length && d.podiums.length);
    const rank = without.filter((d) => d.podiums.length > own.podiums.length).length + 1;
    const same = few(without.filter((d) => d !== own && d.podiums.length === own.podiums.length).map((d) => H.driver(d.id)));
    const from = since(own.podiums[0]);
    return {
      p: rank / without.length, link: link({ d: own.id }),
      text: say(`${H.driver(own.id)} stood on the podium ${TIMES(own.podiums.length).en}${from.en} and never on the top step.`, `${H.driver(own.id)}: ${PODIUMS(own.podiums.length).ro}${from.ro} și nicio victorie.`),
      detail: rank > 1 ? null : say(`Nobody has more podiums without a win since 1950.${same.en && ` Level: ${same.en}.`}`, `Din 1950 încoace, nimeni n-are mai multe podiumuri fără victorie.${same.ro && ` La egalitate: ${same.ro}.`}`),
    };
  },

  'driver.patience'({ H, all, own }) {
    if (!own.wins.length || own.before < 5) return null;
    return {
      p: share(all.winners, (d) => d.before >= own.before), link: link({ d: own.id }),
      text: say(`${H.driver(own.id)} needed ${PODIUMS(own.before).en} before the first win: ${H.label(own.wins[0])}.`, `${H.driver(own.id)} a avut nevoie de ${PODIUMS(own.before).ro} până la prima victorie: ${H.label(own.wins[0])}.`),
      detail: counted(own.podiums[0]),
    };
  },

  'driver.span'({ H, all, own }) {
    if (own.wins.length < 2) return null;
    const years = (d) => (d.wins.length ? yearsBetween(d.wins[0].d, d.wins.at(-1).d) : 0);
    const n = years(own);
    if (n < 6) return null;
    return {
      p: share(all.winners, (d) => years(d) >= n), link: link({ d: own.id }),
      text: say(`Between the first and the latest win of ${H.driver(own.id)} lie ${YEARS(n).en}: ${H.label(own.wins[0])} and ${H.label(own.wins.at(-1))}.`, `${H.driver(own.id)}: între prima și cea mai recentă victorie sunt ${YEARS(n).ro}, ${H.label(own.wins[0])} și ${H.label(own.wins.at(-1))}.`),
      detail: counted(own.wins[0]),
      draw: { type: 'years', from: own.wins[0].d, to: own.wins.at(-1).d, marks: own.wins.map((r) => r.d) },
    };
  },

  'driver.wait'({ H, all, own }) {
    if (!own.wait || own.wait.n < 20) return null;
    const { from, to, n } = own.wait;
    return {
      p: share(all.winners, (d) => (d.wait?.n ?? 0) >= n), link: link({ d: own.id }),
      text: say(`${capital(GPS(n).en)} between two wins: ${H.driver(own.id)}, ${H.label(from)} and ${H.label(to)}.`, `${capital(GPS(n).ro)} între două victorii: ${H.driver(own.id)}, ${H.label(from)} și ${H.label(to)}.`),
      draw: span(from, to),
    };
  },

  'driver.home'({ H, all, own }) {
    const top = firsts(own.homes);
    if (!top.length || top[0].n < 3 || top.length > 3) return null;
    return {
      p: share(all.winners, (d) => d.homes[0].n >= top[0].n), link: link({ c: top[0].id }),
      text: say(`${H.driver(own.id)} won most often at ${names(top.map((x) => H.place(x.id))).en}: ${TIMES(top[0].n).en}${top.length > 1 ? ' each' : ''}.`, `${H.driver(own.id)} a câștigat cel mai des la ${names(top.map((x) => H.place(x.id))).ro}: ${TIMES(top[0].n).ro}${top.length > 1 ? ' la fiecare' : ''}.`),
      detail: say(`${WINS(own.wins.length).en} in all${since(own.wins[0]).en}, on ${TRACKS(own.homes.length).en}.`, `În total ${WINS(own.wins.length).ro}${since(own.wins[0]).ro}, pe ${TRACKS(own.homes.length).ro}.`),
      draw: { type: 'bars', rows: own.homes.slice(0, 5).map((x) => ({ label: H.place(x.id), value: x.n, strong: x.n === top[0].n })), note: say('wins', 'victorii') },
    };
  },

  'driver.deep'({ H, all, own }) {
    const [race] = own.deep;
    if (!race || race.grid < 7 || own.deep.length > 3) return null;
    const where = names(own.deep.map(H.label));
    return {
      p: share(all.winners, (d) => (d.deep[0]?.grid ?? 0) >= race.grid), link: link({ c: race.c }),
      text: own.deep.length === 1
        ? say(`The longest way to a win for ${H.driver(own.id)}: ${where.en}, from ${nth(race.grid)} on the grid.`, `Cel mai lung drum spre victorie pentru ${H.driver(own.id)}: ${where.ro}, de pe locul ${race.grid} al grilei.`)
        : say(`The longest way to a win for ${H.driver(own.id)} was from ${nth(race.grid)} on the grid: ${where.en}.`, `Cel mai lung drum spre victorie pentru ${H.driver(own.id)} a fost de pe locul ${race.grid} al grilei: ${where.ro}.`),
      detail: counted(own.wins[0]),
      draw: { type: 'places', n: Math.max(20, race.grid), from: race.grid, to: 1 },
    };
  },

  'driver.poles'({ H, all, own }) {
    const more = own.poles.length - own.wins.length;
    if (more < 5) return null;
    return {
      p: share([...all.drivers.values()].filter((d) => d.poles.length > 4), (d) => d.poles.length - d.wins.length >= more), link: link({ d: own.id }),
      text: say(`${H.driver(own.id)}: ${POLES(own.poles.length).en}, ${own.wins.length ? WINS(own.wins.length).en : 'no wins'}${since(own.poles[0]).en}.`, `${H.driver(own.id)}: ${POLES(own.poles.length).ro}, ${own.wins.length ? WINS(own.wins.length).ro : 'nicio victorie'}${since(own.poles[0]).ro}.`),
      detail: say(`Saturday was kinder than Sunday. From pole to the win: ${TIMES(own.fromPole).en}.`, `Sâmbăta a fost mai darnică decât duminica. Din pole la victorie: ${own.fromPole ? TIMES(own.fromPole).ro : 'niciodată'}.`),
    };
  },

  'driver.company'({ H, all, own }) {
    const top = firsts(own.mates);
    if (own.podiums.length < 15 || top.length !== 1) return null;
    const list_ = [...all.drivers.values()].filter((d) => d.podiums.length >= 15);
    return {
      p: share(list_, (d) => d.mates[0].n / d.podiums.length >= top[0].n / own.podiums.length), link: link({ d: own.id }),
      text: say(`${H.driver(own.id)} shared the podium with ${H.driver(top[0].id)} ${TIMES(top[0].n).en}, in ${PODIUMS(own.podiums.length).en}${since(own.podiums[0]).en}.`, `${H.driver(own.id)}: ${PODIUMS(own.podiums.length).ro}${since(own.podiums[0]).ro}, dintre care ${top[0].n} alături de ${H.driver(top[0].id)}.`),
    };
  },

  'driver.teams'({ H, all, own }) {
    if (own.teams.length < 3) return null;
    return {
      p: share(all.winners, (d) => d.teams.length >= own.teams.length), link: link({ d: own.id }),
      text: say(`${H.driver(own.id)} won in the cars of ${own.teams.length} different makers: ${names(own.teams.map((x) => `${H.team(x.id)} (${x.n})`)).en}.`, `${H.driver(own.id)} a câștigat cu mașini de ${own.teams.length} mărci diferite: ${names(own.teams.map((x) => `${H.team(x.id)} (${x.n})`)).ro}.`),
      detail: counted(own.wins[0]),
    };
  },

  'driver.streak'({ H, all, own }) {
    const n = own.streaks[0]?.length ?? 0;
    if (n < 3) return null;
    return {
      p: share(all.winners, (d) => d.streaks[0].length >= n), link: link({ d: own.id }),
      text: inARow(H, H.driver(own.id), own.streaks), detail: countedRuns(H, own.wins, own.streaks),
    };
  },

  'driver.big-year'({ H, all, own }) {
    const [top, next] = own.years;
    if (!top || next?.n === top.n || own.wins.length < 6 || top.n < own.wins.length * 0.4) return null;
    return {
      p: share(all.winners.filter((d) => d.wins.length >= 6), (d) => d.years[0].n / d.wins.length >= top.n / own.wins.length), link: { id: 'season', params: { y: top.id } },
      text: say(`${top.n === own.wins.length ? 'All' : `${top.n} of the`} ${WINS(own.wins.length).en} of ${H.driver(own.id)} came in a single year, ${top.id}.`, `${H.driver(own.id)}: ${top.n === own.wins.length ? 'toate' : `${top.n} din`} cele ${WINS(own.wins.length).ro} au venit într-un singur an, ${top.id}.`),
      detail: counted(own.wins[0]),
    };
  },

  'driver.never'({ H, all, own }) {
    const top = firsts(own.never);
    if (!own.wins.length || !top.length || top[0].n < 4 || top.length > 2) return null;
    return {
      p: share(all.winners, (d) => (d.never[0]?.n ?? 0) >= top[0].n), link: link({ c: top[0].id }),
      text: say(`${H.driver(own.id)} won ${TIMES(own.wins.length).en}${since(own.podiums[0]).en}, but never at ${names(top.map((x) => H.place(x.id))).en}: ${PODIUMS(top[0].n).en} there${top.length > 1 ? ' each' : ''}, no win.`, `${H.driver(own.id)} a câștigat ${TIMES(own.wins.length).ro}${since(own.podiums[0]).ro}, dar niciodată la ${names(top.map((x) => H.place(x.id))).ro}: acolo, ${PODIUMS(top[0].n).ro}${top.length > 1 ? ' la fiecare' : ''} și atât.`),
    };
  },

  'driver.once'({ H, all, own }) {
    if (own.wins.length !== 1 || own.wins[0].y > H.last - 3) return null;
    const [race] = own.wins;
    return {
      p: share(all.winners, (d) => d.wins.length === 1), link: link({ c: race.c }),
      text: say(`Exactly one win${since(own.podiums[0]).en}: ${H.driver(own.id)}, ${H.label(race)}, from ${race.grid === 1 ? 'pole' : `${nth(race.grid)} on the grid`}.`, `Exact o victorie${since(own.podiums[0]).ro}: ${H.driver(own.id)}, ${H.label(race)}, ${race.grid === 1 ? 'din pole' : `de pe locul ${race.grid} al grilei`}.`),
      detail: own.podiums.length > 1 ? say(`Podiums: ${own.podiums.length}.`, `Podiumuri: ${own.podiums.length}.`) : say('The only podium, too.', 'Și singurul podium.'),
    };
  },

  'driver.titles'({ H, all, own }) {
    const n = own.titles.length;
    if (n < 2) return null;
    const champions = [...all.drivers.values()].filter((d) => d.titles.length);
    return {
      p: share(champions, (d) => d.titles.length >= n), link: link({ d: own.id }),
      text: say(`${H.driver(own.id)}: ${n} titles, in ${names(own.titles).en}.`, `${H.driver(own.id)}: ${n} titluri, în ${names(own.titles).ro}.`),
      detail: say(`Only ${champions.filter((d) => d.titles.length >= n).length} of ${champions.length} champions have at least as many.`, `Cel puțin atâtea au doar ${champions.filter((d) => d.titles.length >= n).length} din cei ${champions.length} de campioni.`),
    };
  },

  'driver.no-title'({ H, all, own }) {
    if (own.titles.length || own.wins.length < 6) return null;
    const others = all.winners.filter((d) => !d.titles.length);
    const champions = all.winners.filter((d) => d.titles.length && d.wins.length < own.wins.length).length;
    return {
      p: share(others, (d) => d.wins.length >= own.wins.length), link: link({ d: own.id }),
      text: say(`${H.driver(own.id)} has ${WINS(own.wins.length).en} and no title.`, `${H.driver(own.id)}: ${WINS(own.wins.length).ro} și niciun titlu.`),
      detail: champions ? say(`Champions with fewer wins: ${champions}.`, `Campioni cu mai puține victorii: ${champions}.`) : null,
    };
  },
};

export const TEAM = {
  'team.rank'({ H, all, own }) {
    const n = own.races.length;
    if (n < 5) return null;
    const rank = [...all.teams.values()].filter((t) => t.races.length > n).length + 1;
    const same = few([...all.teams.values()].filter((t) => t !== own && t.races.length === n).map((t) => H.team(t.id)), TEAMS);
    return {
      p: rank / all.teams.size, link: link({ t: own.id }),
      text: rank === 1
        ? say(`Nobody has won more than ${H.team(own.id)}: ${n} of ${GPS(H.races.length).en} since 1950, ${PERCENT(n / H.races.length)}.`, `Nimeni n-a câștigat mai mult decât ${H.team(own.id)}: ${n} din ${GPS(H.races.length).ro} din 1950 încoace, ${PERCENT(n / H.races.length)}.`)
        : say(`${H.team(own.id)}: ${WINS(n).en} since 1950, ${nth(rank)} on the list of teams.`, `${H.team(own.id)}: ${WINS(n).ro} din 1950 încoace, locul ${rank} pe lista echipelor.`),
      detail: say(`${same.en && `Level with ${same.en}. `}The latest: ${H.label(own.races.at(-1))}, ${H.driver(own.races.at(-1).win)}.`, `${same.ro && `La egalitate cu ${same.ro}. `}Cea mai recentă: ${H.label(own.races.at(-1))}, ${H.driver(own.races.at(-1).win)}.`),
    };
  },

  'team.wait'({ H, all, own }) {
    if (!own.wait || own.wait.n < 30) return null;
    const { from, to, n } = own.wait;
    const years = yearsBetween(from.d, to.d);
    const wait = years < 3 ? GPS(n) : YEARS(years);
    return {
      p: share([...all.teams.values()], (t) => (t.wait?.n ?? 0) >= n), link: link({ t: own.id }),
      text: say(`${H.team(own.id)} waited ${wait.en} for the next win: from ${H.label(from)} to ${H.label(to)}.`, `${H.team(own.id)} a așteptat ${wait.ro} până la următoarea victorie: de la ${H.label(from)} la ${H.label(to)}.`),
      detail: say(`${capital(GPS(n).en)} in between. ${H.driver(from.win)} won before, ${H.driver(to.win)} after.`, `Între ele, ${GPS(n).ro}. Înainte a câștigat ${H.driver(from.win)}, după, ${H.driver(to.win)}.`),
      draw: span(from, to),
    };
  },

  'team.drivers'({ H, all, own }) {
    if (own.drivers.length < 5) return null;
    const top = firsts(own.drivers);
    const who = few(top.map((x) => H.driver(x.id)));
    return {
      p: share([...all.teams.values()], (t) => t.drivers.length >= own.drivers.length), link: link({ t: own.id }),
      text: say(`${DRIVERS(own.drivers.length).en} have won for ${H.team(own.id)} since 1950. Most often: ${who.en}, ${TIMES(top[0].n).en}${top.length > 1 ? ' each' : ''}.`, `${DRIVERS(own.drivers.length).ro} au câștigat pentru ${H.team(own.id)} din 1950 încoace. Cel mai des: ${who.ro}, ${TIMES(top[0].n).ro}${top.length > 1 ? ' fiecare' : ''}.`),
      draw: { type: 'bars', rows: own.drivers.slice(0, 5).map((x) => ({ label: H.driver(x.id), value: x.n, strong: x.n === top[0].n })), note: say('wins', 'victorii') },
    };
  },

  'team.one-man'({ H, all, own }) {
    const [top, next] = own.drivers;
    const n = own.races.length;
    // A win in a shared car carries two names: "all" is only true when nobody else is on the list.
    if (n < 5 || top.n < n * 0.5 || next?.n === top.n || (top.n === n && next)) return null;
    const from = since(own.races[0]);
    return {
      p: share([...all.teams.values()].filter((t) => t.races.length >= 5), (t) => t.drivers[0].n / t.races.length >= top.n / n), link: link({ d: top.id }),
      text: say(`${next ? `${top.n} of the` : 'All'} ${WINS(n).en} of ${H.team(own.id)}${from.en} were driven by one person: ${H.driver(top.id)}.`, `${H.team(own.id)}: ${next ? `${top.n} din` : 'toate'} cele ${WINS(n).ro}${from.ro} poartă același nume, ${H.driver(top.id)}.`),
    };
  },

  'team.streak'({ H, all, own }) {
    const n = own.streaks[0].length;
    if (n < 4) return null;
    return {
      p: share([...all.teams.values()], (t) => t.streaks[0].length >= n), link: link({ t: own.id }),
      text: inARow(H, H.team(own.id), own.streaks), detail: countedRuns(H, own.races, own.streaks),
    };
  },

  'team.once'({ H, all, own }) {
    if (own.races.length !== 1) return null;
    const [race] = own.races;
    return {
      p: share([...all.teams.values()], (t) => t.races.length === 1), link: link({ c: race.c }),
      text: say(`${H.team(own.id)} has exactly one win since 1950: ${H.driver(race.win)}, ${H.label(race)}.`, `${H.team(own.id)} are exact o victorie din 1950 încoace: ${H.driver(race.win)}, ${H.label(race)}.`),
      detail: say(`From ${race.grid === 1 ? 'pole' : `${nth(race.grid)} on the grid`}, ${day(race.d).en}.`, `${race.grid === 1 ? 'Din pole' : `De pe locul ${race.grid} al grilei`}, ${day(race.d).ro}.`),
    };
  },

  'team.big-year'({ H, all, own }) {
    const [top, next] = own.years;
    if (own.races.length < 6 || top.n < own.races.length * 0.4 || next?.n === top.n) return null;
    const from = since(own.races[0]);
    return {
      p: share([...all.teams.values()].filter((t) => t.races.length >= 6), (t) => t.years[0].n / t.races.length >= top.n / own.races.length), link: { id: 'season', params: { y: top.id } },
      text: say(`${H.team(own.id)} took ${top.n === own.races.length ? 'all' : `${top.n} of`} its ${WINS(own.races.length).en}${from.en} in one year, ${top.id}.`, `${H.team(own.id)}: ${top.n === own.races.length ? 'toate' : `${top.n} din`} cele ${WINS(own.races.length).ro}${from.ro} au venit într-un singur an, ${top.id}.`),
      detail: own.years.length > 1 ? say(`Years with a win: ${own.years.length}.`, `Ani cu cel puțin o victorie: ${own.years.length}.`) : null,
    };
  },
};

/** What the makers get for one track, driver or team; null when the history does not know it. */
export function readTopic(history, { circuit, driver: man, team: crew } = {}) {
  const H = readHistory(history);
  if (!H) return null;
  const all = figures(H);
  const own = circuit !== undefined ? all.tracks.get(circuit) : man !== undefined ? all.drivers.get(man) : all.teams.get(crew);
  return own ? { H, all, own } : null;
}

/** Everything there is to choose, the most often first: [{ id, name, n }]. */
export function topics(history) {
  const H = readHistory(history);
  if (!H) return { circuits: [], drivers: [], teams: [] };
  const all = figures(H);
  const byCount = (p, q) => q.n - p.n || p.name.localeCompare(q.name);
  return {
    circuits: [...all.tracks.values()].map((t) => ({ id: t.id, name: H.place(t.id), n: t.races.length })).sort(byCount),
    drivers: [...all.drivers.values()].filter((d) => d.wins.length || d.podiums.length > 2).map((d) => ({ id: d.id, name: H.driver(d.id), n: d.wins.length })).sort(byCount),
    teams: [...all.teams.values()].map((t) => ({ id: t.id, name: H.team(t.id), n: t.races.length })).sort(byCount),
  };
}
