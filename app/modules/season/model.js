// What the page "Season" knows without drawing anything: points left, when a title was decided,
// other points systems, team mates, and the seasons before 2023. Pure, tested with Node.
import { median } from '../../core/format.js';

const TOP_TEN = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const SPRINT = [8, 7, 6, 5, 4, 3, 2, 1];

/** Points as they were given. Until 2024 the fastest lap brought one more to a driver in the top ten. */
export const officialPoints = (year) => ({ race: TOP_TEN, sprint: SPRINT, fastest: year <= 2024 ? 1 : 0 });

/** Systems for "what if". */
export const SYSTEMS = [
  { id: 'now', race: TOP_TEN },
  { id: '2003', race: [10, 8, 6, 5, 4, 3, 2, 1] },
  { id: '1991', race: [10, 6, 4, 3, 2, 1] },
  { id: '1961', race: [9, 6, 4, 3, 2, 1] },
  { id: '1950', race: [8, 6, 4, 3, 2], fastest: 1 },
  { id: 'wins', race: [1] },
  { id: 'all', race: Array.from({ length: 22 }, (_, i) => 22 - i) },
];

export const SPRINTS = { none: [], small: [3, 2, 1], full: SPRINT };

const sum = (list) => list.reduce((a, b) => a + b, 0);
const known = (value) => value !== null && value !== undefined;

// ---- Rounds ----------------------------------------------------------------------------------

/**
 * All races and sprints of the year in order. `at` is the row in the season file, or null when the
 * file does not have it; `held` says that a later one is in the file, so it was run already.
 */
export function scheduleOf(season, meetings) {
  const at = new Map(season.rounds.map((row, i) => [row.key, i]));
  const listed = (meetings || []).filter((m) => known(m.round)).flatMap((m) => m.sessions
    .filter((s) => s.type === 'R' || s.type === 'S')
    .map((s) => ({ key: s.key, type: s.type, round: m.round, name: m.name, place: m.place, start: s.start, at: at.get(s.key) ?? null })));
  const all = season.rounds.every((row) => listed.some((s) => s.key === row.key))
    ? listed.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    : season.rounds.map((row, i) => ({ key: row.key, type: row.type, round: row.round, name: row.name, place: null, at: i }));
  const last = all.findLastIndex((row) => row.at !== null);
  return all.map((row, i) => ({ ...row, held: i <= last }));
}

export const missingRows = (schedule) => schedule.filter((row) => row.held && row.at === null);
export const isOver = (schedule) => schedule.length > 0 && schedule.at(-1).at !== null;

/** The most that one driver, or one team with two cars, can take from a race or a sprint. */
export function mostFrom(type, points, teams = false) {
  const list = type === 'S' ? points.sprint : points.race;
  return (list[0] ?? 0) + (teams ? list[1] ?? 0 : 0) + (type === 'R' ? points.fastest ?? 0 : 0);
}

/** For every row of the season: the points still to be had after it, and the Grands Prix still to come. */
export function leftAfter(season, schedule, points, teams = false) {
  return season.rounds.map((_, i) => {
    const later = schedule.slice(schedule.findIndex((row) => row.at === i) + 1);
    return { points: sum(later.map((row) => mostFrom(row.type, points, teams))), races: later.filter((row) => row.type === 'R').length };
  });
}

// ---- The title -------------------------------------------------------------------------------

/** How often each place was reached in Grands Prix up to row `i`: this splits equal points. */
function placesUntil(entry, rounds, i) {
  const counts = Array(40).fill(0);
  rounds.forEach((row, k) => {
    if (k <= i && row.type === 'R') for (const place of entry.places[k] || []) counts[place - 1] += 1;
  });
  return counts;
}
function comparePlaces(a, b) {
  const k = a.findIndex((n, j) => n !== b[j]);
  return k < 0 ? 0 : a[k] - b[k];
}

/** What the file says, as entries for `titleFight`. */
export function officialEntries(season, schedule, teams = false) {
  const left = leftAfter(season, schedule, officialPoints(season.year), teams);
  const list = teams
    ? season.teams.map((team) => ({
      id: team.name, name: team.name, team: team.name, color: team.color, after: team.after,
      places: season.rounds.map((_, i) => season.drivers.filter((d) => teamAt(d, i) === team.name && known(d.finishes[i])).map((d) => d.finishes[i])),
    }))
    : season.drivers.map((d) => ({
      id: d.code, name: d.name, team: d.team, color: d.color, after: d.after,
      places: d.finishes.map((place) => (known(place) ? [place] : [])),
    }));
  return list.map((entry) => ({ ...entry, most: entry.after.map((points, i) => (points ?? 0) + left[i].points) }));
}

/**
 * The championship after every row: the order, the lead, and who could still win it by taking
 * everything that was left. `most[i]` of an entry is what it could still end with after row `i`.
 */
export function titleFight(entries, rounds, left) {
  const steps = rounds.map((_, i) => {
    const table = entries.filter((entry) => known(entry.after[i]))
      .map((entry) => ({ entry, points: entry.after[i], counts: placesUntil(entry, rounds, i) }))
      .sort((a, b) => b.points - a.points || comparePlaces(b.counts, a.counts));
    const first = table[0];
    const open = table.filter((row, place) => {
      if (place === 0) return true;
      const most = row.entry.most[i];
      if (most !== first.points) return most > first.points;
      // Level on points at best: then he needs the better places, with every race that is left won.
      const counts = [...row.counts];
      counts[0] += left[i].races;
      return left[i].races > 0 && comparePlaces(counts, first.counts) > 0;
    });
    return {
      order: table.map((row) => row.entry.id), points: table.map((row) => row.points),
      leader: first?.entry.id ?? null, lead: table.length > 1 ? first.points - table[1].points : null,
      left: left[i].points, open: new Set(open.map((row) => row.entry.id)),
    };
  });
  const decided = steps.findIndex((step) => step.open.size === 1);
  return { steps, decided: decided < 0 ? null : decided, champion: decided < 0 ? null : steps[decided].leader };
}

/** The first row after which somebody could not become champion any more, or null. */
export function outSince(fight, id) {
  const i = fight.steps.findIndex((step) => step.order.includes(id) && !step.open.has(id));
  return i < 0 ? null : i;
}

/** The plot of a title in a few facts. */
export function plotOf(fight, entries) {
  const leaders = fight.steps.map((step) => step.leader).filter(known);
  const who = fight.champion ?? leaders.at(-1);
  const own = entries.find((entry) => entry.id === who);
  let behind = { points: 0, at: null };
  fight.steps.forEach((step, i) => {
    const gap = step.points[0] - (own?.after[i] ?? 0);
    if (own && step.order.length && gap > behind.points) behind = { points: gap, at: i, leader: step.leader };
  });
  return {
    who, final: fight.steps.at(-1)?.lead ?? null, second: fight.steps.at(-1)?.order[1] ?? null,
    leaders: [...new Set(leaders)], changes: leaders.filter((id, i) => i > 0 && id !== leaders[i - 1]).length, behind,
  };
}

// ---- Other points ----------------------------------------------------------------------------

/** The team somebody drove for in a row. Older files know only the last team of the year. */
export const teamAt = (driver, i) => (driver.teams ? driver.teams[i] : driver.team);

/** Whether he was in the race at all. */
export const tookPart = (driver, i) => (driver.status ? known(driver.status[i]) && driver.status[i] !== 'dns' : known(driver.finishes[i]) || known(driver.grids[i]));

/**
 * The season with other points. `points`: { race, sprint, fastest, double }. `best` counts only so many
 * results from Grands Prix, `skip` leaves rows out, `without` takes drivers out: whoever was behind
 * them moves up. Gives entries for `titleFight`, best first.
 */
export function recount(season, schedule, points, { teams = false, best = null, skip = new Set(), without = new Set() } = {}) {
  const { rounds } = season;
  const lastRace = schedule.findLast((row) => row.type === 'R')?.key;
  const drivers = season.drivers.filter((d) => !without.has(d.code));
  const places = new Map(drivers.map((d) => [d.code, rounds.map(() => null)]));
  const won = new Map(drivers.map((d) => [d.code, rounds.map(() => 0)]));

  rounds.forEach((row, i) => {
    if (skip.has(i)) return;
    const list = row.type === 'S' ? points.sprint : points.race;
    const times = points.double && row.key === lastRace ? 2 : 1;
    drivers.filter((d) => known(d.finishes[i])).sort((a, b) => a.finishes[i] - b.finishes[i]).forEach((d, k) => {
      places.get(d.code)[i] = k + 1;
      const extra = row.type === 'R' && row.fastest === d.code && k < 10 ? points.fastest ?? 0 : 0;
      won.get(d.code)[i] = ((list[k] ?? 0) + extra) * times;
    });
  });

  // What was still to come after each row: rows of the file that count, and races not yet run.
  const later = (i) => schedule.slice(schedule.findIndex((row) => row.at === i) + 1)
    .filter((row) => (row.at === null ? !row.held : !skip.has(row.at)));
  const most = (row) => mostFrom(row.type, points, teams) * (points.double && row.key === lastRace ? 2 : 1);
  const left = rounds.map((_, i) => {
    const rows = later(i);
    return { points: sum(rows.map(most)), races: rows.filter((row) => row.type === 'R').length, rows };
  });

  const total = (races, sprints) => sum(sprints) + sum(best ? [...races].sort((a, b) => b - a).slice(0, best) : races);
  const entryOf = (base, members) => {
    const here = (d, i) => !teams || teamAt(d, i) === base.id;
    const each = rounds.map((_, i) => sum(members.filter((d) => here(d, i)).map((d) => won.get(d.code)[i])));
    const from = (d) => rounds.findIndex((_, i) => here(d, i) && tookPart(d, i));
    const starts = members.map(from).filter((i) => i >= 0);
    const first = starts.length ? Math.min(...starts) : Infinity;
    const until = (type, i) => each.filter((_, k) => k <= i && rounds[k].type === type);
    return {
      ...base, each,
      places: rounds.map((_, i) => members.filter((d) => here(d, i) && known(places.get(d.code)[i])).map((d) => places.get(d.code)[i])),
      after: rounds.map((_, i) => (i < first ? null : total(until('R', i), until('S', i)))),
      most: rounds.map((_, i) => total(
        [...until('R', i), ...left[i].rows.filter((row) => row.type === 'R').map(most)],
        [...until('S', i), ...left[i].rows.filter((row) => row.type === 'S').map(most)],
      )),
    };
  };
  const entries = teams
    ? season.teams.map((team) => entryOf({ id: team.name, name: team.name, team: team.name, color: team.color }, drivers))
    : drivers.map((d) => entryOf({ id: d.code, name: d.name, team: d.team, color: d.color }, [d]));
  const fight = titleFight(entries, rounds, left);
  const order = fight.steps.at(-1)?.order ?? [];
  entries.sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99));
  return { entries, fight, left };
}

/** "10-6-4-3-2-1" from the address or a field, or null when it makes no sense. */
export function parsePoints(text) {
  const parts = String(text ?? '').trim().split(/[\s,;-]+/).filter(Boolean);
  if (!parts.length || parts.length > 24 || !parts.every((part) => /^\d{1,3}$/.test(part))) return null;
  const list = parts.map(Number);
  return list.every((value, i) => i === 0 || value <= list[i - 1]) && list[0] > 0 ? list : null;
}

// ---- Team mates ------------------------------------------------------------------------------

/** Who was in front in qualifying: by the place there, else by the place on the grid. */
function qualifyingPlace(driver, i) {
  if (known(driver.quali?.[i])) return driver.quali[i];
  // He drove but has no place, as after a crash in Q1: behind everybody who has one.
  if (driver.q?.[i]) return 99;
  if (driver.quali?.some(known)) return null;
  return driver.grids[i] || null; // 0 is a start from the pit lane, which says nothing about speed
}

/** The gap in the last part of qualifying in which both set a time, in seconds. */
function qualifyingGap(a, b, i) {
  const [x, y] = [a.q?.[i], b.q?.[i]];
  if (!x || !y) return null;
  for (let part = 2; part >= 0; part -= 1) if (known(x[part]) && known(y[part])) return x[part] - y[part];
  return null;
}

/** All pairs of team mates, those with the most races together first in every team. */
export function teamMates(season) {
  const { rounds } = season;
  const points = recount(season, scheduleOf(season), officialPoints(season.year));
  const pointsOf = new Map(points.entries.map((entry) => [entry.id, entry.each]));
  return season.teams.map((team) => {
    const pairs = new Map();
    rounds.forEach((_, i) => {
      const here = season.drivers.filter((d) => teamAt(d, i) === team.name && tookPart(d, i));
      if (here.length !== 2) return;
      const id = here.map((d) => d.code).join(' ');
      if (!pairs.has(id)) pairs.set(id, { a: here[0], b: here[1], rows: [] });
      pairs.get(id).rows.push(i);
    });
    return {
      team,
      pairs: [...pairs.values()].map(({ a, b, rows }) => {
        const duel = (value, wanted) => {
          const both = rows.filter((i) => wanted(rounds[i]) && known(value(a, i)) && known(value(b, i)));
          return [both.filter((i) => value(a, i) < value(b, i)).length, both.filter((i) => value(a, i) > value(b, i)).length];
        };
        const grandPrix = (row) => row.type === 'R';
        const gaps = rows.filter((i) => grandPrix(rounds[i])).map((i) => qualifyingGap(a, b, i)).filter(known);
        return {
          a, b, rows,
          races: rows.filter((i) => grandPrix(rounds[i])).length,
          quali: duel(qualifyingPlace, grandPrix), race: duel((d, i) => d.finishes[i], grandPrix),
          points: [a, b].map((d) => sum(rows.map((i) => pointsOf.get(d.code)[i]))),
          gap: median(gaps), gaps: gaps.length,
        };
      }).sort((p, q) => q.rows.length - p.rows.length),
    };
  });
}

// ---- Counting --------------------------------------------------------------------------------

/** Wins, poles, podiums, fastest laps and retirements of the teams, Grands Prix only. */
export function teamTallies(season) {
  const rows = new Map(season.teams.map((team) => [team.name, { ...team, wins: 0, poles: 0, podiums: 0, fastest: 0, dnf: 0 }]));
  const byCode = new Map(season.drivers.map((d) => [d.code, d]));
  season.rounds.forEach((round, i) => {
    if (round.type !== 'R') return;
    const add = (code, what) => { const row = rows.get(byCode.has(code) ? teamAt(byCode.get(code), i) : null); if (row) row[what] += 1; };
    add(round.winner, 'wins');
    add(round.pole, 'poles');
    add(round.fastest, 'fastest');
    for (const code of round.podium) add(code, 'podiums');
    for (const d of season.drivers) if (d.status?.[i] === 'dnf') add(d.code, 'dnf');
  });
  return [...rows.values()];
}

const mean = (list) => (list.length ? sum(list) / list.length : null);

/** What kind of season it was, in numbers that can be put next to those of another one. */
export function character(season, fight, entries) {
  const races = season.rounds.filter((row) => row.type === 'R');
  const story = plotOf(fight, entries);
  const wins = season.drivers.map((d) => d.wins);
  const value = (key) => races.map((row) => row[key]).filter(Number.isFinite);
  return {
    races: races.length,
    margin: story.final,
    early: fight.decided === null ? null : season.rounds.filter((row, i) => i > fight.decided && row.type === 'R').length,
    leaders: story.leaders.length,
    changes: story.changes,
    winners: wins.filter((n) => n > 0).length,
    winningTeams: teamTallies(season).filter((team) => team.wins > 0).length,
    share: Math.max(0, ...wins) / (races.length || 1),
    gap: median(value('margin')),
    overtakes: mean(value('overtakes')),
    sc: mean(value('sc')),
    dnf: mean(value('dnf')),
    rain: races.filter((row) => row.rain).length,
  };
}

/** Which of two seasons was closer: one point for each sign of a close season. -1 the first, 1 the second, 0 level. */
export const CLOSENESS = [['margin', -1], ['early', -1], ['leaders', 1], ['winners', 1], ['share', -1], ['gap', -1]];
export function closer(a, b) {
  const signs = CLOSENESS.map(([key, way]) => ({
    key, side: !known(a[key]) || !known(b[key]) || Math.abs(a[key] - b[key]) < 1e-9 ? 0 : Math.sign((b[key] - a[key]) * way),
  }));
  const total = sum(signs.map((sign) => sign.side));
  return { signs, side: Math.sign(total), first: signs.filter((s) => s.side < 0).length, second: signs.filter((s) => s.side > 0).length };
}

/** Teams that changed their name between two seasons; the newer name first. */
const RENAMED = [['Racing Bulls', 'RB'], ['RB', 'AlphaTauri'], ['Kick Sauber', 'Alfa Romeo']];
/** The same team in another season, also under the name it had before or got later. */
export function sameTeam(teams, name) {
  const names = new Set([name]);
  for (let pass = 0; pass < RENAMED.length; pass += 1) {
    for (const [now, then] of RENAMED) if (names.has(now) || names.has(then)) names.add(now).add(then);
  }
  return teams.find((team) => team.name === name) || teams.find((team) => names.has(team.name)) || null;
}

// ---- Seasons of which only winners, podiums and poles are known --------------------------------

const ranking = (ids) => {
  const counts = new Map();
  for (const id of ids) if (id) counts.set(id, (counts.get(id) || 0) + 1);
  return [...counts].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n);
};

/** Everybody who won a race: in the fifties two drivers could share the car. */
export const winnersOf = (race) => [race.win, race.shared].filter(Boolean);

/** The longest run of wins in a row; `of` gives the winners of a race. */
export function longestRun(races, of) {
  let best = { n: 0, ids: [], from: null, to: null };
  const running = new Map();
  races.forEach((race, i) => {
    const now = new Set(of(race).filter(Boolean));
    for (const id of [...running.keys()]) if (!now.has(id)) running.delete(id);
    for (const id of now) {
      const run = { n: (running.get(id)?.n || 0) + 1, from: running.get(id)?.from ?? i };
      running.set(id, run);
      if (run.n > best.n) best = { n: run.n, ids: [id], from: run.from, to: i };
      else if (run.n === best.n && !best.ids.includes(id)) best.ids.push(id);
    }
  });
  return best;
}

export function historySeason(history, year) {
  const races = history.races.filter((race) => race.y === year).sort((a, b) => a.r - b.r);
  const wins = ranking(races.flatMap(winnersOf));
  return {
    year, races, wins,
    champion: history.champions[year] ?? null,
    poles: ranking(races.map((race) => race.pole)),
    podiums: ranking(races.flatMap((race) => [...new Set(race.podium)])),
    teams: ranking(races.map((race) => race.team)),
    run: longestRun(races, winnersOf),
    teamRun: longestRun(races, (race) => [race.team]),
    fromPole: races.filter((race) => winnersOf(race).includes(race.pole)).length,
    wonSoFar: wins.map(({ id }) => {
      let n = 0;
      return { id, after: races.map((race) => (n += winnersOf(race).includes(id) ? 1 : 0)) };
    }),
  };
}

/** For every season: races, different winners, and the most wins of one driver. */
export function winnersThroughYears(history) {
  const years = new Map();
  for (const race of history.races) years.set(race.y, [...(years.get(race.y) || []), race]);
  return [...years].sort((a, b) => a[0] - b[0]).map(([year, races]) => {
    const wins = ranking(races.flatMap(winnersOf));
    return { year, races: races.length, winners: wins.length, most: wins[0]?.n ?? 0, best: wins[0]?.id ?? null };
  });
}

/** 1 cursă, 2 curse, 20 de curse: Romanian wants "de" from 20 on, except after 01 to 19. */
export function count(lang, n, words) {
  const [one, many] = words[lang] || words.en;
  if (n === 1) return `1 ${one}`;
  const rest = Math.abs(n) % 100;
  return lang === 'ro' && n !== 0 && (rest === 0 || rest >= 20) ? `${n} de ${many}` : `${n} ${many}`;
}
