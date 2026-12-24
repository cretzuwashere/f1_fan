// All results of the year: drivers by race. A cell says the place in its colour and in figures.
import { h } from '../../core/dom.js';
import { NONE, put, signed } from '../../core/format.js';
import { choice, fill, nameOf, raceCode } from './common.js';
import { officialPoints, recount, tookPart } from './model.js';

const place = (n, cut) => (n === 1 ? 'is-1' : n === 2 ? 'is-2' : n === 3 ? 'is-3' : n <= 6 ? 'is-high' : n <= cut ? 'is-ten' : 'is-back');

export default function drawResults(box, page) {
  const { t, texts, season, schedule, rows, say, params } = page;
  const each = new Map(recount(season, schedule, officialPoints(season.year)).entries.map((entry) => [entry.id, entry.each]));
  let show = ['grid', 'gained'].includes(params.show) ? params.show : 'finish';

  const here = h('p', { class: 'sn-here', role: 'status' }, t(texts.resultsHelp));
  const legend = h('p', { class: 'sn-legend' });
  const table = h('table', { class: 'sn-results', 'aria-label': put(t(texts.resultsName), { y: season.year }) });
  fill(box,
    h('div', { class: 'sn-filters' },
      choice(t(texts.show), [['finish', t(texts.finish)], ['grid', t(texts.grid)], ['gained', t(texts.gained)]], show, (key) => {
        show = key;
        page.keep({ show: key === 'finish' ? null : key });
        draw();
      }), legend),
    here, h('div', { class: 'sn-scroll' }, table));

  /** What a cell shows: { text, look }. */
  function cellOf(d, i) {
    if (!tookPart(d, i) && d.status?.[i] !== 'dns') return null;
    const [end, grid] = [d.finishes[i], d.grids[i]];
    const status = d.status?.[i] ?? (end === null ? 'dnf' : 'finished');
    const cut = rows[i].type === 'S' ? 8 : 10;
    if (show === 'grid') {
      if (grid === null) return { text: NONE, look: 'is-none' };
      return grid === 0 ? { text: t(texts.pitShort), look: 'is-none' } : { text: String(grid), look: place(grid, 10) };
    }
    if (status !== 'finished' || end === null) return { text: t(texts.statusShort[status] ?? texts.statusShort.dnf), look: 'is-none' };
    if (show === 'finish') return { text: String(end), look: place(end, cut) };
    // From the pit lane he started behind everybody else.
    const from = grid === 0 ? season.drivers.filter((other) => tookPart(other, i)).length : grid;
    if (from === null) return { text: NONE, look: 'is-none' };
    const won = from - end;
    return { text: won ? signed(won) : '0', look: won > 0 ? (won > 4 ? 'is-up2' : 'is-up') : won < 0 ? (won < -4 ? 'is-down2' : 'is-down') : 'is-back' };
  }

  function sentence(d, i) {
    const grid = d.grids[i] === null ? t(texts.unknownGrid) : d.grids[i] === 0 ? t(texts.fromPit) : put(t(texts.nth), { n: d.grids[i] });
    const status = d.status?.[i] ?? (d.finishes[i] === null ? 'dnf' : 'finished');
    const values = { who: d.name, place: rows[i].title, grid, pos: put(t(texts.nth), { n: d.finishes[i] }) };
    const points = each.get(d.code)?.[i] ?? 0;
    return (status === 'finished' && d.finishes[i] !== null ? put(t(texts.cellFinish), values)
      : put(t(texts.cellOut), { ...values, status: t(texts.status[status] ?? texts.status.dnf) }))
      + (points ? put(t(texts.cellPoints), { points: say(points, 'pointWords') }) : '')
      + (rows[i].fastest === d.code ? t(texts.cellFastest) : '');
  }

  const sample = (look, text, words) => h('span', null, h('i', { class: `sn-cell ${look}` }, text), t(words));
  function draw() {
    fill(legend, ...(show === 'gained'
      ? [sample('is-up2', '+5', texts.legendUp), sample('is-down2', '−5', texts.legendDown)]
      : show === 'grid'
        ? [sample('is-1', '1', texts.legendPole), sample('is-high', '4', texts.legendFront), sample('is-ten', '9', texts.legendTen), sample('is-back', '15', texts.legendBack)]
        : [sample('is-1', '1', texts.legendWin), sample('is-2', '2', texts.legendPodium), sample('is-high', '4', texts.legendPoints),
          sample('is-back', '15', texts.legendNone), sample('is-none', 'DNF', texts.legendOut)]));
    fill(table,
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }), h('th', { scope: 'col' }, t(texts.driver)), h('th', { scope: 'col' }, t(texts.points)),
        rows.map((row, i) => h('th', { scope: 'col', 'data-col': i, class: row.type === 'S' ? 'is-sprint' : null },
          h('a', { href: page.ctx.link('race', { s: row.key }), title: row.title }, row.type === 'S' ? 'S' : raceCode(row.name)))))),
      h('tbody', null, season.drivers.map((d, line) => h('tr', null,
        h('td', { class: 'figures sn-soft' }, String(d.pos)),
        h('th', { scope: 'row' }, nameOf(d)),
        h('td', { class: 'figures' }, String(d.points ?? 0)),
        rows.map((row, i) => {
          const cell = cellOf(d, i);
          return h('td', { 'data-col': i, class: row.type === 'S' ? 'is-sprint' : null }, cell && h('a', {
            class: `sn-cell ${cell.look}`, href: page.ctx.link('race', { s: row.key }), 'aria-label': sentence(d, i),
            'data-line': line, 'data-at': i, tabindex: '-1',
          }, cell.text));
        })))));
    // One stop for the tab key; the arrow keys go through the results.
    table.querySelector('.sn-cell')?.setAttribute('tabindex', '0');
  }

  let column = null;
  function point(cell) {
    const at = cell?.dataset.at ?? null;
    here.textContent = cell ? sentence(season.drivers[Number(cell.dataset.line)], Number(at)) : t(texts.resultsHelp);
    if (at === column) return;
    column = at;
    for (const node of table.querySelectorAll('.is-column')) node.classList.remove('is-column');
    if (at !== null) for (const node of table.querySelectorAll(`[data-col="${at}"]`)) node.classList.add('is-column');
  }
  table.addEventListener('pointerover', (event) => point(event.target.closest('a.sn-cell')));
  table.addEventListener('pointerleave', () => point(null));
  table.addEventListener('focusin', (event) => point(event.target.closest('a.sn-cell')));
  table.addEventListener('keydown', (event) => {
    const cell = event.target.closest('a.sn-cell');
    const way = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
    if (!cell || !way) return;
    event.preventDefault();
    let [line, at] = [Number(cell.dataset.line), Number(cell.dataset.at)];
    // Over the holes of drivers who were not there.
    for (;;) {
      line += way[0];
      at += way[1];
      if (line < 0 || at < 0 || line >= season.drivers.length || at >= rows.length) return;
      const next = table.querySelector(`a[data-line="${line}"][data-at="${at}"]`);
      if (!next) continue;
      cell.setAttribute('tabindex', '-1');
      next.setAttribute('tabindex', '0');
      next.focus();
      return;
    }
  });
  draw();
  return {};
}
