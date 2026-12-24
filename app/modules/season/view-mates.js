// Team mates against each other: the one comparison in which both have the same car.
import { h } from '../../core/dom.js';
import { fixed, put } from '../../core/format.js';
import { lineColor } from '../../core/marks.js';
import { chip, fill } from './common.js';
import { teamMates } from './model.js';

export default function drawMates(box, page) {
  const { t, texts, season, say } = page;
  const teams = teamMates(season).filter(({ pairs }) => pairs.length);
  const score = ([a, b]) => `${a}–${b}`;

  // The two ends of the field, for whoever drove at least half of the season together.
  const all = teams.flatMap(({ pairs }) => pairs).filter((pair) => pair.quali[0] + pair.quali[1] >= Math.min(8, pair.races) && pair.races >= 5)
    .map((pair) => (pair.quali[0] >= pair.quali[1] ? { a: pair.a, b: pair.b, quali: pair.quali } : { a: pair.b, b: pair.a, quali: [pair.quali[1], pair.quali[0]] }))
    .sort((p, q) => (q.quali[0] / (q.quali[0] + q.quali[1])) - (p.quali[0] / (p.quali[0] + p.quali[1]))
      || (q.quali[0] + q.quali[1]) - (p.quali[0] + p.quali[1]));
  const words = (text, pair) => put(t(text), { a: pair.a.name, b: pair.b.name, score: score(pair.quali) });

  /** Two bars from the middle outwards, the length of each is its share of the two. */
  function row(name, [a, b], color) {
    const whole = a + b || 1;
    const bar = (value, side) => h('span', { class: `sn-half is-${side}${value * 2 >= whole ? ' is-ahead' : ''}`, 'aria-hidden': 'true' },
      h('i', { style: { width: `${(value / whole) * 100}%`, background: color } }));
    return h('div', { class: 'sn-duel' },
      h('b', { class: 'figures' }, String(a)), bar(a, 'left'), h('span', { class: 'sn-duel-name' }, name), bar(b, 'right'), h('b', { class: 'figures' }, String(b)));
  }

  function gapText(pair) {
    if (pair.gap === null) return null;
    const gap = fixed(Math.abs(pair.gap), 3);
    return Number(gap) ? put(t(texts.mateGap), { who: (pair.gap < 0 ? pair.a : pair.b).name, gap }) : t(texts.mateLevel);
  }

  fill(box,
    h('div', { class: 'sn-opening' },
      all.length > 1 && h('p', { class: 'sn-lead-text figures' }, words(texts.matesLead, all[0])),
      all.length > 1 && h('p', { class: 'sn-soft' }, words(texts.matesClose, all.at(-1))),
      h('p', { class: 'sn-small' }, t(texts.matesHelp), ' ', !season.drivers.some((d) => d.quali?.some((n) => n !== null)) && t(texts.matesGrid))),
    h('div', { class: 'sn-mates' }, teams.map(({ team, pairs }) => {
      const [main, ...others] = pairs;
      const color = lineColor(team.color);
      return h('section', { class: 'sn-pair' },
        h('header', null, h('h2', null, chip(team.color), team.name), h('span', { class: 'sn-small' }, put(t(texts.matesRaces), { races: say(main.races, 'raceWords') }))),
        h('div', { class: 'sn-names' }, h('strong', null, main.a.name), h('strong', null, main.b.name)),
        row(t(texts.quali), main.quali, color), row(t(texts.race), main.race, color), row(t(texts.points), main.points, color),
        h('p', { class: 'sn-small' }, gapText(main)),
        others.length > 0 && h('p', { class: 'sn-small' }, put(t(texts.otherPairs), {
          list: others.map((pair) => `${pair.a.name} – ${pair.b.name} ${score(pair.quali)} (${t(texts.quali).toLowerCase()}, ${say(pair.races, 'raceWords')})`).join('; '),
        })));
    })));
  return {};
}
