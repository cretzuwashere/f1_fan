// A season put together from its timing files, and the calendar (docs/TIMING-FORMAT.md). Pure.
import { localDay, sessionType } from './timing.js';

/** The meetings of one year for data/calendar.json. `bundled(key)` tells whether the timing file exists. */
export function buildYear(meetings, sessions, bundled = () => false) {
  const list = meetings
    .map((meeting) => ({
      meeting,
      held: sessions
        .filter((s) => s.meeting_key === meeting.meeting_key && !s.is_cancelled && !meeting.is_cancelled)
        .sort((a, b) => Date.parse(a.date_start) - Date.parse(b.date_start)),
    }))
    .filter((m) => m.held.length)
    .sort((a, b) => Date.parse(a.held[0].date_start) - Date.parse(b.held[0].date_start));
  let round = 0;
  return list.map(({ meeting, held }) => ({
    meeting: meeting.meeting_key,
    // A round is a Grand Prix that took place; testing and cancelled races have no number.
    round: held.some((s) => sessionType(s, meeting) === 'R') ? ++round : null,
    name: meeting.meeting_name, circuit: meeting.circuit_key, place: meeting.circuit_short_name,
    country: meeting.country_name, date: localDay(held.at(-1)),
    sessions: held.map((s) => ({
      key: String(s.session_key), type: sessionType(s, meeting),
      start: new Date(s.date_start).toISOString().replace('.000Z', 'Z'), bundled: bundled(String(s.session_key)),
    })),
  }));
}

/**
 * Points are added up by the source; these are the statistics around them. `timings` are the races
 * and sprints of the year, and the qualifyings (Q, SQ) as far as they are there.
 */
export function buildSeason(year, timings) {
  const races = timings
    .filter((t) => t.type === 'R' || t.type === 'S')
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  const people = new Map();
  const teams = new Map();
  const stops = [];
  const tyres = { SOFT: 0, MEDIUM: 0, HARD: 0, INTERMEDIATE: 0, WET: 0 };

  races.forEach((race, i) => {
    const grandPrix = race.type === 'R';
    const passes = race.overtakes.filter((o) => o.track);
    const fastest = quickest(race.drivers);
    const qualifying = timings.find((t) => t.meeting === race.meeting && t.type === (grandPrix ? 'Q' : 'SQ'));
    for (const d of race.drivers) {
      if (!people.has(d.code)) people.set(d.code, newDriver(d.code, races.length));
      const p = people.get(d.code);
      // The newest name and colours win: people change teams during a year.
      Object.assign(p, { name: d.name ?? p.name, team: d.team ?? p.team, color: d.color ?? p.color });
      p.finishes[i] = d.pos;
      p.grids[i] = d.grid;
      p.teams[i] = d.team;
      p.status[i] = d.status;
      const before = qualifying?.drivers.find((q) => q.num === d.num);
      p.quali[i] = before?.pos ?? null;
      p.q[i] = before?.q ?? null;
      p.after[i] = d.champ?.after[1] ?? null;
      p.led += d.lap.pos.filter((pos) => pos === 1).length;
      if (race.has.includes('overtakes')) {
        p.passes = (p.passes ?? 0) + passes.filter((o) => o.by === d.num).length;
        p.lost = (p.lost ?? 0) + passes.filter((o) => o.on === d.num).length;
      }
      if (grandPrix) {
        p.wins += d.pos === 1;
        p.podiums += d.pos !== null && d.pos <= 3;
        p.poles += d.grid === 1;
        p.fastest += d === fastest;
        p.dnf += d.status === 'dnf';
      }
      for (const s of d.stints) if (s.compound) tyres[s.compound] += Math.min(s.to, d.done) - s.from + 1;
      for (const s of realStops(d)) if (s.stop !== null) stops.push({ time: s.stop, code: d.code, team: d.team, round: race.round, lap: s.lap });
    }
    for (const t of race.teams) {
      if (!teams.has(t.name)) teams.set(t.name, { name: t.name, color: t.color, pos: null, points: null, after: races.map(() => null) });
      const team = teams.get(t.name);
      team.color = t.color ?? team.color;
      team.after[i] = t.champ?.after[1] ?? null;
      team.pos = t.champ?.after[0] ?? team.pos;
    }
  });

  const drivers = [...people.values()];
  for (const one of [...drivers, ...teams.values()]) carryOn(one);
  rank(drivers, races);
  const timed = (name) => stops.filter((s) => s.team === name).map((s) => s.time).sort((a, b) => a - b);
  return {
    schema: 1, year,
    rounds: races.map(roundOut),
    drivers,
    teams: [...teams.values()].sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99)).map((t) => {
      const times = timed(t.name);
      return { ...t, stop: { median: middle(times), best: times[0] ?? null, count: times.length } };
    }),
    stops: stops.sort((a, b) => a.time - b.time || a.round - b.round || a.lap - b.lap).slice(0, 10),
    tyres,
  };
}

const newDriver = (code, count) => {
  const none = () => Array(count).fill(null);
  return {
    code, name: null, team: null, color: null, pos: null, points: null, after: none(),
    wins: 0, poles: 0, podiums: 0, fastest: 0, dnf: 0, led: 0, finishes: none(), grids: none(),
    teams: none(), status: none(), quali: none(), q: none(), passes: null, lost: null,
  };
};

/** Whoever misses a race keeps the points he had. */
function carryOn(one) {
  let points = null;
  one.after = one.after.map((v) => (points = v ?? points));
  one.points = points;
}

/** Equal points are split by the number of wins, then of second places, and so on, sprints left out. */
function rank(drivers, races) {
  const counts = new Map(drivers.map((d) => {
    const places = d.finishes.filter((pos, i) => pos !== null && races[i].type === 'R');
    return [d, Array.from({ length: 30 }, (_, k) => places.filter((pos) => pos === k + 1).length)];
  }));
  drivers.sort((a, b) => {
    if ((a.points ?? -1) !== (b.points ?? -1)) return (b.points ?? -1) - (a.points ?? -1);
    const [x, y] = [counts.get(a), counts.get(b)];
    const k = x.findIndex((n, j) => n !== y[j]);
    return k < 0 ? 0 : y[k] - x[k];
  });
  drivers.forEach((d, i) => { d.pos = i + 1; });
}

const realStops = (driver) => driver.pits.filter((p) => p.kind === 'tyres');

/** Who was disqualified lost the fastest lap too (Hamilton, Shanghai 2025). */
function quickest(drivers) {
  return drivers.filter((d) => d.best && d.status !== 'dsq').reduce((a, b) => (a && a.best.time <= b.best.time ? a : b), null);
}

function middle(sorted) {
  if (!sorted.length) return null;
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : Math.round((sorted[half - 1] + sorted[half]) * 50) / 100;
}

function roundOut(race) {
  const has = (what) => race.has.includes(what);
  const code = (test) => race.drivers.find(test)?.code ?? null;
  const count = (kind) => (has('flags') ? race.flags.filter((f) => f.kind === kind && !f.start).length : null);
  const led = race.drivers.map((d) => d.lap.pos.filter((pos) => pos === 1).length).filter((n) => n);
  // With places missing for much of the race (Miami 2025) a count would be too low.
  const whole = led.reduce((a, b) => a + b, 0) >= race.laps * 0.9;
  const rained = race.weather.rain.some((v, i) => v > 0 && race.weather.at[i] >= 0 && race.weather.at[i] <= lastMoment(race));
  // At Spa 2025 the rain was over before the start, but the track was wet.
  const wetTyres = race.drivers.some((d) => d.stints.some((s) => s.compound === 'INTERMEDIATE' || s.compound === 'WET'));
  return {
    round: race.round, key: race.key, type: race.type, name: race.name, circuit: race.circuit, date: race.date,
    winner: code((d) => d.pos === 1), pole: code((d) => d.grid === 1), fastest: quickest(race.drivers)?.code ?? null,
    podium: [1, 2, 3].map((pos) => code((d) => d.pos === pos)),
    margin: race.drivers.find((d) => d.pos === 2)?.gap ?? null,
    leaders: whole ? led.length : null,
    overtakes: has('overtakes') && whole ? race.overtakes.filter((o) => o.track).length : null,
    stops: has('pits') ? race.drivers.reduce((sum, d) => sum + realStops(d).length, 0) : null,
    sc: count('SC'), vsc: count('VSC'), red: count('RED'),
    rain: has('weather') || has('stints') ? rained || wetTyres : null,
    dnf: race.drivers.filter((d) => d.status === 'dnf').length,
  };
}

const lastMoment = (race) => race.drivers.find((d) => d.pos === 1)?.time ?? Infinity;
