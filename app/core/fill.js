// What OpenF1 lost and Jolpica has: laps, lap times and the time in the pit lane. Pure.
// Where both have a value they agree: laps to the thousandth, except that lap 1 is a few tenths
// longer in OpenF1, and the pit lane to a tenth. A lap time that does not agree belongs to another
// lap, or to two laps in one; only such a time is replaced.
import { seconds } from './jolpica.js';

/** Lap 1 differs by 0.2 to 0.8 s, all others by nothing. */
const agrees = (n, one, other) => Math.abs(one - other) < (n === 1 ? 1 : 0.0015);
/** Jolpica cuts the second a car entered the pit lane, about this long before the entry in OpenF1. */
const ENTRY = 1000;
const DAY = 86400000;

const moment = (date) => (date ? Date.parse(date.replace(/(\.\d{3})\d+/, '$1')) : null);
const middle = (values) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? null;

/**
 * The rows of a weekend with the holes of one race filled. `tables` are those of Jolpica by name:
 * `results` always, and any of `laps`, `laps/1` (only this lap) and `pitstops`.
 */
export function fillRows(rows, session, tables) {
  const mine = (row) => row.session_key === session.session_key;
  const number = new Map(tables.results.map((row) => [row.Driver.driverId, Number(row.number)]));
  const visits = (tables.pitstops ?? []).map((stop) => ({
    session_key: session.session_key, driver_number: number.get(stop.driverId), lap_number: Number(stop.lap),
    lane_duration: seconds(stop.duration), date: entryOf(stop.time, session),
  }));
  const times = new Map();
  for (const name of Object.keys(tables).filter((one) => /^laps\b/.test(one))) {
    for (const lap of tables[name]) {
      for (const row of lap.Timings) {
        const num = number.get(row.driverId);
        if (!times.has(num)) times.set(num, new Map());
        if (seconds(row.time) !== null) times.get(num).set(Number(lap.number), seconds(row.time));
      }
    }
  }
  const laps = rows.laps.filter(mine);
  return {
    ...rows,
    laps: [...rows.laps.filter((row) => !mine(row)), ...fillLaps(laps, times, { whole: Boolean(tables.laps), visits, session })],
    lanes: visits.filter((visit) => visit.lane_duration !== null),
  };
}

function fillLaps(laps, times, { whole, visits, session }) {
  const id = (num, n) => `${num}/${n}`;
  const taken = new Set(laps.map((row) => id(row.driver_number, row.lap_number)));
  const outs = new Set(visits.map((visit) => id(visit.driver_number, visit.lap_number + 1)));

  const out = laps.map((row) => {
    const own = times.get(row.driver_number);
    const right = own?.get(row.lap_number);
    if (right === undefined) return row;
    const told = { ...row, lap_duration: right, filled: 'time' };
    if (row.lap_duration === null) return told;
    if (agrees(row.lap_number, row.lap_duration, right)) return row;
    // Next to a hole a row can have the wrong number: lap 1 of Miami 2025 is lap 24 or 25.
    const same = [...own].filter(([n, t]) => agrees(n, t, row.lap_duration) && !taken.has(id(row.driver_number, n)));
    // Zandvoort 2026: lap 3 of Lindblad holds lap 4 as well.
    if (same.length !== 1) return told;
    const [n] = same[0];
    taken.delete(id(row.driver_number, row.lap_number));
    taken.add(id(row.driver_number, n));
    return { ...row, lap_number: n, date_start: null, is_pit_out_lap: row.is_pit_out_lap || outs.has(id(row.driver_number, n)) };
  });
  if (!whole) return out;

  // All times of a car add up to its race time, so with one start for everybody each lap has a start too.
  const before = (num, n) => {
    let sum = 0;
    for (let k = 1; k < n; k++) sum += times.get(num)?.get(k) ?? NaN;
    return sum * 1000;
  };
  const start = middle(out.filter((row) => row.lap_number > 1 && row.date_start)
    .map((row) => moment(row.date_start) - before(row.driver_number, row.lap_number)).filter((ms) => !Number.isNaN(ms)));
  const began = (num, n) => {
    const ms = start === null ? NaN : start + before(num, n);
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  };
  const all = out.map((row) => (row.date_start === null ? { ...row, date_start: began(row.driver_number, row.lap_number) } : row));
  for (const [num, own] of times) {
    for (const [n, t] of own) {
      if (taken.has(id(num, n))) continue;
      all.push({
        session_key: session.session_key, driver_number: num, lap_number: n, date_start: began(num, n), lap_duration: t,
        duration_sector_1: null, duration_sector_2: null, duration_sector_3: null, st_speed: null, segments_sector_3: [],
        is_pit_out_lap: outs.has(id(num, n)), filled: 'lap',
      });
    }
  }
  return all;
}

/** The moment of "18:18:56" at the track; a race can run past midnight. */
function entryOf(time, session) {
  const [h, m, s] = (time ?? '').split(':').map(Number);
  if (!Number.isFinite(h + m + s)) return null;
  const [, sign, hours, minutes] = /^(-?)(\d+):(\d+)/.exec(session.gmt_offset ?? '') ?? [0, '', 0, 0];
  const offset = (hours * 60 + +minutes) * 60000 * (sign ? -1 : 1);
  const start = moment(session.date_start);
  const clock = (h * 3600 + m * 60 + s) * 1000 - offset;
  return new Date(clock + Math.round((start - clock) / DAY) * DAY + ENTRY).toISOString();
}
