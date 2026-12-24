// Finding sessions and laps, and what to fall back to when a link asks for one that is gone.
import { makeLap } from './lap.js';

/** Circuits that have laps, by name. Sessions of each are newest first. */
export function circuitList(index) {
  const list = Object.entries(index.circuits || {}).map(([key, circuit]) => ({
    key,
    name: circuit.name,
    country: circuit.country,
    sessions: (index.sessions || [])
      .filter((session) => String(session.circuit) === key)
      .sort((p, q) => q.year - p.year),
  }));
  return list.filter((circuit) => circuit.sessions.length).sort((p, q) => p.name.localeCompare(q.name));
}

/** The circuit of the newest session that can be compared with another year. */
export function defaultCircuit(index) {
  const list = circuitList(index);
  const newest = [...(index.sessions || [])].sort((p, q) => String(q.date).localeCompare(String(p.date)));
  const inOrder = newest.map((session) => list.find((circuit) => circuit.key === String(session.circuit))).filter(Boolean);
  return inOrder.find((circuit) => circuit.sessions.length > 1) || inOrder[0] || null;
}

export const lapRef = (lap) => `${lap.year}-${lap.driver}`;

export function parseLapRef(text) {
  const match = /^(\d{4})-(\d{1,3})$/.exec(text || '');
  return match ? { year: Number(match[1]), driver: Number(match[2]) } : null;
}

/** By default lap A is a year older than lap B: last season's pole against this one's. */
export function pickSessions(circuit, refA, refB) {
  const of = (ref) => circuit.sessions.find((session) => session.year === ref?.year);
  const b = of(refB) || circuit.sessions[0];
  const a = of(refA) || circuit.sessions.find((session) => session.year < b.year) || b;
  return { a, b };
}

/** Laps of a session file that can be drawn, best position first. */
export function lapsOf(session) {
  return (session.laps || [])
    .filter((lap) => lap.t?.length > 1 && lap.s?.length > 1 && lap.v?.length > 1)
    .map((lap) => makeLap(lap, session))
    .sort((p, q) => (p.pos ?? 99) - (q.pos ?? 99) || p.time - q.time);
}

/** The lap a link asks for, else the best one that is not `taken`. */
export function pickLap(laps, ref, taken = null) {
  return laps.find((lap) => lap.driver === ref?.driver)
    || laps.find((lap) => lap !== taken)
    || laps[0] || null;
}

/** Numbers change hands (the champion wears 1), the three letters do not. */
export const sameDriver = (laps, lap) => laps.find((other) => other.code === lap?.code) || null;

export const teamMate = (laps, lap) =>
  laps.find((other) => other.team === lap?.team && other.driver !== lap?.driver) || null;

/** The tyres of a lap from the stints of a driver: { compound, age }, null when unknown. */
export function tyreOf(driver, n) {
  const stint = (driver.stints || []).find(({ from, to }) => from <= n && n <= (to ?? n));
  return { compound: stint?.compound ?? null, age: stint?.age == null ? null : stint.age + n - stint.from };
}

/**
 * Short names that stay different when the driver or the year is the same. `type` is the kind
 * of session (Q, R, FP1), for laps that carry it.
 */
export function lapNames(a, b) {
  const year = (lap) => ` ’${String(lap.year).slice(-2)}`;
  if (a.year !== b.year) return [a.code + year(a), b.code + year(b)];
  if (a.code !== b.code) return [a.code, b.code];
  if (a.type !== b.type) return [`${a.code} ${a.type}`, `${b.code} ${b.type}`];
  if (a.type && a.lap !== b.lap) return [`${a.code} L${a.lap}`, `${b.code} L${b.lap}`];
  return [`${a.code} A`, `${b.code} B`];
}
