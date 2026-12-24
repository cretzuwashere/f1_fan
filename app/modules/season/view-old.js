// Seasons of which only the winners, podiums and poles are known: 1950 to 2022.
import { h } from '../../core/dom.js';
import { NONE, put } from '../../core/format.js';
import { fill, shortName, tile } from './common.js';
import { historySeason, winnersOf, winnersThroughYears } from './model.js';
import { makeTitleChart } from './titlechart.js';

// Drivers have no team colours here: four that can be told apart on the dark page, checked with the
// validator of the skill "dataviz". Dashes are the second sign.
const COLORS = [['#ee6c2c', null], ['#2f9bf0', '6 4'], ['#2fae74', null], ['#d45fb0', '2 4']];

export default function drawOld(box, page) {
  const { t, texts, history, year, say, ctx } = page;
  const old = historySeason(history, year);
  const nameFor = (id) => history.drivers[id] ?? id ?? NONE;
  const teamFor = (id) => history.teams[id] ?? id ?? NONE;
  const { races, wins, champion } = old;
  if (!races.length) { fill(box, h('p', null, t(texts.failed))); return {}; }
  const link = (race, text) => h('a', { href: ctx.link('race', { s: keyOf(race) }) }, text);
  // From 2023 on a race has another key; the page "Sessions" knows it.
  const keyOf = (race) => `h${race.y}-${race.r}`;
  const linked = year < 2023;

  const all = say(races.length, 'raceWords');
  const best = champion?.driver;
  const own = wins.find((row) => row.id === best)?.n ?? 0;

  const styles = new Map(wins.slice(0, COLORS.length).map((row, i) => [row.id, { color: COLORS[i][0], dash: COLORS[i][1] }]));
  const surname = (id) => nameFor(id).split(' ').at(-1);
  const chart = races.length > 1 && makeTitleChart({
    height: 320, name: t(texts.oldChartName),
    state: () => ({
      entries: old.wonSoFar.map(({ id, after }) => ({ id, label: surname(id), after })), styles, chosen: new Set(styles.keys()), gap: false,
      ticks: races.map((race, i) => [i, String(race.r), false]),
    }),
    hover: (i) => {
      if (i === null) return null;
      const race = races[i];
      return [h('b', null, shortName(race.name)), h('div', null, put(t(texts.win), { who: winnersOf(race).map(nameFor).join(', ') })),
        old.wonSoFar.filter((row) => row.after[i]).sort((a, b) => b.after[i] - a.after[i]).slice(0, 5).map((row) => h('div', null, `${nameFor(row.id)} `, h('b', null, String(row.after[i]))))];
    },
    pick: (i) => { if (linked) location.hash = ctx.link('race', { s: keyOf(races[i]) }); },
  });

  /** Numbers as short bars, one colour: here the length is the message, not the name. */
  const bars = (title, rows, nameOf) => h('section', { class: 'sn-bars' }, h('h3', null, title), h('ol', null, rows.map(({ id, n }) => h('li', null,
    h('span', { class: 'sn-bar-name' }, nameOf(id)),
    h('span', { class: 'sn-bar-room', 'aria-hidden': 'true' }, h('span', { class: 'sn-bar is-plain', style: { width: `${(n / rows[0].n) * 100}%` } })),
    h('b', { class: 'figures' }, String(n))))));
  const names = (run, nameOf) => (run.ids.length > 3 ? put(t(texts.oldRunMany), { n: run.ids.length }) : run.ids.map(nameOf).join(', '));

  // Every season as a column of its number of different winners; this one stands out.
  const through = winnersThroughYears(history);
  const top = Math.max(...through.map((row) => row.winners));
  const about = h('p', { class: 'sn-here', role: 'status' });
  const tell = (row) => {
    about.textContent = `${put(t(texts.throughLabel), { y: row.year, winners: say(row.winners, 'winnerWords'), races: say(row.races, 'raceWords') })}. ${put(t(texts.throughMost), { who: nameFor(row.best), n: row.most })}.`;
  };
  const here = through.find((row) => row.year === year);
  const columns = h('div', { class: 'sn-through', onpointerleave: () => tell(here) }, through.map((row) => h('a', {
    href: ctx.link('season', { y: row.year }), 'aria-current': row.year === year ? 'true' : null,
    'aria-label': put(t(texts.throughLabel), { y: row.year, winners: say(row.winners, 'winnerWords'), races: say(row.races, 'raceWords') }),
    onpointerenter: () => tell(row), onfocus: () => tell(row),
  }, h('i', { style: { height: `${(row.winners / top) * 100}%` } }, (row.year === year || row.winners === top) && h('b', { class: 'figures' }, String(row.winners))),
  h('span', { class: 'figures' }, row.year % 10 === 0 ? String(row.year) : ''))));
  tell(here);

  fill(box,
    h('div', { class: 'sn-opening' },
      best && h('p', { class: 'sn-lead-text figures' }, put(t(texts.oldLead), { who: nameFor(best), wins: say(own, 'winWords'), races: all })),
      h('p', { class: 'sn-soft' }, champion?.team ? put(t(texts.oldTeam), { team: teamFor(champion.team) }) : year < 1958 && t(texts.oldNoTeam)),
      linked && h('p', { class: 'sn-small' }, t(texts.oldNote))),
    h('dl', { class: 'sn-tiles' },
      tile(t(texts.oldWinners), String(wins.length), put(t(texts.oldWinnersNote), { races: all })),
      tile(t(texts.oldRun), String(old.run.n), names(old.run, nameFor)),
      tile(t(texts.oldTeamRun), String(old.teamRun.n), names(old.teamRun, teamFor)),
      tile(t(texts.oldFromPole), String(old.fromPole), put(t(texts.ofRaces), { n: races.length }))),
    h('div', { class: 'sn-split is-old' },
      h('section', { class: 'sn-main' },
        chart && h('h2', null, t(texts.oldChart)), chart && chart.root,
        h('div', { class: 'sn-lists' }, bars(t(texts.wins), wins, nameFor), bars(t(texts.teamWins), old.teams, teamFor),
          bars(t(texts.poles), old.poles, nameFor), bars(t(texts.podiums), old.podiums.slice(0, 8), nameFor)),
        h('section', null, h('h2', null, t(texts.through)), h('p', { class: 'sn-small' }, t(texts.throughHelp)), about, columns)),
      h('section', null, h('h2', null, t(texts.allRaces)),
        h('table', { class: 'sn-table' },
          h('thead', null, h('tr', null, h('th', { scope: 'col' }, '#'), h('th', { scope: 'col', class: 'is-text' }, t(texts.where)), h('th', { scope: 'col', class: 'is-text' }, t(texts.winner)),
            h('th', { scope: 'col', class: 'is-text' }, t(texts.podium)), h('th', { scope: 'col', class: 'is-text' }, t(texts.pole)))),
          h('tbody', null, races.map((race) => h('tr', null,
            h('td', { class: 'figures sn-soft' }, String(race.r)),
            h('th', { scope: 'row', class: 'is-text' }, linked ? link(race, shortName(race.name)) : shortName(race.name)),
            h('td', { class: 'is-text' }, winnersOf(race).map(nameFor).join(', '), h('small', null, `${teamFor(race.team)}${race.grid ? `, ${put(t(texts.from), { n: race.grid })}` : ''}`)),
            h('td', { class: 'is-text sn-soft' }, race.podium.filter((id) => !winnersOf(race).includes(id)).map(surname).join(', ')),
            h('td', { class: 'is-text' }, race.pole ? surname(race.pole) : NONE))))))));
  return { destroy: () => chart && chart.destroy() };
}
