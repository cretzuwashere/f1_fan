// Facts about a season. Since 1950 there are winners, poles, podiums and champions (history.json);
// the years with timing files also have points, places, passes, stops and tyres (data/seasons).
import { rarity } from './engine.js';
import { counted, placeOf, readHistory, share } from './past.js';
import { best, chains, known, middle, range, sum, tops } from './read.js';
import { trackId } from '../jolpica.js';
import { USUAL } from './usual.js';
import {
  DRIVERS, GPS, LAPS, PASSES, PERCENT, PLACES, POINTS, RACES, SECONDS, TEAMS, TIMES, TRACKS, WINS, YEARS, capital, few, names, nth, say,
} from './words.js';

/** How far a value lies from the rest: the chance of so much on a normal curve with their middle and spread. */
export function outlier(value, all) {
  const mid = middle(all);
  const spread = 1.4826 * middle(all.map((v) => Math.abs(v - mid))) || Math.sqrt(sum(all.map((v) => (v - mid) ** 2)) / all.length) || 1;
  const z = Math.max(0, (value - mid) / spread);
  return Math.min(1, Math.exp(-0.717 * z - 0.416 * z * z));
}

/** The chance of at most `k` hits in `n` tries. */
export function atMost(k, n, q) {
  let term = (1 - q) ** n;
  let total = term;
  for (let i = 1; i <= k; i += 1) { term *= ((n - i + 1) / i) * (q / (1 - q)); total += term; }
  return Math.min(1, total);
}

const seasonsOf = new WeakMap();
/** Every season since 1950 with the figures that can be compared, made once. */
function allSeasons(H) {
  if (!seasonsOf.has(H)) seasonsOf.set(H, new Map([...H.years].map(([y, list]) => [y, figures(H, y, list.map((i) => H.races[i]))])));
  return seasonsOf.get(H);
}

function figures(H, y, races) {
  const wins = new Map();
  const teams = new Map();
  for (const race of races) {
    for (const id of H.winnersOf(race)) wins.set(id, [...(wins.get(id) ?? []), race]);
    teams.set(race.team, (teams.get(race.team) ?? 0) + 1);
  }
  // The longest rows of wins of one driver, all that are equally long: [{ id, races }].
  const runs = tops([...wins].flatMap(([id, list]) => chains(list, (a, b) => b.i === a.i + 1).map((row) => ({ id, races: row }))), (run) => run.races.length)
    .sort((a, b) => a.races[0].i - b.races[0].i);
  let carousel = [];
  races.forEach((_, i) => { const seen = new Map(); for (let k = i; k < races.length && !seen.has(races[k].win); k += 1) seen.set(races[k].win, races[k]); if (seen.size > carousel.length) carousel = [...seen.values()]; });
  const table = [...wins].map(([id, list]) => ({ id, n: list.length, races: list })).sort((p, q) => q.n - p.n);
  const champion = H.history.champions?.[y]?.driver ?? null;
  return {
    y, races, table, teams: [...teams].map(([id, n]) => ({ id, n })).sort((p, q) => q.n - p.n), runs, carousel,
    fresh: table.filter(({ id }) => H.races[H.wins.get(id)[0]].y === y), pole: races.filter((r) => r.grid === 1).length,
    deep: tops(races, (r) => r.grid ?? 0), champion, title: H.history.champions?.[y]?.team ?? null,
    champWins: champion ? wins.get(champion)?.length ?? 0 : null,
  };
}

/** Everything the makers ask for; null when there is neither a season file nor a history for the year. */
export function readSeason(season, { history = null, previous = null, year = season?.year } = {}) {
  const H = readHistory(history);
  const Y = H ? allSeasons(H).get(year) ?? null : null;
  const inOrder = season ? season.rounds : [];
  const gps = inOrder.map((r, at) => ({ ...r, at })).filter((r) => r.type === 'R');
  // Without every race of the year "the most" and "the only one" would be guesses.
  const whole = gps.length > 0 && Y !== null && gps.length === Y.races.length;
  const older = previous && H && previous.rounds.filter((r) => r.type === 'R').length === H.years.get(previous.year)?.length ? previous : null;
  if (!whole && !Y) return null;
  return {
    y: year, H, Y, all: H ? [...allSeasons(H).values()] : [], season: whole ? season : null, gps: whole ? gps : [], previous: whole ? older : null,
    sprints: whole ? inOrder.map((r, at) => ({ ...r, at })).filter((r) => r.type === 'S') : [],
    place: (round) => placeOf({ circuit: round.circuit, place: round.name }, H, trackId),
    name: (code) => season?.drivers.find((d) => d.code === code)?.name ?? code,
    of: (id) => season?.drivers.find((d) => H?.find(d.name) === id)?.name ?? H.driver(id),
    link: { id: 'season', params: { y: year } },
  };
}

const race = (round) => ({ id: 'race', params: { s: round.key } });
const numbers = (list) => list.filter(known);

export const SEASON = {
  // ---- Any year since 1950 ----------------------------------------------------------------

  'year.winners'({ Y, all, of, link }) {
    if (!Y || Y.races.length < 6) return null;
    const part = (s) => s.table.length / s.races.length;
    if (part(Y) < 0.4) return null;
    return {
      p: share(all, (s) => part(s) >= part(Y)), link, about: [],
      text: say(`${capital(GPS(Y.races.length).en)}, ${DRIVERS(Y.table.length).en} who won at least one.`, `${capital(GPS(Y.races.length).ro)}, ${DRIVERS(Y.table.length).ro} cu cel puțin o victorie.`),
      detail: say(`${names(Y.table.map((w) => `${of(w.id)} (${w.n})`)).en}.`, `${names(Y.table.map((w) => `${of(w.id)} (${w.n})`)).ro}.`),
      draw: winners(Y, of),
    };
  },

  'year.one-man'({ Y, all, of, link }) {
    if (!Y) return null;
    const [top, ...rest] = Y.table;
    const part = (s) => s.table[0].n / s.races.length;
    const next = rest.filter((w) => w.n === rest[0].n);
    if (part(Y) < 0.4 || next[0]?.n === top.n) return null;
    const second = few(next.map((w) => of(w.id)));
    return {
      p: share(all, (s) => part(s) >= part(Y)), link,
      text: say(`${of(top.id)} won ${top.n} of the ${GPS(Y.races.length).en}: ${PERCENT(part(Y))}.`, `${of(top.id)} a câștigat ${top.n} din cele ${GPS(Y.races.length).ro}: ${PERCENT(part(Y))}.`),
      detail: next.length ? say(`Next: ${second.en}, ${next[0].n}${next.length > 1 ? ' each' : ''}.`, `Pe locul 2: ${second.ro}, ${next.length > 1 ? 'câte ' : ''}${next[0].n}.`) : null,
      draw: winners(Y, of),
    };
  },

  'year.streak'({ H, Y, all, of, link }) {
    const n = Y?.runs[0].races.length ?? 0;
    if (n < 3) return null;
    const who = [...new Set(Y.runs.map((run) => run.id))];
    const people = names(who.map(of));
    const from = ({ races }) => say(`from ${H.place(races[0].c)} to ${H.place(races.at(-1).c)}`, `de la ${H.place(races[0].c)} până la ${H.place(races.at(-1).c)}`);
    const parts = who.map((id) => { const all_ = Y.runs.filter((run) => run.id === id).map(from); return { id, from: say(names(all_.map((f) => f.en)).en, names(all_.map((f) => f.ro)).ro) }; });
    const alone = who.length === 1;
    const often = alone && Y.runs.length > 1 ? TIMES(Y.runs.length) : null;
    return {
      p: share(all, (s) => s.runs[0].races.length >= n), link,
      text: alone
        ? say(`${people.en} won ${n} Grands Prix in a row${often ? `, ${often.en}` : ''}.`, `${people.ro} a câștigat ${often ? `${often.ro} câte ` : ''}${GPS(n).ro} la rând.`)
        : say(`${people.en} each won ${n} Grands Prix in a row.`, `${people.ro} au câștigat fiecare câte ${GPS(n).ro} la rând.`),
      detail: alone ? say(`${capital(parts[0].from.en)}.`, `${capital(parts[0].from.ro)}.`)
        : say(`${parts.map((p) => `${of(p.id)}: ${p.from.en}`).join('. ')}.`, `${parts.map((p) => `${of(p.id)}: ${p.from.ro}`).join('. ')}.`),
      draw: {
        type: 'dots', dots: Y.races.map((r) => ({ on: alone ? H.winnersOf(r).includes(who[0]) : Y.runs.some((run) => run.races.includes(r)), label: H.place(r.c) })),
        note: alone ? say(`filled: won by ${people.en}`, `plin: victorie ${people.ro}`) : say('filled: these wins in a row', 'plin: aceste victorii la rând'),
      },
    };
  },

  'year.carousel'({ Y, all, of, link }) {
    if (!Y || Y.carousel.length < 5) return null;
    return {
      p: share(all, (s) => s.carousel.length >= Y.carousel.length), link,
      text: say(`${Y.carousel.length} races in a row with ${Y.carousel.length} different winners.`, `${Y.carousel.length} curse la rând cu ${Y.carousel.length} câștigători diferiți.`),
      detail: say(`${names(Y.carousel.map((r) => of(r.win))).en}.`, `${names(Y.carousel.map((r) => of(r.win))).ro}.`),
    };
  },

  'year.first-wins'({ H, Y, all, of, link }) {
    if (!Y || !Y.fresh.length || Y.y < 1952) return null;
    const list = Y.fresh.map(({ id }) => ({ id, where: H.place(H.races[H.wins.get(id)[0]].c) }));
    return {
      p: share(all.filter((s) => s.y > 1951), (s) => s.fresh.length >= Y.fresh.length), link,
      text: list.length === 1
        ? say(`One new name on the list of winners: ${of(list[0].id)}, at ${list[0].where}.`, `Un singur nume nou pe lista câștigătorilor: ${of(list[0].id)}, la ${list[0].where}.`)
        : say(`${list.length} drivers won a Grand Prix for the first time: ${names(list.map((x) => `${of(x.id)} (${x.where})`)).en}.`, `${list.length} piloți au câștigat pentru prima dată un Mare Premiu: ${names(list.map((x) => `${of(x.id)} (${x.where})`)).ro}.`),
      detail: counted(Y.races[0]),
    };
  },

  'year.not-the-most'({ Y, all, of, link }) {
    if (!Y?.champion || !Y.table[0] || Y.champWins >= Y.table[0].n) return null;
    const top = Y.table.filter((w) => w.n === Y.table[0].n);
    const own = Y.champWins;
    return {
      p: share(all.filter((s) => s.champion), (s) => s.table[0].n - s.champWins >= Y.table[0].n - own), link,
      text: say(`${of(Y.champion)} was champion with ${own ? WINS(own).en : 'no win at all'}. ${names(top.map((w) => of(w.id))).en} had ${top[0].n}.`, `${of(Y.champion)} a luat titlul cu ${own ? WINS(own).ro : 'nicio victorie'}. ${names(top.map((w) => of(w.id))).ro}: ${top[0].n}.`),
      draw: winners(Y, of),
    };
  },

  'year.title-number'({ H, Y, all, of, link }) {
    if (!Y?.champion) return null;
    const list = all.filter((s) => s.champion && s.y <= Y.y);
    const own = list.filter((s) => s.champion === Y.champion);
    const count = new Set(list.map((s) => s.champion)).size;
    const reach = (s) => list.filter((o) => o.champion === s.champion && o.y <= s.y).length;
    return own.length === 1
      ? {
        p: share(list, (s) => reach(s) === 1), link: { id: 'facts', params: { d: Y.champion } },
        text: say(`${of(Y.champion)} was champion number ${count} since 1950.`, `${of(Y.champion)} e campionul cu numărul ${count} din 1950 încoace.`),
        detail: say(`Wins that year: ${Y.champWins} of ${Y.races.length}.`, `Victorii în acel an: ${Y.champWins} din ${Y.races.length}.`),
      }
      : {
        p: share(list, (s) => reach(s) >= own.length), link: { id: 'facts', params: { d: Y.champion } },
        text: say(`Title number ${own.length} for ${of(Y.champion)}: ${names(own.map((s) => s.y)).en}.`, `Titlul cu numărul ${own.length} pentru ${of(Y.champion)}: ${names(own.map((s) => s.y)).ro}.`),
        detail: null,
      };
  },

  'year.team-title-wait'({ H, Y, all, link }) {
    if (!Y?.title) return null;
    const list = all.filter((s) => s.title && s.y <= Y.y);
    const wait = (s) => { const last = list.filter((o) => o.title === s.title && o.y < s.y).at(-1); return last ? s.y - last.y : 0; };
    const n = wait(Y);
    if (n < 5) return null;
    return {
      p: share(list, (s) => wait(s) >= n), link,
      text: say(`${H.team(Y.title)} won the teams' championship for the first time in ${YEARS(n).en}.`, `${H.team(Y.title)} a câștigat titlul pe echipe pentru prima dată după ${YEARS(n).ro}.`),
      detail: say(`The one before: ${Y.y - n}.`, `Titlul anterior: ${Y.y - n}.`),
      draw: { type: 'years', from: `${Y.y - n}-12-31`, to: `${Y.y}-12-31`, marks: [`${Y.y - n}-12-31`, `${Y.y}-12-31`] },
    };
  },

  'year.split-titles'({ H, Y, all, of, link }) {
    if (!Y?.title || !Y.champion || !Y.table.some((w) => w.id === Y.champion)) return null;
    // The team of the champion is the one he won for; with wins for two teams nothing is said.
    const split = (s) => { const own = new Set(s.races.filter((r) => H.winnersOf(r).includes(s.champion)).map((r) => r.team)); return own.size === 1 && s.title !== null && !own.has(baseOf(s.title)); };
    if (!split(Y)) return null;
    const team = Y.races.find((r) => H.winnersOf(r).includes(Y.champion)).team;
    return {
      p: share(all.filter((s) => s.title), split), link,
      text: say(`Two titles, two garages: ${of(Y.champion)} won for ${H.team(team)}, the teams' title went to ${H.team(Y.title)}.`, `Două titluri, două garaje: ${of(Y.champion)} a câștigat cu ${H.team(team)}, iar titlul pe echipe a mers la ${H.team(Y.title)}.`),
    };
  },

  'year.pole-wins'({ H, Y, all, link }) {
    if (!Y || Y.races.length < 8) return null;
    const part = (s) => s.pole / s.races.length;
    const usual = share(H.races, (r) => r.grid === 1);
    const high = part(Y) >= usual;
    if (Math.abs(part(Y) - usual) < 0.1) return null;
    return {
      p: share(all, (s) => (high ? part(s) >= part(Y) : part(s) <= part(Y))), link,
      text: high
        ? say(`${Y.pole} of ${GPS(Y.races.length).en} were won from pole.`, `${Y.pole} din ${GPS(Y.races.length).ro} s-au câștigat din pole.`)
        : say(`Only ${Y.pole} of ${GPS(Y.races.length).en} were won from pole.`, `Doar ${Y.pole} din ${GPS(Y.races.length).ro} s-au câștigat din pole.`),
      detail: say(`Since 1950: ${PERCENT(share(H.races, (r) => r.grid === 1))}. That year: ${PERCENT(part(Y))}.`, `Din 1950 încoace: ${PERCENT(share(H.races, (r) => r.grid === 1))}. În acel an: ${PERCENT(part(Y))}.`),
      draw: { type: 'dots', dots: Y.races.map((r) => ({ on: r.grid === 1, label: H.place(r.c) })), note: say('filled: won from pole', 'plin: victorie din pole') },
    };
  },

  'year.from-the-back'({ H, Y, all, of, link }) {
    // In a shared car (Reims 1951) the grid place is that of the car, not of both drivers.
    if (!Y || !(Y.deep[0].grid >= 6) || Y.deep.length > 3 || Y.deep.some((r) => r.shared)) return null;
    const [r] = Y.deep;
    const all_ = names(Y.deep.map((o) => `${of(o.win)} (${H.place(o.c)})`));
    return {
      p: share(all, (s) => (s.deep[0].grid ?? 0) >= r.grid), link,
      text: Y.deep.length === 1
        ? say(`The win from furthest back that year: ${of(r.win)} at ${H.place(r.c)}, from ${nth(r.grid)} on the grid.`, `Victoria venită de cel mai departe în acel an: ${of(r.win)}, la ${H.place(r.c)}, de pe locul ${r.grid}.`)
        : say(`The wins from furthest back that year, all from ${nth(r.grid)} on the grid: ${all_.en}.`, `Victoriile venite de cel mai departe în acel an, toate de pe locul ${r.grid}: ${all_.ro}.`),
      draw: { type: 'places', n: Math.max(20, r.grid), from: r.grid, to: 1 },
    };
  },

  'year.one-team'({ H, Y, all, link }) {
    if (!Y) return null;
    const part = (s) => s.teams[0].n / s.races.length;
    if (part(Y) < 0.5) return null;
    return {
      p: share(all, (s) => part(s) >= part(Y)), link,
      text: say(`${H.team(Y.teams[0].id)} won ${Y.teams[0].n} of ${GPS(Y.races.length).en}. Left for everybody else: ${Y.races.length - Y.teams[0].n || 'none'}.`, `${H.team(Y.teams[0].id)} a câștigat ${Y.teams[0].n} din ${GPS(Y.races.length).ro}. Pentru toți ceilalți: ${Y.races.length - Y.teams[0].n || 'niciunul'}.`),
    };
  },

  'year.many-teams'({ H, Y, all, link }) {
    if (!Y || Y.teams.length < 5) return null;
    return {
      p: share(all, (s) => s.teams.length >= Y.teams.length), link,
      text: say(`${TEAMS(Y.teams.length).en} won races: ${names(Y.teams.map((t) => `${H.team(t.id)} (${t.n})`)).en}.`, `${TEAMS(Y.teams.length).ro} au câștigat curse: ${names(Y.teams.map((t) => `${H.team(t.id)} (${t.n})`)).ro}.`),
    };
  },

  // ---- Years with timing ------------------------------------------------------------------

  'year.closest'({ gps, place, name, y }) {
    const [top, next] = gps.filter((r) => known(r.margin)).sort((a, b) => a.margin - b.margin);
    if (!top || next?.margin === top.margin || gps.some((r) => !known(r.margin))) return null;
    return {
      p: rarity(USUAL.R?.['finish.metres'], top.margin, 'low') ?? 1, about: top.podium.slice(0, 2), link: race(top),
      text: say(`The closest finish of ${y}: ${place(top)}, ${SECONDS(top.margin)} between ${name(top.podium[0])} and ${name(top.podium[1])}.`, `Cea mai strânsă sosire din ${y}: ${place(top)}, ${SECONDS(top.margin)} între ${name(top.podium[0])} și ${name(top.podium[1])}.`),
      draw: { type: 'bars', rows: [...gps].filter((r) => known(r.margin)).sort((a, b) => a.margin - b.margin).slice(0, 5).map((r) => ({ label: place(r), value: r.margin, text: SECONDS(r.margin), strong: r === top })), note: say('the five closest finishes', 'cele mai strânse cinci sosiri') },
    };
  },

  'year.passes'({ gps, place }) {
    const list = gps.filter((r) => known(r.overtakes));
    if (list.length < 10) return null;
    const [high, low] = [tops(list, (r) => r.overtakes), tops(list, (r) => -r.overtakes)];
    const [[most], [least]] = [high, low];
    if (!least.overtakes || most.overtakes < least.overtakes * 3) return null;
    const [where, there] = [high, low].map((rows) => few(rows.map(place), TRACKS));
    const total = sum(list.map((r) => r.overtakes));
    return {
      p: rarity(USUAL.R?.['pass.many'], most.overtakes, 'high') ?? 1, link: race(most),
      text: say(`${capital(PASSES(most.overtakes).en)} on the road at ${where.en}, ${least.overtakes} at ${there.en}.`, `${capital(PASSES(most.overtakes).ro)} pe pistă la ${where.ro}, ${least.overtakes} la ${there.ro}.`),
      detail: list.length === gps.length ? say(`The whole year: ${total}, sprints not counted.`, `În tot anul: ${total}, fără sprinturi.`)
        : say(`In the ${GPS(list.length).en} with a count: ${total}.`, `În cele ${GPS(list.length).ro} numărate: ${total}.`),
      draw: { type: 'laps', values: list.map((r) => r.overtakes), marks: [...high, ...low].map((r) => list.indexOf(r) + 1), note: say('passes on the road, race by race', 'depășiri pe pistă, cursă cu cursă') },
    };
  },

  'year.points-gap'({ season, link }) {
    const [a, b] = season?.drivers ?? [];
    if (!b || !known(a.points) || a.points - b.points >= 25) return null;
    const gap = a.points - b.points;
    return {
      p: Math.max(0.02, gap / 25), about: [a.code, b.code], link,
      text: gap === 0
        ? say(`${a.name} and ${b.name} ended the year with the same number of points: ${a.points}.`, `${a.name} și ${b.name} au încheiat anul cu același număr de puncte: ${a.points}.`)
        : say(`After ${RACES(season.rounds.filter((r) => r.type === 'R').length).en}, the title came down to ${POINTS(gap).en}: ${a.name} ${a.points}, ${b.name} ${b.points}.`, `După ${RACES(season.rounds.filter((r) => r.type === 'R').length).ro}, titlul s-a decis la ${POINTS(gap).ro}: ${a.name} ${a.points}, ${b.name} ${b.points}.`),
      detail: say('A win brings 25.', 'O victorie aduce 25.'),
    };
  },

  'year.enough'({ season, gps, place, link }) {
    const [a, b] = season?.drivers ?? [];
    if (!b || !known(b.points)) return null;
    const at = a.after.findIndex((v) => v !== null && v > b.points);
    if (at < 0) return null;
    const left = gps.filter((r) => r.at > at).length;
    if (left < 2) return null;
    const row = season.rounds[at];
    const where = row.type === 'S' ? say(`the sprint at ${place(row)}`, `sprintul de la ${place(row)}`) : say(place(row), place(row));
    return {
      p: 1 / (1 + left / 2), about: [a.code, b.code], link,
      text: say(`${a.name} already had enough points for the title after ${where.en}. The last ${left} Grands Prix were a bonus.`, `${a.name} avea destule puncte pentru titlu încă de la ${where.ro}. Ultimele ${GPS(left).ro} au fost bonus.`),
      detail: say(`${a.after[at]} points then; ${b.name} ended the year with ${b.points}.`, `Atunci: ${POINTS(a.after[at]).ro}. ${b.name}, la finalul anului: ${b.points}.`),
    };
  },

  'year.chase'({ season, place, link }) {
    const champion = season?.drivers[0];
    if (!champion) return null;
    const all = season.drivers.filter((d) => d !== champion).flatMap((d) => season.rounds.map((round, i) => ({ d, round, i, gap: champion.after[i] - d.after[i] })).filter((x) => d.after[x.i] !== null && champion.after[x.i] !== null));
    // Behind and nearly level again at the end, or ahead and overtaken.
    const back = best(all.map((x) => ({ ...x, end: champion.points - x.d.points })).filter((x) => x.gap - x.end >= 25 && x.end < x.gap / 3), (x) => x.gap - x.end);
    const ahead = best(all.filter((x) => -x.gap >= 25), (x) => -x.gap);
    const top = back && (!ahead || back.gap - back.end > -ahead.gap) ? back : null;
    if (top) {
      return {
        p: 1 / (1 + (top.gap - top.end) / 25), about: [top.d.code, champion.code], link,
        text: say(`After ${place(top.round)}, ${top.d.name} was ${POINTS(top.gap).en} behind ${champion.name}. At the end of the year: ${top.end}.`, `După ${place(top.round)}, ${top.d.name} avea cu ${POINTS(top.gap).ro} mai puțin decât ${champion.name}. La finalul anului: cu ${top.end}.`),
      };
    }
    if (!ahead) return null;
    return {
      p: 1 / (1 - ahead.gap / 25), about: [champion.code, ahead.d.code], link,
      text: say(`${champion.name} won the title after being ${POINTS(-ahead.gap).en} behind ${ahead.d.name} at ${place(ahead.round)}.`, `${champion.name} a luat titlul, deși după ${place(ahead.round)} avea cu ${POINTS(-ahead.gap).ro} mai puțin decât ${ahead.d.name}.`),
    };
  },

  'year.no-win'({ season, link }) {
    const all = season?.drivers.filter((d) => known(d.points)) ?? [];
    const winners_ = all.filter((d) => d.wins > 0);
    const top = best(all.filter((d) => !d.wins), (d) => d.points);
    if (!top || winners_.length < 2 || top.points < 20) return null;
    const behind = winners_.filter((d) => d.points < top.points);
    return {
      p: Math.sqrt(outlier(top.points, all.filter((d) => !d.wins && d.points > 0).map((d) => d.points))), about: [top.code], link,
      text: say(`${top.name} collected ${POINTS(top.points).en} without winning a Grand Prix.`, `${top.name} a strâns ${POINTS(top.points).ro} fără să câștige vreun Mare Premiu.`),
      detail: behind.length ? say(`More than ${names(behind.map((d) => d.name)).en}, who did win.`, `Mai multe decât ${names(behind.map((d) => d.name)).ro}, cu victorii.`) : say(`Podiums: ${top.podiums}.`, `Podiumuri: ${top.podiums}.`),
    };
  },

  'year.no-podium'({ season, link }) {
    const all = season?.drivers.filter((d) => known(d.points)) ?? [];
    const top = best(all.filter((d) => !d.podiums), (d) => d.points);
    const on = all.filter((d) => d.podiums > 0);
    if (!top || !on.length || top.points < 10) return null;
    const behind = on.filter((d) => d.points < top.points);
    return {
      p: Math.sqrt(outlier(top.points, all.filter((d) => !d.podiums && d.points > 0).map((d) => d.points))), about: [top.code], link,
      text: say(`${top.name} scored ${POINTS(top.points).en} without a single podium in a Grand Prix.`, `${top.name} a adunat ${POINTS(top.points).ro} fără niciun podium într-un Mare Premiu.`),
      detail: behind.length ? say(`${names(behind.map((d) => d.name)).en} did stand on one, and had fewer points.`, `Cu podium, dar cu mai puține puncte: ${names(behind.map((d) => d.name)).ro}.`) : null,
    };
  },

  'year.poles-wasted'({ H, season, gps, link }) {
    if (!season) return null;
    const list = season.drivers.filter((d) => d.poles >= 3).map((d) => ({ d, won: gps.filter((r) => r.pole === d.code && r.winner === d.code).length }));
    const q = share(H.races, (r) => r.grid === 1);
    const top = best(list, ({ d, won }) => -atMost(won, d.poles, q));
    if (!top || atMost(top.won, top.d.poles, q) > 0.5) return null;
    const { d, won } = top;
    return {
      p: atMost(won, d.poles, q), about: [d.code], link,
      text: say(`${d.name} started from pole ${TIMES(d.poles).en} and ${won ? `won from there only ${TIMES(won).en}` : 'never won from there'}.`, `${d.name} a pornit din pole ${TIMES(d.poles).ro} și ${won ? `a câștigat de acolo doar ${TIMES(won).ro}` : 'n-a câștigat niciodată de acolo'}.`),
    };
  },

  'year.led'({ season, gps, link }) {
    if (holes(gps).length) return null;
    const all = season?.drivers.filter((d) => d.led > 0) ?? [];
    const total = sum(all.map((d) => d.led));
    const top = best(all, (d) => d.led);
    if (!top || top.led / total < 0.35) return null;
    return {
      p: 1 - top.led / total, about: [top.code], link,
      text: say(`${top.name} led ${LAPS(top.led).en}, ${PERCENT(top.led / total)} of all.`, `${top.name} a condus ${LAPS(top.led).ro}, adică ${PERCENT(top.led / total)} din total.`),
      detail: say('Races and sprints together.', 'Curse și sprinturi la un loc.'),
      draw: { type: 'bars', rows: [...all].sort((a, b) => b.led - a.led).slice(0, 6).map((d) => ({ label: d.code, value: d.led, color: d.color, strong: d === top })), note: say('laps led', 'tururi în frunte') },
    };
  },

  'year.led-no-win'({ season, gps, sprints, link }) {
    if (holes(gps).length) return null;
    const all = season?.drivers ?? [];
    const winners_ = all.filter((d) => d.wins > 0);
    const top = best(all.filter((d) => !d.wins && !sprints.some((r) => r.winner === d.code)), (d) => d.led);
    if (!top || top.led < 10) return null;
    const less = winners_.filter((d) => d.led < top.led);
    return {
      p: Math.sqrt(outlier(top.led, all.filter((d) => !d.wins && d.led > 0).map((d) => d.led))) * (less.length ? 0.5 : 1), about: [top.code], link,
      text: say(`${top.name} led ${LAPS(top.led).en} over the year and won nothing.`, `${top.name} a condus ${LAPS(top.led).ro} de-a lungul anului și n-a câștigat nimic.`),
      detail: less.length ? say(`Fewer laps in the lead, but a win: ${names(less.map((d) => d.name)).en}.`, `Cu mai puține tururi în frunte, dar cu victorie: ${names(less.map((d) => d.name)).ro}.`) : say('Races and sprints together.', 'Curse și sprinturi la un loc.'),
    };
  },

  'year.mates'({ season, gps, link }) {
    const pairs = matesOf(season, gps).map(({ a, b, team, races }) => {
      const both = races.filter((r) => known(a.finishes[r.at]) && known(b.finishes[r.at]));
      const won = both.filter((r) => a.finishes[r.at] < b.finishes[r.at]).length;
      return won * 2 >= both.length ? { a, b, team, won, lost: both.length - won } : { a: b, b: a, team, won: both.length - won, lost: won };
    }).filter((x) => x.won + x.lost >= 10);
    const top = best(pairs, (x) => -atMost(x.lost, x.won + x.lost, 0.5));
    if (!top) return null;
    const { a, b, team, won, lost } = top;
    return {
      p: Math.min(1, 2 * atMost(lost, won + lost, 0.5)), about: [a.code, b.code], link,
      text: say(`Inside ${team}: ${a.name} finished ahead of ${b.name} ${won} to ${lost}.`, `La ${team}, scorul între colegi: ${a.name} ${won}, ${b.name} ${lost}.`),
      detail: say('Counted: Grands Prix in which both had a place at the end.', 'Numărate: Marile Premii în care ambele mașini au un loc în clasament.'),
      draw: { type: 'bars', rows: [{ label: a.code, value: won, color: a.color, strong: true }, { label: b.code, value: lost, color: b.color }], note: say('times ahead', 'de câte ori în față') },
    };
  },

  'year.level-mates'({ season, gps, link }) {
    // Only pairs that shared the garage from the first race to the last.
    const pairs = matesOf(season, gps).filter((x) => gps.length > 9 && x.races.length === gps.length)
      .map(({ a, b }) => (a.points >= b.points ? { a, b } : { a: b, b: a })).map(({ a, b }) => ({ a, b, diff: a.points - b.points })).filter((x) => x.a.points + x.b.points >= 20);
    const top = best(pairs, (x) => -x.diff / (x.a.points + x.b.points));
    if (!top || top.diff > 10) return null;
    const { a, b, diff } = top;
    return {
      p: Math.max(0.02, diff / (a.points + b.points) * 2), about: [a.code, b.code], link,
      text: diff === 0
        ? say(`${a.name} and ${b.name} drove for ${a.team} all year and scored exactly the same: ${a.points}.`, `${a.name} și ${b.name}, un an întreg la ${a.team}, și exact același total: ${POINTS(a.points).ro}.`)
        : say(`After a whole year at ${a.team}, ${POINTS(diff).en} ${diff === 1 ? 'separates' : 'separate'} ${a.name} (${a.points}) and ${b.name} (${b.points}).`, `După un an întreg la ${a.team}, între ${a.name} (${a.points}) și ${b.name} (${b.points}) ${diff === 1 ? 'e' : 'sunt'} ${POINTS(diff).ro}.`),
    };
  },

  'year.sunday'({ season, gps, link }) {
    const list = (season?.drivers ?? []).map((d) => {
      const rows = gps.filter((r) => known(d.finishes[r.at]) && d.grids[r.at] > 0);
      return { d, n: rows.length, gain: sum(rows.map((r) => d.grids[r.at] - d.finishes[r.at])) };
    });
    const [top, next] = tops(list, (x) => x.gain);
    if (!top || next || top.n < 10 || top.gain < 20) return null;
    return {
      p: outlier(top.gain, list.filter((x) => x.n >= 10).map((x) => x.gain)), about: [top.d.code], link,
      text: say(`Between grid and flag ${top.d.name} gained ${PLACES(top.gain).en} over the year, more than anybody.`, `De la grilă la sosire, ${top.d.name} a câștigat ${PLACES(top.gain).ro} într-un an, mai multe decât oricine.`),
      detail: say(`In ${GPS(top.n).en}, starts from the pit lane not counted.`, `În ${GPS(top.n).ro}, fără starturile de la boxe.`),
      draw: { type: 'bars', rows: [...list].sort((a, b) => b.gain - a.gain).slice(0, 5).map((x) => ({ label: x.d.code, value: Math.max(0, x.gain), color: x.d.color, strong: x === top })), note: say('places gained', 'locuri câștigate') },
    };
  },

  'year.passer'({ season, gps, place, link }) {
    const list = (season?.drivers ?? []).filter((d) => known(d.passes));
    const top = best(list, (d) => d.passes);
    if (!top || list.filter((d) => d.passes === top.passes).length > 1) return null;
    const lost = names(holes(gps).map(place));
    return {
      p: outlier(top.passes, list.map((d) => d.passes)), about: [top.code], link,
      text: say(`Nobody passed more often on the road than ${top.name}: ${TIMES(top.passes).en}${lost.en && `, ${lost.en} not counted`}. Place in the championship: ${top.pos}.`, `Cele mai multe depășiri pe pistă din ${lost.ro ? `an, fără ${lost.ro}` : 'tot anul'}: ${top.name}, ${top.passes}. Locul în campionat: ${top.pos}.`),
      detail: say(`Places lost on the road: ${top.lost}. Races and sprints together.`, `Locuri pierdute pe pistă: ${top.lost}. Curse și sprinturi la un loc.`),
      draw: { type: 'bars', rows: [...list].sort((a, b) => b.passes - a.passes).slice(0, 5).map((d) => ({ label: d.code, value: d.passes, color: d.color, strong: d === top })), note: say('passes on the road', 'depășiri pe pistă') },
    };
  },

  'year.retired'({ season, gps, link }) {
    const list = (season?.drivers ?? []).filter((d) => gps.filter((r) => d.grids[r.at] !== null).length >= 10);
    const top = best(list, (d) => d.dnf);
    if (!top || top.dnf < 4 || season.drivers.filter((d) => d.dnf >= top.dnf).length > 1) return null;
    return {
      p: outlier(top.dnf, list.map((d) => d.dnf)), about: [top.code], link,
      text: say(`${top.name} did not reach the finish ${TIMES(top.dnf).en}, more often than anybody else.`, `${top.name} n-a ajuns la sosire ${TIMES(top.dnf).ro}, mai des decât oricine.`),
      detail: say(`Of ${GPS(gps.filter((r) => top.grids[r.at] !== null).length).en}.`, `Din ${GPS(gps.filter((r) => top.grids[r.at] !== null).length).ro}.`),
    };
  },

  'year.always-home'({ season, gps, link }) {
    const full = (season?.drivers ?? []).filter((d) => gps.every((r) => d.grids[r.at] !== null));
    const home = full.filter((d) => gps.every((r) => known(d.finishes[r.at])));
    if (full.length < 8 || !home.length || home.length > 3) return null;
    return {
      p: home.length / full.length, about: home.map((d) => d.code), link,
      text: home.length === 1
        ? say(`${home[0].name} was classified in all ${GPS(gps.length).en}. Nobody else managed that.`, `${home[0].name} apare în clasament la toate cele ${GPS(gps.length).ro}. Nimeni altcineva n-a reușit.`)
        : say(`Only ${names(home.map((d) => d.name)).en} were classified in all ${GPS(gps.length).en}.`, `Doar ${names(home.map((d) => d.name)).ro} apar în clasament la toate cele ${GPS(gps.length).ro}.`),
    };
  },

  'year.same-again'({ season, gps, link }) {
    const list = (season?.drivers ?? []).flatMap((d) => {
      const count = new Map();
      for (const r of gps) if (known(d.finishes[r.at]) && d.finishes[r.at] > 1) count.set(d.finishes[r.at], (count.get(d.finishes[r.at]) ?? 0) + 1);
      return [...count].map(([pos, n]) => ({ d, pos, n }));
    });
    // Told is the place furthest down; the others that came up as often are named.
    const [top, ...same] = tops(list, (x) => x.n).sort((a, b) => b.pos - a.pos);
    if (!top || top.n < 5 || same.length > 3) return null;
    const most = season.drivers.map((d) => Math.max(0, ...list.filter((x) => x.d === d).map((x) => x.n))).filter(Boolean);
    return {
      p: outlier(top.n, most), about: [top.d.code], link,
      text: say(`${top.d.name} finished ${nth(top.pos)} ${TIMES(top.n).en}.`, `${top.d.name} a terminat ${TIMES(top.n).ro} pe locul ${top.pos}.`),
      detail: same.length
        ? say(`As often: ${names(same.map((x) => `${x.d.name} ${nth(x.pos)}`)).en}. No place below the first came up more often for one driver.`, `La fel de des: ${names(same.map((x) => `${x.d.name} pe ${x.pos}`)).ro}. Niciun loc în afară de primul nu s-a repetat mai des la un singur pilot.`)
        : say('No other place below the first came up as often for one driver.', 'Niciun alt loc în afară de primul nu s-a repetat la fel de des la un singur pilot.'),
      draw: { type: 'dots', dots: gps.map((r) => ({ on: top.d.finishes[r.at] === top.pos, label: String(top.d.finishes[r.at] ?? '–') })), note: say(`filled: ${nth(top.pos)}`, `plin: locul ${top.pos}`) },
    };
  },

  'year.sprinter'({ season, sprints, link }) {
    if (!season || sprints.length < 3) return null;
    const count = (d) => sprints.filter((r) => r.winner === d.code).length;
    const winners_ = season.drivers.filter((d) => count(d) > 0);
    const top = best(winners_.filter((d) => d.wins === 0), count);
    if (!top) return null;
    return {
      p: winners_.filter((d) => d.wins === 0).length / (winners_.length + 1), about: [top.code], link,
      text: say(`${top.name} won ${count(top) === 1 ? 'a sprint' : `${count(top)} sprints`} that year, but no Grand Prix.`, `${top.name} a câștigat ${count(top) === 1 ? 'un sprint' : `${count(top)} sprinturi`} în acel an, dar niciun Mare Premiu.`),
    };
  },

  'year.stop-gap'({ season, link }) {
    const list = (season?.teams ?? []).filter((t) => t.stop?.count >= 10);
    const byBest = [...list].sort((a, b) => a.stop.best - b.stop.best);
    const rank = (t) => list.filter((o) => o.stop.median < t.stop.median).length + 1;
    const top = best(byBest.filter((t) => list.filter((o) => o.stop.best < t.stop.best).length < 3), rank);
    // The median has to be far worse than the best one, or there is nothing to tell.
    if (!top || rank(top) < list.length / 2 || rank(top) - byBest.indexOf(top) - 1 < list.length * 0.3) return null;
    return {
      p: (list.length - rank(top) + 1) / list.length, link,
      text: say(`${top.name} can do it in ${SECONDS(top.stop.best, 1)}, one of the best stops of the year. The median: ${SECONDS(top.stop.median, 1)}, ${nth(rank(top))} of ${list.length} teams.`, `${top.name} poate și în ${SECONDS(top.stop.best, 1)}, una dintre cele mai bune opriri ale anului. Mediana: ${SECONDS(top.stop.median, 1)}, locul ${rank(top)} din ${list.length} echipe.`),
      draw: { type: 'bars', rows: [...list].sort((a, b) => a.stop.median - b.stop.median).map((t) => ({ label: t.name, value: t.stop.median, text: SECONDS(t.stop.median, 1), color: t.color, strong: t === top })), note: say('median stop of each team', 'mediana opririlor, pe echipe') },
    };
  },

  'year.jump'({ season, previous, link }) {
    if (!season || !previous) return null;
    const list = season.drivers.map((d) => ({ d, old: previous.drivers.find((o) => o.name === d.name) })).filter((x) => x.old && known(x.old.points) && known(x.d.points))
      .map((x) => ({ ...x, more: x.d.points - x.old.points }));
    if (list.length < 8) return null;
    const top = best(list, (x) => Math.abs(x.more));
    return {
      p: outlier(Math.abs(top.more), list.map((x) => Math.abs(x.more))), about: [top.d.code], link,
      text: say(`${top.d.name} had ${POINTS(top.old.points).en} in ${previous.year} and ${top.d.points} in ${season.year}.`, `${top.d.name}: ${POINTS(top.old.points).ro} în ${previous.year}, ${top.d.points} în ${season.year}.`),
      detail: say(`Championship: ${nth(top.old.pos)}, then ${nth(top.d.pos)}.`, `În campionat: locul ${top.old.pos}, apoi locul ${top.d.pos}.`),
    };
  },

  'year.more-passes'({ season, previous, gps, link }) {
    if (!season || !previous) return null;
    const per = (list) => { const n = numbers(list.map((r) => r.overtakes)); return n.length >= list.length * 0.8 ? sum(n) / n.length : null; };
    const [now, old] = [per(gps), per(previous.rounds.filter((r) => r.type === 'R'))];
    if (!now || !old || Math.max(now, old) / Math.min(now, old) < 1.2) return null;
    return {
      p: (Math.min(now, old) / Math.max(now, old)) ** 3, link,
      text: say(`${now.toFixed(0)} passes on the road per Grand Prix in ${season.year}, ${old.toFixed(0)} in ${previous.year}.`, `${now.toFixed(0)}${Math.round(now) % 100 >= 20 || Math.round(now) % 100 === 0 ? ' de' : ''} depășiri pe pistă la un Mare Premiu în ${season.year}, ${old.toFixed(0)} în ${previous.year}.`),
      detail: say('On average, races with a count only.', 'În medie, doar cursele numărate.'),
      draw: { type: 'bars', rows: [{ label: String(previous.year), value: old, text: old.toFixed(0) }, { label: String(season.year), value: now, text: now.toFixed(0), strong: true }], note: say('passes per Grand Prix', 'depășiri pe Mare Premiu') },
    };
  },

  'year.level'({ season, link }) {
    const list = (season?.drivers ?? []).filter((d) => d.points > 0);
    const i = list.findIndex((d, k) => list[k + 1]?.points === d.points);
    if (i < 1) return null;
    const a = list[i];
    const level = list.filter((d) => d.points === a.points);
    const all = names(level.map((d) => d.name));
    const step = middle(range(0, list.length - 2).map((k) => list[k].points - list[k + 1].points));
    return {
      p: 1 / (1 + step), about: level.map((d) => d.code), link,
      text: say(`${all.en} ended the year level on ${POINTS(a.points).en}. ${capital(nth(a.pos))} went to ${a.name}, on better places.`, `${all.ro} au încheiat anul la egalitate: ${POINTS(a.points).ro}. Locul ${a.pos}: ${a.name}, pentru rezultate mai bune.`),
    };
  },
};

function winners(Y, of) {
  return { type: 'bars', rows: Y.table.slice(0, 6).map((w) => ({ label: of(w.id).split(' ').slice(-1)[0], value: w.n, strong: w.n === Y.table[0].n })), note: say('wins', 'victorii') };
}
/** Grands Prix whose places are lost for a part of the race (Miami 2025): passes and laps led are too few there. */
const holes = (gps) => gps.filter((r) => !known(r.overtakes));

/** Every two drivers who shared a team, with the races in which they did: { a, b, team, races }. */
function matesOf(season, gps) {
  const pairs = new Map();
  for (const r of gps) {
    const teams = new Map();
    for (const d of season.drivers) { const team = d.teams?.[r.at]; if (team) teams.set(team, [...(teams.get(team) ?? []), d]); }
    for (const [team, list] of teams) {
      if (list.length !== 2) continue;
      const key = `${team}/${list[0].code}/${list[1].code}`;
      if (!pairs.has(key)) pairs.set(key, { a: list[0], b: list[1], team, races: [] });
      pairs.get(key).races.push(r);
    }
  }
  return [...pairs.values()];
}

const baseOf = (team) => { const first = String(team).split('-')[0]; return first === 'lotus' ? 'team_lotus' : first; };
