import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { count, fold, itemsOf, lastHeld, racesAt, search, size, twin, weekendOf } from '../../app/modules/library/model.js';

const race = (y, r, name, c) => ({ y, r, name, c, d: `${y}-06-01`, win: 'x', pole: 'x', podium: [] });
const HISTORY = {
  races: [race(1976, 1, 'Brazilian Grand Prix', 'interlagos'), race(1998, 2, 'Brazilian Grand Prix', 'interlagos'),
    race(1998, 5, 'Spanish Grand Prix', 'catalunya'), race(1998, 13, 'Belgian Grand Prix', 'spa'), race(1978, 1, 'Brazilian Grand Prix', 'jacarepagua'),
    race(2020, 5, '70th Anniversary Grand Prix', 'silverstone'), race(2020, 4, 'British Grand Prix', 'silverstone')],
  circuits: { interlagos: ['Autódromo José Carlos Pace', 'Brazil', 'São Paulo'], spa: ['Circuit de Spa-Francorchamps', 'Belgium', 'Spa'],
    jacarepagua: ['Autódromo Internacional Nelson Piquet', 'Brazil', 'Rio de Janeiro'], silverstone: ['Silverstone Circuit', 'United Kingdom', 'Silverstone'] },
};

test('search: by town without accents, by country, by the name of the race', () => {
  assert.equal(fold('São Paulo'), 'sao paulo');
  assert.deepEqual(search(HISTORY, 'sao pa').tracks.map((row) => row.id), ['interlagos']);
  assert.deepEqual(search(HISTORY, 'brazil').tracks.map((row) => [row.id, row.races.length]), [['interlagos', 2], ['jacarepagua', 1]]);
  const [name] = search(HISTORY, 'brazilian').names;
  assert.deepEqual([name.name, name.from, name.to, name.races.length], ['Brazilian Grand Prix', 1976, 1998, 3]);
  assert.equal(search(HISTORY, '  '), null);
  assert.deepEqual(search(HISTORY, 'nowhere'), { tracks: [], names: [], races: [], year: null });
});

test('search: a year among the words finds the race itself', () => {
  assert.deepEqual(search(HISTORY, 'spa 1998').races.map((row) => row.r), [13, 5], 'Spa comes before Spanish');
  assert.equal(search(HISTORY, '1998').year, 1998);
});

test('track: newest first', () => {
  assert.deepEqual(racesAt(HISTORY, 'interlagos').map((row) => row.y), [1998, 1976]);
  assert.deepEqual(racesAt(HISTORY, 'silverstone').map((row) => row.r), [5, 4]);
});

const meeting = (id, circuit, name, round, keys) => ({ meeting: id, circuit, name, round, date: `2025-0${id}-02`,
  sessions: Object.entries(keys).map(([type, key]) => ({ key, type, start: `2025-0${id}-02T10:00:00Z` })) });
const LIST = [
  meeting(1, 63, 'Pre-Season Testing', null, { T: '1' }), meeting(2, 63, 'Bahrain Grand Prix', 1, { FP1: '20', Q: '21', R: '22' }),
  meeting(3, 2, '70th Anniversary Grand Prix', 2, { R: '31' }), meeting(4, 2, 'British Grand Prix', 3, { R: '41' }),
];

test('weekend: by session, by track, and testing is not taken for the race', () => {
  assert.equal(weekendOf(LIST, { s: '21' }).round, 1);
  assert.equal(weekendOf(LIST, { track: 'bahrain' }).round, 1);
  assert.equal(weekendOf(LIST, {}), null);
  assert.equal(weekendOf(LIST, { gp: 'British Grand Prix' }).round, 3);
  assert.equal(lastHeld(LIST, Date.parse('2025-03-10')).round, 2);
});

test('the same session in another year: same track, and the same name when there were two', () => {
  assert.equal(twin(LIST, { circuit: 'bahrain', name: 'Sakhir Grand Prix' }, 'Q').key, '21');
  assert.equal(twin(LIST, { circuit: 2, name: 'British Grand Prix' }, 'R').key, '41');
  assert.equal(twin(LIST, { circuit: 2, name: 'British Grand Prix' }, 'FP2'), null);
});

test('items for the list of loads', () => {
  assert.deepEqual(itemsOf(2025, LIST[1], (session) => session.type !== 'R').map((item) => [item.key, item.meeting, item.year]), [['20', 2, 2025], ['21', 2, 2025]]);
});

test('words: Romanian counts, sizes', () => {
  const words = { en: ['session', 'sessions'], ro: ['sesiune', 'sesiuni'] };
  assert.deepEqual([1, 2, 19, 20, 101, 119, 120].map((n) => count('ro', n, words)),
    ['1 sesiune', '2 sesiuni', '19 sesiuni', '20 de sesiuni', '101 sesiuni', '119 sesiuni', '120 de sesiuni']);
  assert.equal(count('en', 20, words), '20 sessions');
  assert.deepEqual([0, 300, 46937, 9400000].map(size), ['0 KB', '1 KB', '47 KB', '9.4 MB']);
});

// ---- data/history.json ------------------------------------------------------------------------

test('history: races per year, titles and records that are common knowledge', async () => {
  const history = JSON.parse(await readFile(new URL('../../data/history.json', import.meta.url), 'utf8'));
  const inYear = (y) => history.races.filter((row) => row.y === y).length;
  assert.deepEqual([1950, 1976, 1988, 2004, 2020, 2021, 2023, 2024, 2025].map(inYear), [7, 16, 16, 18, 17, 22, 22, 24, 24]);
  // "mclaren" is a team and also Bruce, so each id is looked up in its own list.
  const title = (y) => [history.drivers[history.champions[y].driver], history.teams[history.champions[y].team] ?? null];
  assert.deepEqual(title(1950), ['Nino Farina', null]);
  assert.deepEqual(title(1976), ['James Hunt', 'Ferrari']);
  assert.deepEqual(title(1988), ['Ayrton Senna', 'McLaren']);
  assert.deepEqual(title(2008), ['Lewis Hamilton', 'Ferrari']);
  assert.deepEqual(title(2021), ['Max Verstappen', 'Mercedes']);
  const wins = (id) => history.races.filter((row) => row.win === id || row.shared === id).length;
  assert.deepEqual(['fangio', 'moss', 'clark', 'senna', 'prost', 'michael_schumacher'].map(wins), [24, 16, 25, 41, 51, 91]);
  const poles = (id) => history.races.filter((row) => row.pole === id).length;
  assert.deepEqual(['fangio', 'moss', 'clark', 'senna', 'michael_schumacher', 'kevin_magnussen'].map(poles), [29, 16, 33, 65, 68, 1]);
  for (const row of history.races) {
    assert.ok(row.win && row.podium.length >= 3, `${row.y}-${row.r} has a podium`);
    assert.ok(history.circuits[row.c]?.length === 3 && history.drivers[row.win] && history.teams[row.team], `${row.y}-${row.r} has names`);
  }
});
