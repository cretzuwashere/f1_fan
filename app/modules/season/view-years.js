// Two seasons side by side. The older year is A (circle, solid), the newer one B (diamond, dashed),
// as on the page "Battery".
import { h, mark, svg } from '../../core/dom.js';
import { NONE, fixed, percent, put } from '../../core/format.js';
import { lapTicks, linePath, makePlot, spread } from '../../core/plot.js';
import { chip, choice, fill, nameOf } from './common.js';
import { CLOSENESS, character, closer, leftAfter, officialEntries, officialPoints, sameTeam, titleFight } from './model.js';

const FIRST_FULL = 2023;

/** The standings after each round: a sprint and a race of one weekend are one step. */
function byRound(rows, after) {
  const found = [];
  rows.forEach((row, i) => { found[row.round - 1] = after[i] ?? found[row.round - 1] ?? null; });
  return Array.from({ length: found.length }, (_, i) => found[i] ?? null);
}

export default function drawYears(box, page) {
  const { t, texts, say, params, year } = page;
  const choices = page.years.filter((y) => y >= FIRST_FULL && y !== year);
  let other = choices.includes(Number(params.with)) ? Number(params.with) : null;
  let teams = params.who === 'teams';
  let who = params.d ?? null;
  let chart = null;
  let turn = 0;

  const pick = h('select', { class: 'figures', 'aria-label': put(t(texts.with), { y: year }), onchange: () => { other = Number(pick.value); page.keep({ with: other }); draw(); } },
    choices.map((y) => h('option', { value: y }, String(y))));
  const body = h('div', { class: 'sn-body' });
  fill(box,
    h('div', { class: 'sn-filters' },
      h('label', { class: 'sn-named' }, h('span', null, put(t(texts.with), { y: year })), pick),
      choice(t(texts.who), [['drivers', t(texts.drivers)], ['teams', t(texts.teams)]], teams ? 'teams' : 'drivers', (key) => {
        teams = key === 'teams';
        who = null;
        page.keep({ who: teams ? 'teams' : null, d: null });
        draw();
      })), body);

  const officialFight = (one, forTeams) => {
    const entries = officialEntries(one.season, one.schedule, forTeams);
    return { entries, fight: titleFight(entries, one.season.rounds, leftAfter(one.season, one.schedule, officialPoints(one.year), forTeams)) };
  };

  async function draw() {
    turn += 1;
    const mine = turn;
    // One year earlier when it is there, else the nearest one that is.
    const order = other ? [other] : [...choices].sort((a, b) => Math.abs(a - (year - 1)) - Math.abs(b - (year - 1)));
    let second = null;
    for (const y of order) {
      second = await page.open(y);
      if (mine !== turn) return;
      if (second) break;
    }
    pick.value = String(second?.year ?? other ?? order[0]);
    chart?.destroy();
    chart = null;
    if (!second) { fill(body, h('p', { class: 'notice' }, put(t(texts.otherMissing), { y: order[0] }))); return; }
    const [a, b] = [page, second].sort((p, q) => p.year - q.year);
    const [A, B] = [a, b].map((one) => {
      const { entries, fight } = officialFight(one, false);
      return character(one.season, fight, entries);
    });
    const whole = [a, b].every((one) => one.over && !one.missing.length);
    const verdict = closer(A, B);
    const winner = verdict.side < 0 ? a : b;

    const show = {
      share: (value) => percent(value), gap: (value) => fixed(value, 1), overtakes: (value) => fixed(value, 0),
      sc: (value) => fixed(value, 1), dnf: (value) => fixed(value, 1),
    };
    const heads = () => h('thead', null, h('tr', null, h('td'), h('th', { scope: 'col' }, mark('a'), ' ', String(a.year)), h('th', { scope: 'col' }, mark('b'), ' ', String(b.year))));
    const figure = (key, value) => (value === null ? NONE : (show[key] ?? String)(value));
    const signs = h('table', { class: 'sn-table sn-signs' }, heads(), h('tbody', null,
      CLOSENESS.map(([key], i) => {
        const side = whole ? verdict.signs[i].side : 0;
        const cell = (value, mine_) => h('td', { class: `figures${side === mine_ ? ' is-closer' : ''}` }, side === mine_ && h('span', { class: 'sn-check' }, '✓ '), figure(key, value));
        return h('tr', null, h('th', { scope: 'row' }, t(texts.sign[key])), cell(A[key], -1), cell(B[key], 1));
      })),
    h('tbody', { class: 'sn-also' }, Object.keys(texts.alsoRow).map((key) => h('tr', null, h('th', { scope: 'row' }, t(texts.alsoRow[key])),
      h('td', { class: 'figures' }, figure(key, A[key])), h('td', { class: 'figures' }, figure(key, B[key]))))));

    // Rows of both years, matched by code or by the name of the team.
    const listOf = (one) => (teams ? one.season.teams : one.season.drivers);
    const idOf = (entry) => (teams ? entry.name : entry.code);
    const twinIn = (one, entry) => (teams ? sameTeam(listOf(one), entry.name) : listOf(one).find((d) => d.code === entry.code)) ?? null;
    const main = page === a || page.year === a.year ? 'a' : 'b';
    const pairs = listOf(page).map((entry) => (main === 'a' ? { id: idOf(entry), entry, a: entry, b: twinIn(b, entry) } : { id: idOf(entry), entry, a: twinIn(a, entry), b: entry }));
    let chosen = pairs.find((pair) => pair.id === who) ?? pairs.find((pair) => pair.a && pair.b) ?? pairs[0];

    const title = h('h2');
    chart = makePlot({
      height: 380, left: 44, right: 66, bottom: 28, name: t(texts.lineChart),
      draw(plot) {
        const lines = [['a', a], ['b', b]].map(([side, one]) => ({ side, one, values: chosen[side] ? byRound(one.rows, chosen[side].after) : [] }));
        const length = Math.max(...lines.map((line) => line.one.rows.at(-1).round));
        plot.scales({ x: [1, length], y: [0, Math.max(10, ...lines.flatMap((line) => line.values)) * 1.04] });
        plot.axisY();
        plot.axisX(lapTicks(1, length, plot.width / 60));
        const ends = lines.filter((line) => line.values.some((value) => value !== null)).map((line) => {
          const last = line.values.findLastIndex((value) => value !== null);
          plot.inside.append(svg('path', {
            class: 'plot-line', stroke: `var(--${line.side})`, 'stroke-dasharray': line.side === 'b' ? '6 4' : null,
            d: linePath(line.values.map((_, i) => i + 1), line.values, plot.x, plot.y),
          }));
          return { ...line, x: plot.x(last + 1), y: plot.y(line.values[last]) };
        });
        const placed = spread(ends.map((end) => end.y), 16, 10, plot.height - plot.bottom);
        ends.forEach((end, i) => plot.front.append(svg('text', { class: 'plot-name', x: end.x + 8, y: placed[i], dy: '0.34em' }, `${end.one.year}`)));
      },
      hover(round) {
        if (round === null) return null;
        const line = (side, one) => {
          const value = chosen[side] ? byRound(one.rows, chosen[side].after)[round - 1] : null;
          const row = one.rows.find((entry) => entry.round === round);
          return row && h('div', null, mark(side), ` ${one.year}, ${row.place}: `, h('b', null, value === null || value === undefined ? NONE : say(value, 'pointWords')));
        };
        return [h('b', null, put(t(texts.round), { n: round })), line('a', a), line('b', b)];
      },
    });
    const table = h('table', { class: 'sn-table' });
    const drawChosen = () => {
      title.textContent = put(t(teams ? texts.lineOfTeam : texts.lineOf), { who: chosen.entry.name });
      const cell = (entry, one) => (entry ? [h('td', { class: 'figures' }, String(entry.pos)), h('td', { class: 'figures' }, String(entry.points ?? 0))]
        : [h('td', { class: 'sn-soft sn-small', colspan: 2 }, put(t(texts.notThere), { y: one.year }))]);
      fill(table,
        h('thead', null,
          h('tr', null, h('td'), h('th', { scope: 'colgroup', colspan: 2 }, mark('a'), ' ', String(a.year)), h('th', { scope: 'colgroup', colspan: 2 }, mark('b'), ' ', String(b.year))),
          h('tr', null, h('th', { scope: 'col' }, t(teams ? texts.team : texts.driver)), [a, b].map(() => [h('th', { scope: 'col' }, t(texts.place)), h('th', { scope: 'col' }, t(texts.points))]))),
        h('tbody', null, pairs.map((pair) => h('tr', { class: pair === chosen ? 'is-chosen' : null },
          h('th', { scope: 'row' }, h('button', { type: 'button', class: 'sn-plain', 'aria-pressed': String(pair === chosen), onclick: (event) => {
            chosen = pair;
            who = pair.id;
            page.keep({ d: who });
            const at = [...table.querySelectorAll('button')].indexOf(event.currentTarget);
            drawChosen();
            table.querySelectorAll('button')[at]?.focus({ preventScroll: true });
          } }, nameOf(pair.entry))), cell(pair.a, a), cell(pair.b, b)))));
      chart.redraw();
    };

    const winnerIn = (one, row) => { const d = one.byCode.get(row.winner); return d ? h('span', { class: 'who' }, chip(d.color), d.name) : NONE; };
    const tracks = b.rows.filter((row) => row.type === 'R').map((row) => ({ now: row, then: a.rows.find((old) => old.type === 'R' && old.circuit === row.circuit) })).filter((pair) => pair.then);

    fill(body,
      h('div', { class: 'sn-opening' }, h('p', { class: 'sn-lead-text figures' }, !whole ? t(texts.notComparable)
        : verdict.side === 0 ? t(texts.sameClose)
          : put(t(texts.closerYear), { y: winner.year, n: Math.max(verdict.first, verdict.second), m: Math.min(verdict.first, verdict.second), other: winner === a ? b.year : a.year }))),
      h('div', { class: 'sn-halves' },
        h('section', null, h('h2', null, t(texts.closeness)), whole && h('p', { class: 'sn-small' }, t(texts.closenessHelp)), signs),
        h('section', null, title, chart.root)),
      h('div', { class: 'sn-halves' },
        h('section', null, h('h2', null, t(texts.thenNow)), h('p', { class: 'sn-small' }, t(texts.thenNowHelp)), table),
        tracks.length > 0 && h('section', null, h('h2', null, t(texts.sameTracks)), h('p', { class: 'sn-small' }, t(texts.sameTracksHelp)),
          h('table', { class: 'sn-table' },
            h('thead', null, h('tr', null, h('th', { scope: 'col' }, t(texts.track)), h('th', { scope: 'col', class: 'is-text' }, mark('a'), ' ', String(a.year)), h('th', { scope: 'col', class: 'is-text' }, mark('b'), ' ', String(b.year)), h('td'))),
            h('tbody', null, tracks.map(({ now, then }) => h('tr', null, h('th', { scope: 'row' }, now.place), h('td', { class: 'is-text' }, winnerIn(a, then)), h('td', { class: 'is-text' }, winnerIn(b, now)),
              h('td', null, h('a', { href: page.ctx.link('compare', { a: then.key, b: now.key }), 'aria-label': `${t(texts.compare)}: ${now.place}, ${a.year}, ${b.year}` }, t(texts.compare))))))))));
    drawChosen();
  }

  draw();
  return { destroy() { turn += 1; chart?.destroy(); } };
}
