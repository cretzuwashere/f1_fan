// The crews: how long the cars stood still, as far back as the source tells it (Austin 2024).
import { h, mark } from '../../core/dom.js';
import { fixed, put, ticks } from '../../core/format.js';
import { lineColor } from '../../core/marks.js';
import { chip, fill, nameOf } from './common.js';

const FIRST_YEAR = 2025; // the first whole season with these times

export default function drawPits(box, page) {
  const { t, texts, season, rows, byCode } = page;
  const crews = season.teams.filter((team) => team.stop?.median !== null && team.stop?.median !== undefined)
    .sort((a, b) => a.stop.median - b.stop.median || a.stop.best - b.stop.best);
  if (!crews.length) {
    fill(box, h('p', { class: 'sn-lead-text' }, t(texts.pitsNone)));
    return {};
  }
  const [first] = crews;
  const level = crews.filter((team) => team.stop.median === first.stop.median);
  const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} ${t(texts.and)} ${list.at(-1)}` : list[0]);
  const [quickest] = season.stops;
  // A round can hold a sprint and a race; a stop for tyres is nearly always one of the race.
  const rowOf = (stop) => rows.find((row) => row.round === stop.round && row.type === (stop.type ?? 'R')) ?? rows.find((row) => row.round === stop.round);

  const from = Math.floor(Math.min(...crews.map((team) => team.stop.best)) * 2) / 2;
  const to = Math.ceil(Math.max(...crews.map((team) => team.stop.median)) * 2) / 2;
  const left = (value) => `${((value - from) / (to - from)) * 100}%`;
  const steps = ticks(from, to, 5);

  fill(box,
    h('div', { class: 'sn-opening' },
      h('p', { class: 'sn-lead-text figures' }, put(t(level.length > 1 ? texts.pitsLeadMore : texts.pitsLead), { team: names(level.map((team) => team.name)), time: fixed(first.stop.median, 1) })),
      quickest && h('p', { class: 'sn-soft' }, put(t(texts.pitsBest), {
        time: fixed(quickest.time, 1), team: quickest.team, who: byCode.get(quickest.code)?.name ?? quickest.code, place: rowOf(quickest)?.place ?? '',
      })),
      season.year < FIRST_YEAR && h('p', { class: 'sn-small' }, t(texts.pitsPart))),
    h('div', { class: 'sn-halves' },
      h('section', null, h('h2', null, t(texts.crews)), h('p', { class: 'sn-small' }, t(texts.crewsHelp)),
        h('table', { class: 'sn-table sn-crews' },
          h('thead', null, h('tr', null, h('th', { scope: 'col' }, t(texts.team)),
            h('td', { class: 'sn-room' }, h('div', { class: 'sn-scale figures', 'aria-hidden': 'true' }, steps.map((step) => h('span', { style: { left: left(step) } }, fixed(step, 1))))),
            h('th', { scope: 'col' }, mark('b'), ' ', t(texts.median)), h('th', { scope: 'col' }, mark('a'), ' ', t(texts.best)), h('th', { scope: 'col' }, t(texts.stops)))),
          h('tbody', null, crews.map((team) => h('tr', { style: { '--team': lineColor(team.color) } },
            h('th', { scope: 'row' }, nameOf(team)),
            h('td', { class: 'sn-room', 'aria-hidden': 'true' }, h('div', { class: 'sn-range' },
              steps.map((step) => h('i', { style: { left: left(step) } })),
              h('b', { style: { left: left(team.stop.best), width: `calc(${left(team.stop.median)} - ${left(team.stop.best)})` } }),
              h('span', { style: { left: left(team.stop.best) } }, mark('a')), h('span', { style: { left: left(team.stop.median) } }, mark('b')))),
            h('td', { class: 'figures' }, fixed(team.stop.median, 2).replace(/0$/, '')),
            h('td', { class: 'figures' }, fixed(team.stop.best, 1)),
            h('td', { class: 'figures sn-soft' }, String(team.stop.count))))))),
      h('section', null, h('h2', null, t(texts.tenStops)),
        h('table', { class: 'sn-table' },
          h('thead', null, h('tr', null, h('th', { scope: 'col' }, h('span', { class: 'hidden' }, t(texts.place))), h('th', { scope: 'col' }, t(texts.time)), h('th', { scope: 'col', class: 'is-text' }, t(texts.team)),
            h('th', { scope: 'col', class: 'is-text' }, t(texts.driver)), h('th', { scope: 'col', class: 'is-text' }, t(texts.where)), h('th', { scope: 'col' }, t(texts.lap)))),
          h('tbody', null, season.stops.map((stop, i) => {
            const row = rowOf(stop);
            const color = season.teams.find((team) => team.name === stop.team)?.color;
            return h('tr', null,
              h('td', { class: 'figures sn-soft' }, String(i + 1)), h('td', { class: 'figures' }, h('b', null, `${fixed(stop.time, 1)} s`)),
              h('td', { class: 'is-text' }, h('span', { class: 'who' }, chip(color), stop.team)), h('td', { class: 'is-text' }, byCode.get(stop.code)?.name ?? stop.code),
              h('td', { class: 'is-text' }, row && h('a', { href: page.ctx.link('race', { s: row.key }) }, row.place)), h('td', { class: 'figures' }, String(stop.lap)));
          }))))));
  return {};
}
