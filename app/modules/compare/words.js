// The words for the two sides: "2025", "Monza 2024", "sprint", and "in 2025", "la Monza în 2024".
import { put } from '../../core/format.js';

const TYPES = {
  en: { R: 'race', S: 'sprint', Q: 'qualifying', SQ: 'sprint qualifying', T: 'testing' },
  ro: { R: 'cursă', S: 'sprint', Q: 'calificări', SQ: 'calificări de sprint', T: 'teste' },
};
// "în cursa de la Monza": the form with the article, before something that follows.
const WITH = { R: 'cursa', S: 'sprintul', Q: 'calificările', SQ: 'calificările de sprint', T: 'testele' };

export const day = (lang, date) => new Date(date)
  .toLocaleDateString(lang === 'ro' ? 'ro-RO' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** 1 tur, 2 tururi, 20 de tururi: `{n}` and `{de}` are filled in. `words` is { en: [one, many], ro: [one, many] }. */
export function plural(lang, n, words) {
  const [one, many] = words[lang] || words.en;
  const rest = n % 100;
  return put(n === 1 ? one : many, { n, de: n !== 0 && (rest === 0 || rest >= 20) ? 'de ' : '' });
}

/**
 * How the two sessions are called, as short as they can be told apart. Takes { year, type, name,
 * date, place } twice; gives { names: { a, b }, where: { a, b } }.
 */
export function sideWords(lang, a, b) {
  const place = a.place !== b.place;
  const type = a.type !== b.type;
  const year = a.year !== b.year;
  // Two races on one track in one year, or two days of testing.
  const title = !place && !type && !year && a.name !== b.name;
  const date = !place && !type && !year && !title;
  const kind = (one) => TYPES[lang][one.type] || one.type;

  const name = (one) => {
    if (title) return one.name;
    if (date) return `${kind(one)}, ${day(lang, one.date)}`;
    return [place && one.place, type && kind(one), year && one.year].filter(Boolean).join(' ');
  };
  const where = (one) => {
    if (title) return lang === 'ro' ? `la ${one.name}` : `at the ${one.name}`;
    if (date) return lang === 'ro' ? `pe ${day(lang, one.date)}` : `on ${day(lang, one.date)}`;
    if (lang !== 'ro') {
      const the = ['R', 'S'].includes(one.type) ? 'the ' : '';
      return [type && `in ${the}${kind(one)}`, place && `at ${one.place}`, year && `in ${one.year}`].filter(Boolean).join(' ');
    }
    const prefix = one.type === 'T' ? 'la' : 'în';
    if (!type) return [place && `la ${one.place}`, year && `în ${one.year}`].filter(Boolean).join(' ');
    if (!place && !year) return `${prefix} ${kind(one)}`;
    return [`${prefix} ${WITH[one.type] || one.type}`, place && `de la ${one.place}`, year && `din ${one.year}`].filter(Boolean).join(' ');
  };
  return { names: { a: name(a), b: name(b) }, where: { a: where(a), b: where(b) } };
}

/** Two drivers: "VER", "NOR", or "VER ’25", "VER ’26", or "VER sprint", "VER cursă". */
export function driverWords(lang, a, b, codes) {
  if (codes.a !== codes.b && a.key === b.key) return { a: codes.a, b: codes.b };
  const one = (session, code) => {
    if (a.year !== b.year) return `${code} ’${String(session.year).slice(-2)}`;
    if (a.place !== b.place) return `${code} ${session.place}`;
    if (a.type !== b.type) return `${code} ${TYPES[lang][session.type] || session.type}`;
    return codes.a === codes.b ? `${code} ${day(lang, session.date)}` : code;
  };
  return { a: one(a, codes.a), b: one(b, codes.b) };
}
