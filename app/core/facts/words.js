// Words and numbers for the sentences, in English and Romanian at once.
// Numbers keep the point in both languages, as on timing screens.

/** A text in both languages. */
export const say = (en, ro) => ({ en, ro });

const NB = '\u00a0';

/** 5930 -> "5 930": a comma or a point would mean something else in the other language. */
export const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, NB);

/** Romanian puts "de" between a whole number and its noun from 20 on, but not after 101 to 119. */
export function de(n) {
  const rest = Math.abs(n) % 100;
  return Number.isInteger(n) && n !== 0 && (rest === 0 || rest >= 20) ? ' de ' : ' ';
}

/** A noun with its number: LAPS(1).ro is "un tur", LAPS(2).ro "2 tururi", LAPS(20).ro "20 de tururi". */
const noun = (en1, en, ro1, ro) => (n) => say(n === 1 ? en1 : `${num(n)} ${en}`, n === 1 ? ro1 : `${num(n)}${de(n)}${ro}`);

export const LAPS = noun('one lap', 'laps', 'un tur', 'tururi');
export const CARS = noun('one car', 'cars', 'o mașină', 'mașini');
export const DRIVERS = noun('one driver', 'drivers', 'un pilot', 'piloți');
export const PLACES = noun('one place', 'places', 'un loc', 'locuri');
export const PASSES = noun('one pass', 'passes', 'o depășire', 'depășiri');
/** "twice", "de două ori"; "4 times", "de 4 ori"; "de 20 de ori". */
export const TIMES = (n) => say(n === 1 ? 'once' : n === 2 ? 'twice' : `${num(n)} times`, n === 1 ? 'o dată' : n === 2 ? 'de două ori' : `de ${num(n)}${de(n)}ori`);
export const RACES = noun('one race', 'races', 'o cursă', 'curse');
export const SPRINTS = noun('one sprint', 'sprints', 'un sprint', 'sprinturi');
export const GPS = noun('one Grand Prix', 'Grands Prix', 'un Mare Premiu', 'Mari Premii');
export const WINS = noun('one win', 'wins', 'o victorie', 'victorii');
export const POLES = noun('one pole', 'poles', 'un pole', 'pole-uri');
export const PODIUMS = noun('one podium', 'podiums', 'un podium', 'podiumuri');
export const POINTS = noun('one point', 'points', 'un punct', 'puncte');
export const YEARS = noun('one year', 'years', 'un an', 'ani');
export const DAYS = noun('one day', 'days', 'o zi', 'zile');
export const SEASONS = noun('one season', 'seasons', 'un sezon', 'sezoane');
export const STOPS = noun('one tyre change', 'tyre changes', 'un schimb de pneuri', 'schimburi de pneuri');
export const MINUTES = noun('one minute', 'minutes', 'un minut', 'minute');
export const MESSAGES = noun('one message', 'messages', 'un mesaj', 'mesaje');
export const TEAMS = noun('one team', 'teams', 'o echipă', 'echipe');
export const TRACKS = noun('one track', 'tracks', 'un circuit', 'circuite');
export const METRES = (n) => `${num(Math.round(n))}${NB}m`;
export const KM = (n) => `${num(Math.round(n))}${NB}km`;
export const SECONDS = (value, digits = 3) => `${value.toFixed(digits)}${NB}s`;
export const KMH = (value) => `${Math.round(value)}${NB}km/h`;
export const DEGREES = (value, digits = 1) => `${value.toFixed(digits)}${NB}°C`;
export const PERCENT = (share) => `${Math.round(share * 100)}%`;

/** 4874.2 -> "1 h 21 min 14 s", 108 -> "1 min 48 s", 41.3 -> "41 s". */
export function duration(seconds) {
  const all = Math.round(seconds);
  const [h, m, s] = [Math.floor(all / 3600), Math.floor((all % 3600) / 60), all % 60];
  return [h && `${h}${NB}h`, m && `${m}${NB}min`, (s || !all) && `${s}${NB}s`].filter(Boolean).join(' ');
}

const TAIL = { 1: 'st', 2: 'nd', 3: 'rd' };
export const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : TAIL[n % 10] ?? 'th'}`;
/** Feminine, as in "a 12-a victorie"; the first one has a word of its own. */
export const nthRo = (n) => (n === 1 ? 'prima' : `a ${n}-a`);

const join = (list, and) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${and} ${list.at(-1)}`);
/** Names in a row: "A, B and C", "A, B și C". */
export const names = (list) => say(join(list, 'and'), join(list, 'și'));
/** Up to three names, or how many there are: "A and B", "4 drivers". */
export const few = (list, count = DRIVERS) => (list.length > 3 ? count(list.length) : names(list));

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_RO = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
/** "2026-09-06" -> "6 September 2026", "6 septembrie 2026"; without the year when `year` is false. */
export function day(date, year = true) {
  const [y, m, d] = date.split('-').map(Number);
  const tail = year ? ` ${y}` : '';
  return say(`${d} ${MONTHS_EN[m - 1]}${tail}`, `${d} ${MONTHS_RO[m - 1]}${tail}`);
}

export const TYRE = { SOFT: 'soft', MEDIUM: 'medium', HARD: 'hard', INTERMEDIATE: 'intermediate', WET: 'wet' };
const TYRE_RO = { ...TYRE, INTERMEDIATE: 'intermediare', WET: 'de ploaie' };
/** "hards", "pneuri hard". */
export const tyres = (compound) => say(
  compound === 'WET' ? 'full wets' : `${TYRE[compound]}s`,
  `pneuri ${TYRE_RO[compound]}`,
);
export const tyreWord = (compound) => say(TYRE[compound], TYRE_RO[compound]);

/** First letter as a capital, for sentences that begin with a name of a thing. */
export const capital = (text) => text[0].toUpperCase() + text.slice(1);
/** Both languages of a text changed in the same way. */
export const each = (text, change) => say(change(text.en), change(text.ro));
