// Turns the raw OpenF1 rows of one session into the timing format (docs/TIMING-FORMAT.md).
// Pure: the app and tools/build-timing.mjs both call it, so a loaded session and a bundled one
// never differ. Inside, every moment is in milliseconds after t0.

/** The bits of `drivers[].lap.fl`. */
export const LAP = { OUT: 1, IN: 2, YELLOW: 4, SC: 8, VSC: 16, RED: 32, DELETED: 64, FIRST: 128 };

const FLAG_BIT = { YELLOW: LAP.YELLOW, DOUBLE: LAP.YELLOW, SC: LAP.SC, VSC: LAP.VSC, RED: LAP.RED };
const COMPOUNDS = new Set(['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET']);
const TYPES = {
  'Practice 1': 'FP1', 'Practice 2': 'FP2', 'Practice 3': 'FP3', Qualifying: 'Q', Race: 'R', Sprint: 'S',
  'Sprint Qualifying': 'SQ', 'Sprint Shootout': 'SQ',
};

/** FP1, FP2, FP3, SQ, S, Q, R, or T for testing; null for a session of an unknown sort. */
export function sessionType(session, meeting) {
  if (/testing/i.test(meeting?.meeting_name ?? '') || /^Day \d/.test(session.session_name)) return 'T';
  return TYPES[session.session_name] ?? null;
}

/** The day at the track, "2025-11-22"; in Las Vegas it is another one than in Greenwich. */
export function localDay(session) {
  const [, sign, h, m] = /^(-?)(\d+):(\d+)/.exec(session.gmt_offset ?? '') ?? [0, '', 0, 0];
  const offset = (h * 60 + +m) * 60000 * (sign ? -1 : 1);
  return new Date(moment(session.date_start) + offset).toISOString().slice(0, 10);
}

export function buildTiming({ session, meeting, round = null, rows }) {
  const type = sessionType(session, meeting);
  const race = type === 'R' || type === 'S';
  const all = (table) => rows[table] ?? [];
  const own = (table) => all(table).filter((r) => r.session_key === session.session_key);

  const lapRows = own('laps');
  const control = byDate(own('race_control'));
  const results = own('session_result');
  const t0 = startOf(session, race, lapRows, control, results);
  const since = (date) => (moment(date) === null ? null : moment(date) - t0);

  const cars = findCars({ type, results, lapRows, own, all });
  for (const car of cars) {
    car.laps = cleanLaps(car, lapRows, since);
    if (race && car.laps[0]?.n === 1 && car.laps[0].at !== null) car.laps[0].at = 0;
    car.ends = race ? lapEnds(car.laps) : car.laps.map((lap, i) => lapEnd(lap, car.laps[i + 1]));
    // For a car that was disqualified the source says 0 laps.
    if (!car.result || (race && car.status === 'dsq')) car.done = car.laps.filter((lap) => lap.t !== null).length;
    if (!race) car.official = officialBest(car.result);
    car.due = /Q$/.test(type) ? officialByLap(car, partStarts(control, since)) : car.laps.map(() => car.official ?? null);
    car.points = known(car.result?.points);
  }

  const winner = race ? cars.find((c) => c.result?.position === 1) : null;
  const flags = flagPeriods(control, endOf(control, cars, since), since);
  if (winner) flags.push(...behindSafetyCar(control, flags, winner, since));
  flags.sort((a, b) => a.from - b.from || a.to - b.to || (a.sector ?? 0) - (b.sector ?? 0));
  const deleted = deletedLaps(control, cars, since, race);
  const total = winner?.result.number_of_laps ?? Math.max(0, ...cars.map((c) => c.done));
  if (race) placeCars(cars, total);

  const visits = race ? own('pit') : [];
  const lanes = race ? own('lanes') : [];
  for (const car of cars) {
    const sets = own('stints').filter((s) => s.driver_number === car.num);
    car.pits = race ? pitVisits(car, visits, lanes, since, flags) : [];
    car.stints = race ? raceStints(car, tyreRows(sets)) : stintsFrom(car, tyreRows(sets));
    car.fl = car.laps.map((lap, i) => lapFlags(car, i, { race, flags, deleted }));
  }

  if (race) repairPoints(cars, type, session.year);

  const grid = race ? gridOf(session, type, all('starting_grid')) : new Map();
  const gained = (test) => cars.filter(test).reduce((sum, c) => sum + (c.points ?? 0), 0);
  const driversTable = standings(own('championship_drivers'), 'driver_number', (num) => gained((c) => c.num === num));
  const teamsTable = standings(own('championship_teams'), 'team_name', (name) => gained((c) => c.team === name));
  const drivers = cars.map((car) => driverOut(car, { type, race, grid, champ: driversTable.get(car.num) ?? null }));
  gapsToBest(drivers, race);

  const out = {
    schema: 1, key: String(session.session_key), source: 'openf1', year: session.year, type, round,
    meeting: session.meeting_key, name: meeting?.meeting_name ?? null, circuit: session.circuit_key,
    place: session.circuit_short_name, country: session.country_name, date: localDay(session),
    start: iso(moment(session.date_start)), t0: iso(t0), laps: total, has: [],
    drivers,
    teams: teamsOut(cars, teamsTable),
    flags: flags.map((f) => flagOut(f, winner, (at) => control.find((r) => since(r.date) === at)?.lap_number)),
    messages: messagesOut(control, cars, since),
    weather: weatherOut(byDate(own('weather')), since),
    overtakes: race ? overtakesOut(byDate(own('overtakes')), cars, since, flags) : [],
    radio: byDate(own('team_radio')).map((r) => {
      const car = cars.find((c) => c.num === r.driver_number);
      const at = since(r.date);
      return { at: tenth(at), lap: car?.laps[lapAt(car, at)]?.n ?? null, num: r.driver_number, url: r.recording_url };
    }),
  };
  out.has = whatThereIs(out, control);
  const filled = whatWasFilled(lapRows, cars);
  return filled ? { ...out, filled } : out;
}

// Numbers and moments

function moment(date) {
  // The source has six decimals; the standard promises only three.
  const value = date ? Date.parse(date.replace(/(\.\d{3})\d+/, '$1')) : NaN;
  return Number.isNaN(value) ? null : value;
}

const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const tenth = (ms) => (ms === null ? null : Math.round(ms / 100) / 10 + 0);
const known = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const byDate = (list) => list.map((r) => [moment(r.date), r]).sort((a, b) => a[0] - b[0]).map((pair) => pair[1]);

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** Lap 1 has the same start for every car. Without it the signal of the race control counts. */
function startOf(session, race, lapRows, control, results) {
  const lights = race ? lapRows.filter((l) => l.lap_number === 1 && l.date_start).map((l) => moment(l.date_start)) : [];
  if (lights.length) {
    // After a red flag on lap 1 the source gives the restart as its start (Suzuka and Monaco 2024).
    // The official time of the winner includes the wait, so it tells when the race really began.
    const winner = results.find((r) => r.position === 1);
    const end = finishOf(lapRows.filter((l) => l.driver_number === winner?.driver_number));
    const start = Math.min(...lights);
    const began = end !== null && known(winner.duration) ? Math.round(end - winner.duration * 1000) : start;
    return start - began > 60000 ? began : start;
  }
  // A race that was aborted on the grid says STARTED twice; a practice starts with the first one.
  const said = control.filter((r) => r.message === 'SESSION STARTED').map((r) => moment(r.date));
  return said[0] ?? moment(session.date_start);
}

/** When a car took the flag: every start plus the laps from there on, and of these the middle one. */
function finishOf(lapRows) {
  const ends = [];
  let left = 0;
  for (const l of [...lapRows].sort((a, b) => b.lap_number - a.lap_number)) {
    if (!known(l.lap_duration)) break;
    left += l.lap_duration * 1000;
    if (l.date_start) ends.push(moment(l.date_start) + left);
  }
  return median(ends);
}

// Cars and laps

function findCars({ type, results, lapRows, own, all }) {
  const entries = own('drivers');
  const nums = new Set([...results, ...lapRows].map((r) => r.driver_number));
  // Somebody entered for a qualifying or a race who never drove belongs in the list, as "dns".
  if (!/^(FP|T)/.test(type)) for (const e of entries) nums.add(e.driver_number);
  const drove = new Set(lapRows.map((l) => l.driver_number));

  const cars = [...nums].map((num) => {
    const mine = (r) => r.driver_number === num;
    const about = [...entries.filter(mine), ...all('drivers').filter(mine)];
    const first = (field) => about.map((r) => r[field]).find((v) => v) ?? null;
    const result = results.find(mine) ?? null;
    const color = first('team_colour');
    // In qualifying the source says "dns" too when only the last part was missed.
    const dns = result ? result.dns && (type === 'R' || type === 'S' || officialBest(result) === null) : !drove.has(num);
    return {
      num, result, code: first('name_acronym'), name: fullName(first), team: first('team_name'),
      color: color && `#${color}`, done: result?.number_of_laps ?? 0,
      // The place can be a text such as "RT".
      pos: known(result?.position),
      status: result?.dsq ? 'dsq' : dns ? 'dns' : result?.dnf ? 'dnf' : 'finished',
    };
  });
  return cars.sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99) || b.done - a.done || a.num - b.num);
}

function fullName(first) {
  if (first('first_name') && first('last_name')) return `${first('first_name')} ${first('last_name')}`;
  return first('full_name')?.replace(/\p{Lu}{2,}/gu, (w) => w[0] + w.slice(1).toLowerCase()) ?? null;
}

/** The best lap that counted, from the result: the only list without the laps taken away later. */
function officialBest(result) {
  const times = [result?.duration].flat().filter((t) => known(t) !== null);
  return times.length ? Math.min(...times) : null;
}

/** When the parts of a qualifying began. STARTED alone is not enough: it comes after a red flag too. */
function partStarts(control, since) {
  const starts = [];
  let over = true;
  for (const r of control) {
    if (r.message === 'SESSION STARTED') {
      if (over) starts.push(since(r.date));
      over = false;
    } else if (r.message === 'SESSION FINISHED' || r.flag === 'CHEQUERED' || /WILL NOT BE RESUMED/.test(r.message)) over = true;
  }
  return starts;
}

/** For each lap the official time of its part of the qualifying, or the best of all where that is not known. */
function officialByLap(car, starts) {
  const times = [car.result?.duration].flat();
  return car.laps.map((lap) => {
    const part = lap.at === null || starts.length !== times.length ? -1 : starts.findLastIndex((at) => at <= lap.at);
    return known(times[part]) ?? car.official;
  });
}

function cleanLaps(car, lapRows, since) {
  const byNumber = new Map(lapRows.filter((l) => l.driver_number === car.num).map((l) => [l.lap_number, l]));
  const laps = [...byNumber.values()].sort((a, b) => a.lap_number - b.lap_number).map((l) => ({
    n: l.lap_number, t: known(l.lap_duration), at: since(l.date_start), out: Boolean(l.is_pit_out_lap),
    s1: known(l.duration_sector_1), s2: known(l.duration_sector_2), s3: known(l.duration_sector_3), v: known(l.st_speed),
    // 2064 is the pit lane in the coloured blocks of the timing page.
    toPit: l.segments_sector_3?.at(-1) === 2064,
  }));
  // When the feed was down it gave several laps one and the same start. None of them can be trusted.
  const seen = new Map();
  for (const lap of laps) seen.set(lap.at, (seen.get(lap.at) ?? 0) + 1);
  for (const lap of laps) if (seen.get(lap.at) > 1) lap.at = null;
  return laps;
}

/** End of a lap in practice and qualifying, where the clock of a lap out of the pits includes the garage. */
function lapEnd(lap, next) {
  const end = lap.at !== null && lap.t !== null ? lap.at + lap.t * 1000 : null;
  const after = next?.n === lap.n + 1 ? next.at : null;
  return end !== null && after !== null ? Math.min(end, after) : end ?? after;
}

/**
 * When each lap of a race ended. A single reading of the clock is off by up to 0.3 s, and once by
 * 12 s, while lap times are exact. So laps in a row are added up and share the median reading.
 */
function lapEnds(laps) {
  const ends = laps.map(() => null);
  for (let first = 0; first < laps.length;) {
    const sums = [0];
    let last = first;
    while (laps[last].t !== null && laps[last + 1]?.n === laps[last].n + 1) sums.push(sums.at(-1) + laps[last++].t * 1000);
    const run = laps.slice(first, last + 1);
    const base = median(run.flatMap((lap, i) => (lap.at === null ? [] : [lap.at - sums[i]])));
    if (base !== null) {
      run.forEach((lap, i) => { if (lap.t !== null) ends[first + i] = base + sums[i] + lap.t * 1000; });
      // A lap without a time still ended where the next one began.
      if (laps[first - 1]?.n === laps[first].n - 1) ends[first - 1] ??= base;
    }
    first = last + 1;
  }
  return ends;
}

/** The index of the lap a car was on, or -1. */
function lapAt(car, at) {
  return car.laps.findIndex((lap, i) => {
    const from = lap.at ?? car.ends[i - 1] ?? null;
    const to = car.ends[i] ?? car.laps[i + 1]?.at ?? null;
    return from !== null && at >= from && (to === null ? i === car.laps.length - 1 : at < to);
  });
}

/** Place and gap at the end of every race lap: who finished the lap when. */
function placeCars(cars, total) {
  for (const car of cars) {
    car.pos_ = car.laps.map(() => null);
    car.gap_ = car.laps.map(() => null);
    car.at_ = new Map(car.laps.map((lap, i) => [lap.n, i]));
  }
  for (let n = 1; n <= total; n++) {
    const here = cars.filter((c) => c.done >= n).map((car) => ({ car, i: car.at_.get(n), end: car.ends[car.at_.get(n)] ?? null }));
    // With one car unknown every place behind it would be a guess.
    if (!here.length || here.some((h) => h.end === null)) continue;
    here.sort((a, b) => a.end - b.end);
    here.forEach(({ car, i, end }, k) => {
      car.pos_[i] = k + 1;
      // Good to a few hundredths, see lapEnds.
      car.gap_[i] = Math.round((end - here[0].end) / 10) / 100;
    });
  }
  // On the last lap the official result counts, with the penalties that were added after the flag.
  for (const car of cars) {
    const i = car.at_.get(total);
    if (i === undefined || car.done < total) continue;
    car.pos_[i] = car.pos;
    car.gap_[i] = car.pos === null ? null : known(car.result.gap_to_leader) ?? car.gap_[i];
  }
}

function lapFlags(car, i, { race, flags, deleted }) {
  const lap = car.laps[i];
  const next = car.laps[i + 1];
  let fl = 0;
  if (lap.out) fl |= LAP.OUT;
  if ((lap.toPit && !race) || (next?.n === lap.n + 1 && next.out) || car.pits.some((p) => p.lap === lap.n)) fl |= LAP.IN;
  if (race && lap.n === 1) fl |= LAP.FIRST;
  // A lap quicker than the official time did not count: taken away, sometimes hours later and without a message.
  const tooGood = car.due[i] !== null && lap.t !== null && lap.t < car.due[i] - 0.0005;
  if (tooGood || deleted.has(`${car.num}/${lap.n}`)) fl |= LAP.DELETED;
  const to = car.ends[i];
  const from = (race ? car.ends[i - 1] : null) ?? lap.at ?? (to !== null && lap.t !== null ? to - lap.t * 1000 : null);
  for (const f of flags) if (from !== null && f.from < (to ?? Infinity) && f.to > from) fl |= FLAG_BIT[f.kind];
  return fl;
}

// Race control

/** The end of the running: when the last lap begun before the flag was over. */
function endOf(control, cars, since) {
  const last = (test) => control.filter(test).map((r) => since(r.date)).at(-1);
  const flag = last((r) => r.message === 'SESSION FINISHED') ?? last((r) => r.flag === 'CHEQUERED') ?? Infinity;
  const ends = cars.flatMap((car) => car.laps.map((lap, i) => (lap.at !== null && lap.at < flag ? car.ends[i] ?? lap.at : null)));
  const end = Math.max(...ends.filter((v) => v !== null));
  return Number.isFinite(end) ? end : Number.isFinite(flag) ? flag : since(control.at(-1)?.date) ?? 0;
}

/**
 * Periods out of messages. They are cut at the end of the session: after the flag come yellow
 * flags for recovery vehicles and, after a practice, tests of the safety car systems.
 */
function flagPeriods(control, over, since) {
  const open = new Map();
  const done = [];
  const start = (id, kind, at, sector = null) => {
    if (open.get(id)?.kind === kind) return;
    stop(id, at);
    open.set(id, { kind, from: at, to: null, sector });
  };
  const stop = (id, at) => {
    const period = open.get(id);
    if (!period) return;
    open.delete(id);
    done.push({ ...period, to: at });
  };
  const stopYellows = (at) => { for (const id of [...open.keys()]) if (typeof id === 'number') stop(id, at); };

  for (const r of control) {
    const at = since(r.date);
    const text = r.message ?? '';
    if (r.flag === 'RED' || /^RED FLAG/.test(text)) {
      stopYellows(at);
      stop('car', at);
      start('red', 'RED', at);
    } else if (/^(VIRTUAL SAFETY CAR|VSC) DEPLOYED/.test(text)) start('car', 'VSC', at);
    else if (/^SAFETY CAR DEPLOYED/.test(text)) start('car', 'SC', at);
    else if (r.flag === 'YELLOW' || r.flag === 'DOUBLE YELLOW') {
      start(r.sector ?? 0, r.flag === 'YELLOW' ? 'YELLOW' : 'DOUBLE', at, r.sector ?? null);
    } else if (r.flag === 'CLEAR' && r.scope === 'Sector') stop(r.sector, at);
    else if (r.flag === 'CLEAR') {
      stopYellows(at);
      stop('car', at);
    } else if (text === 'SESSION STARTED' || text === 'SESSION RESUMED' || r.flag === 'GREEN') stop('red', at);
  }
  for (const id of [...open.keys()]) stop(id, over);
  return done
    .map((f) => ({ ...f, to: Math.min(f.to, over) }))
    .filter((f) => f.to > 0 && f.to > f.from);
}

/** Said on the way to a start that is not the first thing of the race. */
const LATE_START = /^(SAFETY CAR WILL ENTER PITS: )?(ROLLING|STANDING) START( PROCEDURE)?$/;

/**
 * After a red flag, and in heavy rain from the first lap on, the cars follow the safety car to the
 * start. No message says so. It lasts for the slow laps of the winner; the lap that begins with
 * the wait on the grid is one of them.
 */
function behindSafetyCar(control, flags, winner, since) {
  const { laps, ends } = winner;
  const slow = median(laps.map((l) => l.t).filter((t) => t !== null)) * 1.25;
  const stops = flags.filter((f) => /SC|RED/.test(f.kind));
  const from = flags.filter((f) => f.kind === 'RED').map((f) => f.to);
  const first = control.map((r) => (LATE_START.test(r.message) ? since(r.date) : 0)).find((at) => at > 30000);
  if (first && !stops.some((f) => f.from < first)) from.push(0);
  return from.flatMap((at) => {
    let i = lapAt(winner, at);
    if (i < 0) return [];
    while (laps[i + 1]?.t > slow) i++;
    const next = stops.map((f) => f.from).filter((v) => v > at);
    const to = Math.min((ends[i] ?? at) - 1, ...next);
    return to > at ? [{ kind: 'SC', from: at, to, sector: null, start: true }] : [];
  });
}

function flagOut(f, leader, said) {
  const lap = (at) => {
    if (!leader) return null;
    if (at < 0) return 1;
    // A safety car can stay out after the winner has finished, until the last car is home.
    if ((leader.ends.at(-1) ?? Infinity) <= at) return leader.laps.at(-1).n;
    // The message has a number too. It can be one off, so it only fills the holes.
    return leader.laps[lapAt(leader, at)]?.n ?? said(at) ?? null;
  };
  const out = { kind: f.kind, from: tenth(f.from), to: tenth(f.to), lap0: lap(f.from), lap1: lap(f.to), sector: f.sector };
  return f.start ? { ...out, start: true } : out;
}

/** "num/lap" of every lap time that was taken away and not given back. */
function deletedLaps(control, cars, since, race) {
  const gone = new Set();
  for (const r of control) {
    const said = /^CAR (\d+) \([A-Z]{3}\) (?:TIME ([\d:.]+)|LAP(?: (\d+))?) (DELETED|WILL BE REINSTATED|REINSTATED)(.*)$/.exec(r.message ?? '');
    const car = said && cars.find((c) => c.num === +said[1]);
    if (!car) continue;
    const time = said[2]?.split(':').reduce((sum, part) => sum * 60 + +part, 0);
    // Outside races these messages count the laps from the first run out of the pits on: one too many.
    const number = +(/ LAP (\d+)/.exec(said[5])?.[1] ?? said[3] ?? NaN) - (race ? 0 : 1);
    const lap = lapMeant(car, time, number, since(r.date));
    if (!lap) continue;
    if (said[4] === 'DELETED') gone.add(`${car.num}/${lap.n}`);
    else gone.delete(`${car.num}/${lap.n}`);
  }
  return gone;
}

/** The lap a message is about; undefined when it gives neither a time nor a number. */
function lapMeant(car, time, number, at) {
  if (time === undefined) return car.laps.find((l) => l.n === number);
  const far = (l) => (Number.isNaN(number) ? Math.abs((l.at ?? 0) - at) : Math.abs(l.n - number));
  return car.laps.filter((l) => l.t !== null && Math.abs(l.t - time) < 0.0015).sort((a, b) => far(a) - far(b))[0];
}

const KINDS = [
  ['deleted', /\b(DELETED|REINSTATED)\b/],
  ['penalty', /\bPENALTY (FOR|SERVED)|\bREPRIMAND|\bWARNING FOR|\bDISQUALIFIED|^BLACK FLAG/],
  ['investigation', /\bINCIDENT\b|\bINVESTIGAT|\bNOTED\b/],
];

const STATUS = /\bWILL (START|RESUME|END|NOT BE RESUMED|BE (DELAYED|EXTENDED))\b|\b(RESUMPTION|RESTART)\b|\b(ROLLING|STANDING|RACE|SPRINT|ABORTED|DELAYED) START\b|\bSTARTING PROCEDURE\b|\bFORMATION LAP/;

function kindOf(r) {
  const text = r.message ?? '';
  for (const [kind, test] of KINDS) if (test.test(text)) return kind;
  if (r.category === 'SafetyCar' || /SAFETY CAR/.test(text)) return 'sc';
  if (r.category === 'Flag' || /\bFLAG FOR CAR\b|^RED FLAG/.test(text)) return 'flag';
  if (r.category === 'SessionStatus' || STATUS.test(text)) return 'status';
  return 'other';
}

function messagesOut(control, cars, since) {
  const codes = new Map(cars.map((c) => [c.num, c.code]));
  const out = [];
  for (const r of control) {
    const named = [...(r.message ?? '').matchAll(/\b(\d+) \(([A-Z]{3})\)/g)].filter((m) => m[2] !== 'PIT');
    // Messages of the support races slip in: "CAR 1 (BAD)" is not a car of this session.
    if (named.some((m) => codes.has(+m[1]) ? codes.get(+m[1]) !== m[2] : true)) continue;
    const num = r.driver_number ?? (named.length === 1 ? +named[0][1] : null);
    out.push({ at: tenth(since(r.date)), lap: r.lap_number ?? null, kind: kindOf(r), num, text: r.message });
  }
  return out;
}

// Tyres and pit stops

/** The two sources agree within a second on when a car entered the pit lane; OpenF1 was once 67 s off. */
const SAME_ENTRY = 3000;

/** `lanes` are the visits of the second source, for races with holes only (fill.js). */
function pitVisits(car, visits, lanes, since, flags) {
  const said = (lap) => lanes.find((l) => l.driver_number === car.num && l.lap_number === lap);
  const list = byDate(visits.filter((v) => v.driver_number === car.num)).map((v) => {
    const lane = known(v.lane_duration ?? v.pit_duration);
    // The source notes the moment the car leaves the pit lane.
    const out = since(v.date);
    // The moment is right even where the number of the lap is not (Melbourne 2026: 18 instead of 25).
    const lap = car.laps[lapAt(car, out)];
    const visit = { lap: lap?.out ? lap.n - 1 : v.lap_number, lane, stop: known(v.stop_duration), at: lane === null ? null : out - lane * 1000, out };
    const other = since(said(visit.lap)?.date);
    if (other !== null && visit.at !== null && Math.abs(visit.at - other) > SAME_ENTRY) visit.at = other;
    return visit;
  });
  // Some races have no list of visits at all, but every lap out of the pits had one before it.
  for (const lap of car.laps) {
    if (!lap.out || lap.n < 2 || list.some((v) => v.lap === lap.n - 1)) continue;
    const other = said(lap.n - 1);
    list.push({ lap: lap.n - 1, lane: other?.lane_duration ?? null, stop: null, at: since(other?.date), out: lap.at, filled: Boolean(other) });
  }
  for (const v of list) v.red = flags.some((f) => f.kind === 'RED' && f.from < v.out && f.to > (v.at ?? v.out));
  return list.sort((a, b) => a.lap - b.lap);
}

/** The tyre list in order, without the rows that end before they begin: only on lap 1 are those real. */
function tyreRows(rows) {
  return [...rows]
    .sort((a, b) => a.stint_number - b.stint_number || a.lap_start - b.lap_start)
    .filter((s, i) => s.lap_end >= s.lap_start || i === 0)
    .map((s) => ({ compound: COMPOUNDS.has(s.compound) ? s.compound : null, from: s.lap_start, age: known(s.tyre_age_at_start) }));
}

/** Stints with neither gaps nor overlaps. */
function stintsFrom(car, sets) {
  const last = car.laps.at(-1)?.n ?? 0;
  const list = sets.filter((s, i) => s.from <= last && !sets.slice(i + 1).some((later) => later.from <= s.from));
  return list.map((s, i) => ({ compound: s.compound, from: i ? s.from : 1, to: (list[i + 1]?.from ?? last + 1) - 1, age: s.age }));
}

/** A car that stood still for this long served a stop-and-go penalty. */
const PENALTY_STOP = 10;
const stood = (visit) => visit.stop !== null && visit.stop < PENALTY_STOP;

/**
 * Tyres in a race. The source has the right sets in the right order but often on wrong laps: a
 * change on lap 12 can be noted on lap 2, and a set can appear that was never fitted. The pit lane
 * is reliable. So the sets are matched, in order, with the visits to the pits. This also says
 * what each visit was: `tyres`, or `red`, `through` (drive-through, penalty) and `end` (retired).
 */
function raceStints(car, rows) {
  const timed = car.pits.some((v) => v.stop !== null);
  const [first, ...sets] = sameSets(rows, car.pits, timed);
  const changes = first ? match(sets, car.pits) : [];
  const fitted = first ? [{ ...first, from: 1 }] : [];
  sets.forEach((set, i) => {
    const visit = car.pits[changes[i]];
    // A set that was never fitted can still tell the compound that was unknown at first.
    if (visit) fitted.push({ ...set, from: visit.lap + 1 });
    else fitted.at(-1).compound ??= set.compound;
  });
  const last = car.laps.at(-1)?.n ?? 0;
  car.pits.forEach((v, i) => {
    if (v.red) v.kind = 'red';
    else if (v.lap >= last) v.kind = 'end';
    else v.kind = changes.includes(i) || stood(v) ? 'tyres' : 'through';
  });
  return stintsFrom(car, fitted);
}

/** A drive-through gives a new row for the tyres that stay on: same compound, and the age just goes on. */
function sameSets(rows, visits, timed) {
  const sets = [];
  for (const row of rows) {
    const before = sets.at(-1);
    const age = before ? (before.age ?? 0) + row.from - before.from : 0;
    const goesOn = before?.compound === row.compound && Math.abs((row.age ?? 0) - age) <= 1;
    // After one lap a new set and the old one look alike; then a real stop decides.
    const stop = () => !timed || visits.some((v) => stood(v) && Math.abs(v.lap + 1 - row.from) <= 1);
    if (!goesOn || (!row.age && stop())) sets.push(row);
  }
  return sets;
}

/** Between two visits as near as each other: the one with a time for standing still, or under a red flag. */
const doubt = (visit) => (visit.stop === null && !visit.red ? 0.5 : 0);

/**
 * For each set the index of its visit, or undefined. As few sets and real stops as possible stay
 * without a partner; among those ways the one with the smallest distance in laps wins.
 */
function match(sets, visits) {
  const memo = new Map();
  const best = (i, j) => {
    if (i === sets.length && j === visits.length) return { cost: 0, pairs: [] };
    const key = i * 100 + j;
    if (memo.has(key)) return memo.get(key);
    const ways = [];
    if (i < sets.length && j < visits.length) {
      const rest = best(i + 1, j + 1);
      ways.push({ cost: rest.cost + Math.abs(sets[i].from - visits[j].lap - 1) + doubt(visits[j]), pairs: [j, ...rest.pairs] });
    }
    if (j < visits.length) {
      const rest = best(i, j + 1);
      ways.push({ cost: rest.cost + (stood(visits[j]) ? 1000 : 0), pairs: rest.pairs });
    }
    if (i < sets.length) {
      const rest = best(i + 1, j);
      ways.push({ cost: rest.cost + 1000, pairs: [undefined, ...rest.pairs] });
    }
    const way = ways.reduce((a, b) => (b.cost < a.cost ? b : a));
    memo.set(key, way);
    return way;
  };
  return best(0, 0).pairs;
}

// What goes into the file

/**
 * The grid sits under the session that decided it, and its number is all there is to go by. At a
 * sprint weekend there are two: until 2024 the main qualifying had the lower number, since then
 * the higher one.
 */
function gridOf(session, type, rows) {
  const keys = [...new Set(rows.map((r) => r.session_key))].sort((a, b) => a - b);
  let key = (type === 'R') === (session.year <= 2024) ? keys[0] : keys.at(-1);
  // The grid of the sprint can be missing (Interlagos 2025); the other one was decided after it.
  if (type === 'S' && keys.length === 1 && key > session.session_key) key = null;
  return new Map(rows.filter((r) => r.session_key === key).map((r) => [r.driver_number, r.position]));
}

const POINTS = { R: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1], S: [8, 7, 6, 5, 4, 3, 2, 1] };

/**
 * The points of a result can be too few: none for the second in Jeddah 2023, and in Austin 2023 the
 * cars behind the two that were disqualified moved up without theirs. A race cut short gives fewer
 * points to the winner too, and is left alone.
 */
function repairPoints(cars, type, year) {
  const placed = cars.filter((c) => c.pos && c.pos <= POINTS[type].length);
  const due = (c) => POINTS[type][c.pos - 1];
  const sum = (value) => placed.reduce((total, c) => total + value(c), 0);
  if (!placed.length || (placed[0].points ?? 0) < due(placed[0]) || sum((c) => c.points ?? 0) >= sum(due)) return;
  // Until 2024 the fastest lap was worth a point to somebody among the first ten.
  const timed = cars.filter((c) => c.status !== 'dsq' && bestLap(c)).sort((a, b) => bestLap(a).time - bestLap(b).time);
  for (const c of placed) c.points = Math.max(c.points ?? 0, due(c) + (type === 'R' && year <= 2024 && c === timed[0] ? 1 : 0));
}

/**
 * The championship before and after. The source counts the points as the cars crossed the line and
 * never corrects them; before + points of the official result is what the next race begins with.
 */
function standings(rows, field, gained) {
  const list = rows.map((r) => ({
    id: r[field], before: [r.position_start ?? null, r.points_start ?? null],
    place: r.position_current ?? 99, points: (r.points_start ?? 0) + gained(r[field]), said: r.points_current ?? null,
  }));
  if (list.some((one) => one.points !== one.said)) {
    list.sort((a, b) => b.points - a.points || a.place - b.place).forEach((one, i) => { one.place = i + 1; });
  }
  return new Map(list.map((one) => [one.id, { before: one.before, after: [one.place, one.points] }]));
}

function driverOut(car, { type, race, grid, champ }) {
  const { result } = car;
  const phases = Array.isArray(result?.duration) ? result.duration.map(known) : null;
  const column = (field) => car.laps.map((lap) => lap[field]);
  const out = {
    num: car.num, code: car.code, name: car.name, team: car.team, color: car.color,
    pos: car.pos, grid: grid.get(car.num) ?? null, points: car.points, status: car.status, done: car.done,
    time: phases ? phases.findLast((t) => t !== null) ?? null : known(result?.duration),
    gap: race ? result?.gap_to_leader ?? null : null,
  };
  if (type === 'Q' || type === 'SQ') out.q = phases ?? [null, null, null];
  return {
    ...out,
    best: bestLap(car),
    lap: {
      n: column('n'), t: column('t'), s1: column('s1'), s2: column('s2'), s3: column('s3'), v: column('v'),
      at: car.laps.map((lap) => (lap.at === null ? null : lap.at / 1000)),
      pos: car.pos_ ?? car.laps.map(() => null), gap: car.gap_ ?? car.laps.map(() => null), fl: car.fl,
    },
    stints: car.stints,
    pits: car.pits.map((p) => ({ lap: p.lap, lane: p.lane, stop: p.stop, at: tenth(p.at), kind: p.kind })),
    champ,
  };
}

function bestLap(car) {
  if (car.official) {
    const lap = car.laps.find((l) => l.t !== null && Math.abs(l.t - car.official) < 0.0015);
    return { lap: lap?.n ?? null, time: car.official };
  }
  const valid = car.laps.filter((lap, i) => lap.t !== null && !(car.fl[i] & LAP.DELETED));
  const best = valid.reduce((a, b) => (a && a.t <= b.t ? a : b), null);
  return best && { lap: best.n, time: best.t };
}

function gapsToBest(drivers, race) {
  if (race) return;
  const best = drivers.find((d) => d.pos === 1)?.time ?? null;
  for (const d of drivers) d.gap = d.time === null || best === null ? null : Math.round((d.time - best) * 1000) / 1000;
}

function teamsOut(cars, champ) {
  const teams = new Map();
  for (const car of cars) if (car.team && !teams.has(car.team)) teams.set(car.team, { name: car.team, color: car.color, champ: null });
  for (const [name, standing] of champ) if (teams.has(name)) teams.get(name).champ = standing;
  return [...teams.values()].sort((a, b) => (a.champ?.after[0] ?? 99) - (b.champ?.after[0] ?? 99));
}

function weatherOut(rows, since) {
  const column = (field) => rows.map((r) => known(r[field]));
  return {
    at: rows.map((r) => tenth(since(r.date))), air: column('air_temperature'), track: asphalt(column('track_temperature')),
    hum: column('humidity'), wind: column('wind_speed'), rain: column('rainfall'),
  };
}

/**
 * The track temperature. A lost reading is 0 or below, between two of 47 degrees. A sensor that keeps
 * jumping by 6 degrees or more from one minute to the next (São Paulo 2026: 23, 36, 23, 34) is not
 * believed at all; anywhere else, rain and clouds included, that happens three times at most.
 */
function asphalt(readings) {
  const warm = readings.map((v) => (v > 0 ? v : null));
  const there = warm.filter((v) => v !== null);
  const jumps = there.filter((v, i) => i > 0 && Math.abs(v - there[i - 1]) >= 6).length;
  return jumps < 5 ? warm : warm.map(() => null);
}

/** The feed of places comes up to this long after the line, in ms. */
const LINE = 5000;

/**
 * Places that changed hands. The feed they come from jumps to and fro, with 42 "passes" on one lap
 * when a transponder failed, so a row counts only if the order was still the new one when both
 * cars ended the lap; the others are left out. Rows that cannot be checked stay, but not as passes.
 */
function overtakesOut(rows, cars, since, flags) {
  const find = (num) => cars.find((c) => c.num === num);
  const end = (car, n) => car.ends[car.at_.get(n)] ?? null;
  const inPits = (car, n) => Boolean(car.fl[car.at_.get(n)] & (LAP.OUT | LAP.IN));
  const unknown = (by, on, n) => [end(by, n - 1), end(on, n - 1), end(by, n), end(on, n)].includes(null);
  const lasted = (by, on, n) => !unknown(by, on, n) && end(on, n - 1) < end(by, n - 1) && end(by, n) < end(on, n);

  const kept = new Map();
  rows.forEach((r, i) => {
    const at = since(r.date);
    const [by, on] = [find(r.overtaking_driver_number), find(r.overtaken_driver_number)];
    const lap = by?.laps[lapAt(by, at)]?.n ?? null;
    const event = { at: tenth(at), lap, by: r.overtaking_driver_number, on: r.overtaken_driver_number, pos: r.position, track: false };
    if (!by || !on || lap === null) return kept.set(i, event);
    // A pass on the line belongs to the lap that just ended.
    const n = [lap, at - (end(by, lap - 1) ?? -Infinity) < LINE ? lap - 1 : 0].find((m) => m > 0 && lasted(by, on, m));
    if (n) {
      const neutral = flags.some((f) => /SC|RED/.test(f.kind) && at >= f.from && at <= f.to);
      event.track = !neutral && !inPits(by, n) && !inPits(on, n);
      // Of several between the same two cars on one lap the last one decided.
      const id = `${by.num}/${on.num}/${n}`;
      kept.delete(id);
      kept.set(id, event);
    } else if (unknown(by, on, lap)) kept.set(i, event);
  });
  return [...kept.values()].sort((a, b) => a.at - b.at);
}

/** How much came from the second source: whole laps, times of laps that were there, visits to the pits. */
function whatWasFilled(lapRows, cars) {
  const laps = lapRows.filter((l) => l.filled === 'lap').length;
  const times = lapRows.filter((l) => l.filled === 'time').length;
  const pits = cars.reduce((sum, car) => sum + car.pits.filter((p) => p.filled).length, 0);
  return laps + times + pits ? { laps, times, pits } : null;
}

function whatThereIs(out, control) {
  const lap = (field) => out.drivers.some((d) => d.lap[field].some((v) => v !== null));
  const pit = (field) => out.drivers.some((d) => d.pits.some((p) => p[field] !== null));
  return Object.entries({
    laps: lap('t'), sectors: lap('s1'), trap: lap('v'), positions: lap('pos'),
    stints: out.drivers.some((d) => d.stints.some((s) => s.compound)),
    pits: pit('lane'), stops: pit('stop'),
    // With an empty list there was no flag, which is worth knowing too.
    flags: control.length > 0, messages: out.messages.length > 0, weather: out.weather.at.length > 0,
    overtakes: out.overtakes.length > 0, radio: out.radio.length > 0,
    grid: out.drivers.some((d) => d.grid !== null), champ: out.drivers.some((d) => d.champ),
  }).filter(([, there]) => there).map(([name]) => name);
}
