import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  SPRINTS, SYSTEMS, character, closer, count, historySeason, isOver, leftAfter, longestRun, missingRows, mostFrom, officialEntries,
  officialPoints, outSince, parsePoints, plotOf, recount, sameTeam, scheduleOf, teamMates, teamTallies, titleFight, winnersOf, winnersThroughYears,
} from '../../app/modules/season/model.js';

// ---- A small season: three Grands Prix and a sprint, four drivers in two teams ------------------

const points = { race: [10, 6, 4, 3], sprint: [3, 2, 1], fastest: 0 };
const rounds = [['R', 1], ['S', 2], ['R', 2], ['R', 3]].map(([type, round]) => ({
  key: `${type}${round}`, type, round, name: `Race ${round}`, fastest: 'AAA', winner: null, pole: null, podium: [], margin: 1,
}));
function driver(code, team, finishes, over = {}) {
  return {
    code, name: code, team, color: '#ffffff', finishes, grids: finishes.map((n) => n ?? 4), teams: finishes.map(() => team),
    status: finishes.map((n) => (n ? 'finished' : 'dnf')), quali: finishes.map(() => null), q: finishes.map(() => null), after: finishes.map(() => 0), wins: 0, ...over,
  };
}
const small = (over = {}) => ({
  year: 2025, rounds, teams: [{ name: 'Red', color: '#ff0000', after: [] }, { name: 'Blue', color: '#0000ff', after: [] }],
  drivers: [driver('AAA', 'Red', [1, 2, 2, null]), driver('BBB', 'Red', [2, 1, 3, 1]), driver('CCC', 'Blue', [3, 3, 1, 2]), driver('DDD', 'Blue', [4, 4, 4, 3])],
  ...over,
});
const count3 = (season, options, schedule = scheduleOf(season), own = points) => recount(season, schedule, own, options);

test('other points: sums, order, and what was left after each round', () => {
  const { entries, fight, left } = count3(small());
  assert.deepEqual(entries.map((e) => [e.id, e.after]), [['BBB', [6, 9, 13, 23]], ['CCC', [4, 5, 15, 21]], ['AAA', [10, 12, 18, 18]], ['DDD', [3, 3, 6, 10]]]);
  assert.deepEqual(left.map((l) => [l.points, l.races]), [[23, 2], [20, 2], [10, 1], [0, 0]]);
  assert.deepEqual(fight.steps.map((s) => s.leader), ['AAA', 'AAA', 'AAA', 'BBB']);
  assert.equal(fight.decided, 3);
  assert.equal(outSince(fight, 'DDD'), 2);
});

test('the plot of the title: leaders, changes, and the deepest the champion was behind', () => {
  const { entries, fight } = count3(small());
  assert.deepEqual(plotOf(fight, entries), {
    who: 'BBB', final: 2, second: 'CCC', leaders: ['AAA', 'BBB'], changes: 1, behind: { points: 5, at: 2, leader: 'AAA' },
  });
});

test('teams: both cars count, in the team of that day', () => {
  const season = small();
  season.drivers[0].teams = ['Red', 'Blue', 'Blue', 'Blue'];
  season.drivers[0].team = 'Blue';
  const { entries } = count3(season, { teams: true });
  assert.deepEqual(entries.map((e) => [e.id, e.after.at(-1)]), [['Blue', 4 + 3 + 1 + 0 + 2 + 10 + 3 + 6 + 4 + 6], ['Red', 10 + 6 + 3 + 4 + 10]].sort((a, b) => b[1] - a[1]));
  assert.equal(mostFrom('R', points, true), 16);
  assert.equal(mostFrom('S', points, true), 5);
});

test('leaving out a race or a driver: the others move up', () => {
  const { entries, left } = count3(small(), { skip: new Set([3]) });
  assert.equal(entries[0].id, 'AAA');
  assert.equal(left[2].points, 0);
  const without = count3(small(), { without: new Set(['BBB']) });
  assert.deepEqual(without.entries.map((e) => [e.id, e.after.at(-1)]), [['CCC', 6 + 2 + 10 + 10], ['AAA', 10 + 3 + 6], ['DDD', 4 + 1 + 4 + 6]]);
});

test('double points in the last race, and one for the fastest lap only in the top ten', () => {
  const season = small();
  const { entries, left } = count3(season, {}, scheduleOf(season), { ...points, double: true });
  assert.equal(entries.find((e) => e.id === 'BBB').after.at(-1), 33);
  assert.equal(left[2].points, 20);
  // AAA had the fastest lap in all three Grands Prix, but did not finish the last one.
  const extra = count3(season, {}, scheduleOf(season), { ...points, fastest: 1 });
  assert.equal(extra.entries.find((e) => e.id === 'AAA').after.at(-1), 20);
});

test('only the best results count: who can still win is worked out for each driver', () => {
  const { entries } = count3(small(), { best: 2 });
  const bbb = entries.find((e) => e.id === 'BBB');
  assert.deepEqual(bbb.after, [6, 9, 13, 19]); // races 6, 4, 10, and the sprint on top
  assert.equal(bbb.most[2], 19); // 6 of 4 and 6 stays, a win replaces the 4
});

test('level on points: more wins decide, and an open title is open', () => {
  const rows = [{ type: 'R' }, { type: 'R' }];
  const entry = (id, after, places, most = after) => ({ id, after, most, places });
  const level = titleFight([entry('A', [6, 10], [[2], [3]]), entry('B', [0, 10], [[], [1]], [10, 10])], rows, [{ points: 10, races: 1 }, { points: 0, races: 0 }]);
  assert.equal(level.steps[1].leader, 'B');
  assert.equal(level.decided, 1);
  // The rival can only draw level: with the win he would have the better places, so the title is open.
  const open = titleFight([entry('A', [10], [[2]]), entry('B', [0], [[]], [10])], [rows[0]], [{ points: 10, races: 1 }]);
  assert.equal(open.decided, null);
  // Here the leader has two wins already, so drawing level is not enough.
  const shut = titleFight([entry('A', [10], [[1, 1]]), entry('B', [0], [[]], [10])], [rows[0]], [{ points: 10, races: 1 }]);
  assert.equal(shut.champion, 'A');
});

test('the calendar tells which rounds are missing and which are still to come', () => {
  const meeting = (round, ...types) => ({ round, name: `Race ${round}`, place: `Town ${round}`, sessions: types.map((type) => ({ key: `${type}${round}`, type, start: `2025-0${round}-0${type === 'S' ? 1 : 2}T12:00:00Z` })) });
  const calendar = [{ round: null, name: 'Testing', sessions: [{ key: 'T', type: 'T', start: '2025-01-01T00:00:00Z' }] }, meeting(1, 'Q', 'R'), meeting(2, 'S', 'R'), meeting(3, 'R'), meeting(4, 'S', 'R')];
  const season = small({ rounds: [rounds[0], rounds[2]] });
  const schedule = scheduleOf(season, calendar);
  assert.deepEqual(schedule.map((r) => [r.key, r.at, r.held]), [['R1', 0, true], ['S2', null, true], ['R2', 1, true], ['R3', null, false], ['S4', null, false], ['R4', null, false]]);
  assert.deepEqual(missingRows(schedule).map((r) => r.key), ['S2']);
  assert.equal(isOver(schedule), false);
  assert.deepEqual(leftAfter(season, schedule, points).map((l) => l.points), [36, 23]);
  // A calendar that does not know the races of the file is not used.
  assert.deepEqual(scheduleOf(season, [meeting(9, 'R')]).map((r) => r.at), [0, 1]);
  assert.ok(isOver(scheduleOf(season, null)));
});

test('points from the address', () => {
  assert.deepEqual(parsePoints('10-6-4'), [10, 6, 4]);
  assert.deepEqual(parsePoints(' 12, 9 7;5 '), [12, 9, 7, 5]);
  for (const wrong of ['', 'abc', '1-2-3', '0', '10--x', '-', null]) assert.equal(parsePoints(wrong), null, String(wrong));
});

test('team mates: places in qualifying, both at the finish, points, and the gap in the last shared part', () => {
  const season = small();
  season.drivers[0].quali = [1, null, 5, 2];
  season.drivers[1].quali = [2, null, null, 1];
  season.drivers[0].q = [[80, 79, 78], null, [80, 79.5, null], [80, 79, 78.4]];
  season.drivers[1].q = [[81, 79.5, 78.2], null, [null, null, null], [80, 79, 78]];
  const red = teamMates(season)[0].pairs[0];
  assert.equal(red.races, 3);
  assert.deepEqual(red.quali, [2, 1]); // no place after a crash in Q1 is behind any place
  assert.deepEqual(red.race, [2, 0]); // the third race: only one finished
  assert.ok(Math.abs(red.gap - 0.1) < 1e-9); // -0.2 and +0.4
  // Without places in qualifying the grid decides.
  assert.deepEqual(teamMates(small())[1].pairs[0].quali, [3, 0]);
});

test('team mates: a change of driver makes a second pair, a race alone makes none', () => {
  const season = small();
  season.drivers[3].teams = ['Blue', 'Red', 'Blue', 'Blue'];
  season.drivers[3].status[2] = null;
  const pairs = teamMates(season)[1].pairs;
  assert.deepEqual(pairs.map((p) => [p.a.code, p.b.code, p.rows]), [['CCC', 'DDD', [0, 3]]]);
});

test('which season was closer', () => {
  const a = { margin: 2, early: 0, leaders: 2, winners: 4, share: 0.33, gap: 5.8 };
  const b = { margin: 101, early: 4, leaders: 2, winners: 6, share: 0.43, gap: 4.4 };
  const result = closer(a, b);
  assert.deepEqual([result.first, result.second, result.side], [3, 2, -1]);
  assert.equal(closer(a, a).side, 0);
  assert.equal(closer(a, { ...b, margin: null }).first, 2);
});

test('teams that changed their name are still the same team', () => {
  const teams = [{ name: 'AlphaTauri' }, { name: 'Alfa Romeo' }, { name: 'Ferrari' }];
  assert.equal(sameTeam(teams, 'Racing Bulls').name, 'AlphaTauri');
  assert.equal(sameTeam(teams, 'Kick Sauber').name, 'Alfa Romeo');
  assert.equal(sameTeam(teams, 'Ferrari').name, 'Ferrari');
  assert.equal(sameTeam(teams, 'Haas F1 Team'), null);
});

test('streaks', () => {
  const races = ['a', 'b', 'b', 'a', 'a', 'c'].map((win) => ({ win }));
  assert.deepEqual(longestRun(races, winnersOf), { n: 2, ids: ['b', 'a'], from: 1, to: 2 });
  assert.deepEqual(longestRun([{ win: 'a', shared: 'b' }, { win: 'b' }], winnersOf).ids, ['b']);
});

test('Romanian numbers', () => {
  const words = { en: ['race', 'races'], ro: ['cursă', 'curse'] };
  assert.deepEqual([0, 1, 2, 19, 20, 101, 120].map((n) => count('ro', n, words)), ['0 curse', '1 cursă', '2 curse', '19 curse', '20 de curse', '101 curse', '120 de curse']);
  assert.equal(count('en', 20, words), '20 races');
});

// ---- The real files, against what is known for certain -------------------------------------------

const DATA = new URL('../../data/', import.meta.url);
const read = (path) => (existsSync(new URL(path, DATA)) ? JSON.parse(readFileSync(new URL(path, DATA), 'utf8')) : null);
const calendar = read('calendar.json');
const history = read('history.json');

function load(year) {
  const season = read(`seasons/${year}.json`);
  if (!season) return null;
  const schedule = scheduleOf(season, calendar?.years[year]);
  const fightOf = (teams) => titleFight(officialEntries(season, schedule, teams), season.rounds, leftAfter(season, schedule, officialPoints(year), teams));
  return { season, schedule, whole: isOver(schedule) && !missingRows(schedule).length, drivers: fightOf(false), teams: fightOf(true) };
}
const roundOf = ({ season }, fight) => { const row = season.rounds[fight.decided]; return `${row.round}${row.type}`; };
const wins = ({ season }) => Object.fromEntries(season.drivers.filter((d) => d.wins).map((d) => [d.code, d.wins]));

// Final tables, where the titles were decided, and wins in Grands Prix, from the official results.
const FACTS = {
  2023: {
    drivers: { VER: 575, PER: 285, HAM: 234 }, teams: { 'Red Bull Racing': 860, Mercedes: 409, Ferrari: 406 },
    title: '17S', teamTitle: '16R', wins: { VER: 19, PER: 2, SAI: 1 },
  },
  2024: {
    drivers: { VER: 437, NOR: 374, LEC: 356 }, teams: { McLaren: 666, Ferrari: 652, 'Red Bull Racing': 589 },
    title: '22R', teamTitle: '24R', wins: { VER: 9, NOR: 4, LEC: 3, HAM: 2, PIA: 2, SAI: 2, RUS: 2 },
  },
  2025: {
    drivers: { NOR: 423, VER: 421, PIA: 410 }, teams: { McLaren: 833, Mercedes: 469, 'Red Bull Racing': 451 },
    title: '24R', teamTitle: '18R', wins: { VER: 8, NOR: 7, PIA: 7, RUS: 2 },
  },
};

for (const [year, facts] of Object.entries(FACTS)) {
  const one = load(Number(year));
  const skip = !one?.whole && `the season file of ${year} is not complete yet`;
  test(`${year}: final standings, title and wins`, { skip }, () => {
    assert.deepEqual(Object.fromEntries(one.season.drivers.slice(0, 3).map((d) => [d.code, d.points])), facts.drivers);
    assert.deepEqual(Object.fromEntries(one.season.teams.slice(0, 3).map((d) => [d.name, d.points])), facts.teams);
    assert.equal(roundOf(one, one.drivers), facts.title);
    assert.equal(roundOf(one, one.teams), facts.teamTitle);
    assert.deepEqual(wins(one), facts.wins);
    assert.equal(teamTallies(one.season).reduce((sum, team) => sum + team.wins, 0), one.season.rounds.filter((r) => r.type === 'R').length);
  });
}

for (const year of [2023, 2024, 2025, 2026]) {
  const one = load(year);
  const skip = !one?.whole && `the season file of ${year} is not complete yet`;
  test(`${year}: counting the results again gives the official points of everybody`, { skip }, () => {
    const official = officialPoints(year);
    const own = recount(one.season, one.schedule, official);
    assert.deepEqual(Object.fromEntries(own.entries.map((e) => [e.id, e.after.at(-1)])), Object.fromEntries(one.season.drivers.map((d) => [d.code, d.points ?? 0])));
    assert.deepEqual(own.entries.slice(0, 3).map((e) => e.id), one.season.drivers.slice(0, 3).map((d) => d.code));
    assert.equal(own.fight.decided, one.drivers.decided);
    const teams = recount(one.season, one.schedule, official, { teams: true });
    assert.deepEqual(Object.fromEntries(teams.entries.map((e) => [e.id, e.after.at(-1)])), Object.fromEntries(one.season.teams.map((d) => [d.name, d.points ?? 0])));
    assert.equal(teams.fight.decided, one.teams.decided);
  });

  test(`${year}: all systems can be counted, also on an unfinished file`, { skip: !one && `no file for ${year}` }, () => {
    for (const system of SYSTEMS) {
      const { entries, fight } = recount(one.season, one.schedule, { ...system, sprint: SPRINTS.none }, { best: 11 });
      assert.equal(entries.length, one.season.drivers.length);
      assert.equal(fight.steps.length, one.season.rounds.length);
    }
    const about = character(one.season, one.drivers, officialEntries(one.season, one.schedule));
    assert.ok(about.winners > 0 && about.share <= 1);
  });
}

test('history: seasons everybody knows', { skip: !history && 'no history.json' }, () => {
  const winsIn = (year, id) => historySeason(history, year).wins.find((row) => row.id === id)?.n;
  assert.equal(winsIn(1988, 'senna'), 8);
  assert.equal(winsIn(1988, 'prost'), 7);
  assert.equal(historySeason(history, 1988).teams.find((row) => row.id === 'mclaren').n, 15);
  assert.equal(winsIn(2004, 'michael_schumacher'), 13);
  assert.equal(historySeason(history, 2013).run.n, 9);
  assert.equal(historySeason(history, 1982).wins.length, 11);
  assert.equal(winnersThroughYears(history).find((row) => row.year === 2012).winners, 8);
  // Fangio and Fagioli shared the winning car in France.
  assert.equal(winsIn(1951, 'fangio'), 3);
  assert.equal(winsIn(1951, 'fagioli'), 1);
  assert.equal(historySeason(history, 1950).races.length, 7);
});
