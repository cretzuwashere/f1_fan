// The page of facts without its drawing: what an address asks for, the deck, the pairs of sessions.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bundled, lights, makeDeck, meetingIn, newestRace, otherYears, partner, readMode, sessionIn, shareOut, twiceDrawn,
} from '../../app/modules/facts/model.js';

const fact = (id, weight, draw = null) => ({ id, weight, draw });
const session = (key, type, start, own = true) => ({ key, type, start, bundled: own });
const meeting = (name, circuit, round, date, ...sessions) => ({ name, circuit, round, date, sessions });

// 39 is Monza, 46 Suzuka.
const CALENDAR = {
  years: {
    2024: [
      meeting('Testing', 39, null, '2024-02-20', session('1', 'T', '2024-02-20')),
      meeting('Japanese Grand Prix', 46, 4, '2024-04-07', session('2', 'Q', '2024-04-06'), session('3', 'R', '2024-04-07')),
      meeting('Italian Grand Prix', 39, 16, '2024-09-01', session('4', 'Q', '2024-08-31'), session('5', 'R', '2024-09-01')),
    ],
    2025: [
      meeting('Italian Grand Prix', 39, 16, '2025-09-07', session('6', 'Q', '2025-09-06'), session('7', 'R', '2025-09-07')),
      meeting('Tuscan Grand Prix', 39, 17, '2025-09-14', session('8', 'R', '2025-09-14')),
      meeting('Japanese Grand Prix', 46, 18, '2025-10-07', session('9', 'S', '2025-10-06'), session('10', 'R', '2025-10-07', false)),
    ],
  },
};
const HISTORY = { races: [
  { y: 2020, r: 8, c: 'monza', name: 'Italian Grand Prix' }, { y: 2020, r: 9, c: 'monza', name: 'Another Grand Prix' }, { y: 2021, r: 14, c: 'monza', name: 'Italian Grand Prix' },
  { y: 2021, r: 15, c: 'spa', name: 'Belgian Grand Prix' }, { y: 2024, r: 16, c: 'monza', name: 'Italian Grand Prix' },
] };
const at = (key) => bundled(CALENDAR).find((one) => one.session.key === key);

test('every address leads to one part of the page', () => {
  assert.deepEqual(readMode({}), { mode: 'race', s: null });
  assert.deepEqual(readMode(), { mode: 'race', s: null });
  assert.deepEqual(readMode({ s: '7' }), { mode: 'race', s: '7' });
  assert.deepEqual(readMode({ a: '5', b: '7' }), { mode: 'compare', a: '5', b: '7' });
  // Half a pair is one session.
  assert.deepEqual(readMode({ b: '7' }), { mode: 'race', s: '7' });
  assert.deepEqual(readMode({ y: '1976' }), { mode: 'season', y: 1976 });
  assert.deepEqual(readMode({ c: 'monza' }), { mode: 'history', topic: 'circuit', id: 'monza' });
  assert.deepEqual(readMode({ d: 'senna' }), { mode: 'history', topic: 'driver', id: 'senna' });
  assert.deepEqual(readMode({ t: 'ferrari' }), { mode: 'history', topic: 'team', id: 'ferrari' });
  assert.deepEqual(readMode({ h: 'all' }), { mode: 'history', topic: null, id: null });
});

test('more lights are on the rarer a thing is', () => {
  assert.deepEqual([20, 39, 40, 49, 50, 61, 62, 75, 76, 100].map(lights), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
});

test('the deck starts with the strongest and shows every good fact before one comes again', () => {
  const facts = [fact('a', 90), fact('b', 70), fact('c', 50), fact('d', 45), fact('e', 25)];
  const deck = makeDeck(facts, () => 0.99);
  assert.equal(deck.lead.id, 'a');
  const seen = [deck.next(), deck.next(), deck.next()].map((one) => one.id);
  assert.deepEqual([...seen].sort(), ['b', 'c', 'd']);
  // All good ones were there: it starts again, never with the one on the page.
  const again = deck.next();
  assert.notEqual(again.id, seen.at(-1));
  assert.notEqual(again.id, 'e');
  // The stronger one has the larger share of the chances.
  assert.equal(makeDeck(facts, () => 0.4).next().id, 'b');
});

test('a deck with few good facts uses the ordinary ones too, one or none cannot be turned over', () => {
  const deck = makeDeck([fact('a', 60), fact('b', 30)], () => 0);
  assert.equal(deck.more, true);
  assert.equal(deck.next().id, 'b');
  const one = makeDeck([fact('a', 60)]);
  assert.equal(one.more, false);
  assert.equal(one.next().id, 'a');
  assert.equal(makeDeck([]).lead, null);
});

test('the same drawing is not shown twice', () => {
  const rows = [{ label: 'AAA', value: 21 }, { label: 'BBB', value: 16 }, { label: 'CCC', value: 15 }];
  const bars = (list) => ({ type: 'bars', rows: list, note: { en: 'laps led' } });
  const facts = [fact('x', 80, bars([...rows, { label: 'DDD', value: 1 }])), fact('y', 60, bars(rows)), fact('z', 50, bars(rows.slice(1))), fact('n', 40),
    fact('p', 35, { type: 'places', n: 20, from: 9, to: 1 }), fact('q', 30, { type: 'places', n: 20, from: 8, to: 1 })];
  assert.deepEqual([...twiceDrawn(facts)].map((one) => one.id), ['y']);
});

test('the newest race that came with the app is the first page', () => {
  assert.equal(newestRace(CALENDAR).session.key, '8');
  assert.equal(newestRace({ years: {} }), null);
  assert.equal(newestRace(null), null);
});

test('the same race in other years: newest first, the same name before another one, back to 1950', () => {
  const years = otherYears({ calendar: CALENDAR, history: HISTORY, place: at('5') });
  assert.deepEqual(years.map(({ year, key }) => [year, key]), [[2025, '7'], [2021, 'h2021-14'], [2020, 'h2020-8']]);
  assert.equal(partner(years, 2024).year, 2021);
  assert.equal(partner(years, 2019).year, 2020);
  assert.equal(partner([], 2024), null);
  // Only races are known before 2023, and only the same kind of session is meant.
  assert.deepEqual(otherYears({ calendar: CALENDAR, history: HISTORY, place: at('4') }).map(({ key }) => key), ['6']);
  assert.deepEqual(otherYears({ calendar: CALENDAR, history: null, place: at('9') }), []);
});

test('in another year the same Grand Prix is chosen, else the same track, else the last one', () => {
  const [, japan, italy] = CALENDAR.years[2024];
  assert.equal(meetingIn(CALENDAR.years[2025], japan).round, 18);
  assert.equal(meetingIn(CALENDAR.years[2025], { ...italy, name: 'Gran Premio' }).round, 16);
  assert.equal(meetingIn(CALENDAR.years[2025], { name: 'Dutch Grand Prix', circuit: 55 }).round, 18);
  assert.equal(meetingIn([], japan), null);
  assert.equal(sessionIn(japan, 'Q').key, '2');
  assert.equal(sessionIn(japan, 'S').key, '3');
  assert.equal(sessionIn(CALENDAR.years[2024][0], 'R').key, '1');
  assert.equal(sessionIn(null, 'R'), null);
});

test('cards go to the shortest column', () => {
  assert.deepEqual(shareOut([100, 50, 60, 20, 10], 3), [0, 1, 2, 1, 2]);
  assert.deepEqual(shareOut([10, 10], 1), [0, 0]);
});
