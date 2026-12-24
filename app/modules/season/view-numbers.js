// The year in numbers: rankings, tyres, the extremes, and every race in one table.
import { h } from '../../core/dom.js';
import { NONE, fixed, put } from '../../core/format.js';
import { TYRES, tyreMark } from '../../core/marks.js';
import { barList, choice, fill, nameOf, tile } from './common.js';
import { teamTallies } from './model.js';

const SHOWN = 8;
const COLUMNS = ['round', 'place', 'winner', 'pole', 'margin', 'leaders', 'overtakes', 'stops', 'sc', 'vsc', 'red', 'dnf', 'rain'];

export default function drawNumbers(box, page) {
  const { t, texts, season, rows, byCode, say, params } = page;
  const races = rows.filter((row) => row.type === 'R');
  let teams = params.who === 'teams';
  let sort = COLUMNS.includes(params.sort) ? params.sort : 'round';
  let down = params.down === '1';
  const nameFor = (code) => byCode.get(code)?.name ?? code ?? NONE;

  // ---- Rankings
  const lists = h('div', { class: 'sn-lists' });
  function drawLists() {
    const from = teams ? teamTallies(season) : season.drivers;
    const keys = teams ? ['wins', 'poles', 'podiums', 'fastest', 'dnf'] : ['wins', 'poles', 'podiums', 'fastest', 'led', 'passes', 'dnf'];
    fill(lists, keys.map((key) => {
      const all = from.filter((entry) => entry[key] > 0).sort((a, b) => b[key] - a[key]).map((entry) => ({ entry, value: entry[key] }));
      if (!all.length) return null;
      const note = key === 'led' ? t(texts.ledNote) : key === 'passes' ? t(texts.passesNote) : null;
      const list = barList(t(texts[key]), all.slice(0, SHOWN), { note });
      if (all.length > SHOWN) list.append(h('p', { class: 'sn-small' }, put(t(texts.more), { n: all.length - SHOWN })));
      return list;
    }));
  }

  // ---- Tyres
  const laps = Object.entries(season.tyres).filter(([, n]) => n > 0);
  const whole = laps.reduce((sum, [, n]) => sum + n, 0);
  const tyres = whole > 0 && h('section', { class: 'sn-tyres' },
    h('h2', null, t(texts.tyres)), h('p', { class: 'sn-small' }, put(t(texts.tyresNote), { n: whole.toLocaleString('en').replace(/,/g, '\u202f') })),
    h('div', { class: 'sn-stack', 'aria-hidden': 'true' }, laps.map(([kind, n]) => h('i', { style: { 'flex-grow': n, background: TYRES[kind].color } }))),
    h('ul', { class: 'sn-legend' }, laps.map(([kind, n]) => h('li', null, tyreMark(kind), ` ${t(TYRES[kind])} `, h('b', { class: 'figures' }, `${fixed((n / whole) * 100, n / whole < 0.01 ? 1 : 0)}%`)))));

  // ---- Extremes
  const extreme = (key, sign) => races.filter((row) => Number.isFinite(row[key])).sort((a, b) => (b[key] - a[key]) * sign)[0];
  const at = (row, value, note) => row && [value, h('a', { href: page.ctx.link('race', { s: row.key }) }, `${row.place}${note ? `, ${note}` : ''}`)];
  const wet = races.filter((row) => row.rain);
  const record = (text, found) => found && tile(t(text), ...found);
  const [close, wide, busy, led, broken] = [extreme('margin', -1), extreme('margin', 1), extreme('overtakes', 1), extreme('leaders', 1), extreme('dnf', 1)];
  const records = h('section', null, h('h2', null, t(texts.records)), h('dl', { class: 'sn-tiles' },
    record(texts.closest, at(close, `${fixed(close?.margin, 3)} s`, nameFor(close?.winner))),
    record(texts.widest, at(wide, `${fixed(wide?.margin, 3)} s`, nameFor(wide?.winner))),
    record(texts.mostPasses, at(busy, String(busy?.overtakes))),
    record(texts.mostLeaders, at(led, String(led?.leaders))),
    record(texts.mostOut, at(broken, String(broken?.dnf))),
    tile(t(texts.rainRaces), String(wet.length), wet.length ? wet.map((row) => row.place).join(', ') : t(texts.dry))));

  // ---- Race by race
  const table = h('table', { class: 'sn-table sn-races' });
  const heads = {
    round: ['#', texts.round], place: [t(texts.where)], winner: [t(texts.winner)], pole: [t(texts.pole)], margin: [t(texts.margin)], leaders: [t(texts.leaders)],
    overtakes: [t(texts.overtakes)], stops: [t(texts.stops)], sc: [t(texts.sc), texts.scLong], vsc: [t(texts.vsc), texts.vscLong], red: [t(texts.red), texts.redLong],
    dnf: [t(texts.out_), texts.dnf], rain: [t(texts.rain)],
  };
  const isText = (key) => ['place', 'winner', 'pole', 'rain'].includes(key);
  const valueOf = (row, key) => (key === 'winner' || key === 'pole' ? nameFor(row[key]) : key === 'rain' ? Number(row.rain) : row[key]);
  function drawTable() {
    const list = [...rows].sort((a, b) => {
      const [x, y] = [valueOf(a, sort), valueOf(b, sort)];
      // Unknown values and texts such as "+1 LAP" go last either way.
      const [no, not] = [x, y].map((value) => value === null || (sort === 'margin' && !Number.isFinite(value)));
      if (no || not) return no - not;
      const order = typeof x === 'string' ? x.localeCompare(y) : x - y;
      return down ? -order : order;
    });
    fill(table,
      h('thead', null, h('tr', null, COLUMNS.map((key) => h('th', { scope: 'col', class: isText(key) ? 'is-text' : null, 'aria-sort': key === sort ? (down ? 'descending' : 'ascending') : null },
        h('button', {
          type: 'button', class: 'sn-plain', 'data-key': key, title: heads[key][1] && key !== 'round' ? t(heads[key][1]) : null, onclick: () => {
            // The first click on a number shows the biggest ones.
            down = key === sort ? !down : !isText(key) && key !== 'round';
            sort = key;
            page.keep({ sort: key === 'round' ? null : key, down: down ? '1' : null });
            drawTable();
            table.querySelector(`[data-key="${key}"]`).focus();
          },
        }, heads[key][0], h('span', { 'aria-hidden': 'true' }, key === sort ? (down ? ' ▼' : ' ▲') : '')))))),
      h('tbody', null, list.map((row) => h('tr', { class: row.type === 'S' ? 'is-sprint' : null }, COLUMNS.map((key) => {
        if (key === 'place') return h('th', { scope: 'row', class: 'is-text' }, h('a', { href: page.ctx.link('race', { s: row.key }) }, row.title));
        const value = row[key];
        const text = key === 'winner' || key === 'pole' ? nameFor(value) : key === 'rain' ? (value ? t(texts.rainYes) : '') : key === 'margin' && Number.isFinite(value) ? fixed(value, 3) : value ?? NONE;
        return h('td', { class: isText(key) ? 'is-text' : 'figures', title: value === null ? t(texts.noValue) : null },
          (key === 'winner' || key === 'pole') && byCode.has(value) ? nameOf(byCode.get(value))
            : ['sc', 'vsc', 'red'].includes(key) && value === 0 ? h('span', { class: 'sn-soft' }, '0') : String(text));
      })))));
  }

  fill(box,
    h('div', { class: 'sn-filters' }, choice(t(texts.who), [['drivers', t(texts.drivers)], ['teams', t(texts.teams)]], teams ? 'teams' : 'drivers', (key) => {
      teams = key === 'teams';
      page.keep({ who: teams ? 'teams' : null });
      drawLists();
    })),
    lists, h('div', { class: 'sn-halves' }, records, tyres),
    h('section', null, h('h2', null, t(texts.allRaces)), h('p', { class: 'sn-small' }, t(texts.sortHelp)), h('div', { class: 'sn-scroll' }, table)));
  drawLists();
  drawTable();
  return {};
}
