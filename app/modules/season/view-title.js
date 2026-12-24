// The title fight: lines over the rounds, and beside them the standings after the round under the cursor.
import { h } from '../../core/dom.js';
import { put } from '../../core/format.js';
import { choice, fill, lineKey, nameOf, raceCode, tile } from './common.js';
import { leftAfter, officialEntries, officialPoints, plotOf, titleFight } from './model.js';
import { makeTitleChart } from './titlechart.js';

/** Rounds under the lines: a name for a Grand Prix, a short mark for a sprint. */
export const roundTicks = (rows) => rows.map((row, i) => [i, raceCode(row.name), row.type === 'S']);

/** One sentence about how the title went. */
export function titleSentence(page, fight, entries) {
  const { t, texts, rows, say } = page;
  const story = plotOf(fight, entries);
  const who = entries.find((entry) => entry.id === story.who)?.name;
  if (!who) return '';
  if (fight.decided === null) {
    const { lead, left } = fight.steps.at(-1);
    return put(t(lead ? texts.leading : texts.level), { who, points: say(lead ?? 0, 'pointWords'), left: say(left, 'pointWords') });
  }
  const row = rows[fight.decided];
  const togo = page.schedule.slice(page.schedule.findIndex((entry) => entry.at === fight.decided) + 1).filter((entry) => entry.type === 'R').length;
  if (!togo && row.type === 'R') return put(t(texts.wonLast), { who, points: say(story.final, 'pointWords') });
  return put(t(row.type === 'S' ? texts.wonSprint : texts.wonAt), { who, place: row.place, races: say(togo, 'raceWords') });
}

export default function drawTitle(box, page) {
  const { t, texts, season, schedule, rows, styles, say, params } = page;
  const last = rows.length - 1;
  let teams = params.who === 'teams';
  let gap = params.by !== 'points';
  let pinned = page.rows.findIndex((row) => `${row.round}${row.type === 'S' ? 's' : ''}` === params.r);
  if (pinned < 0) pinned = last;
  let now = pinned;
  let entries;
  let fight;
  let left;
  let chosen;

  const lead = h('p', { class: 'sn-lead-text figures' });
  const second = h('p', { class: 'sn-soft' });
  const tiles = h('dl', { class: 'sn-tiles' });
  const panel = h('section', { class: 'sn-standings' });
  const chart = makeTitleChart({
    height: 540, name: t(texts.chart),
    state: () => ({
      entries: entries.map((entry) => ({ id: entry.id, label: labelOf(entry), after: entry.after })), styles, chosen, gap,
      left: left.map((row) => row.points), ticks: roundTicks(rows), marks: isWin,
      decided: fight.decided, pinned: pinned === last ? null : pinned,
      words: { out: t(texts.out), decided: fight.decided === null ? '' : put(t(texts.decidedHere), { place: rows[fight.decided].title }) },
    }),
    hover: (i) => {
      // A press on the panel takes the focus from the chart; new rows at that moment would swallow the click.
      if (i !== null || !panel.matches(':hover')) { if ((i ?? pinned) !== now) drawPanel(i ?? pinned); }
      return i === null ? null : label(i);
    },
    pick: (i) => pin(i),
  });
  // The arrow keys go on from the round that is kept, not from the first one.
  chart.root.addEventListener('keydown', (event) => { if (event.key.startsWith('Arrow') && chart.cursor === null) chart.show(pinned); }, true);
  // Enter keeps the round the arrow keys went to, as a click does.
  chart.root.addEventListener('keydown', (event) => { if (event.key === 'Enter' && chart.cursor !== null) pin(chart.cursor); });

  fill(box,
    h('div', { class: 'sn-opening' }, lead, second),
    h('div', { class: 'sn-filters' },
      choice(t(texts.who), [['drivers', t(texts.drivers)], ['teams', t(texts.teams)]], teams ? 'teams' : 'drivers', (key) => {
        teams = key === 'teams';
        page.keep({ who: teams ? 'teams' : null, d: null });
        count(null);
      }),
      choice(t(texts.measure), [['gap', t(texts.gap)], ['points', t(texts.points)]], gap ? 'gap' : 'points', (key) => {
        gap = key === 'gap';
        page.keep({ by: gap ? null : 'points' });
        chart.redraw();
      })),
    h('div', { class: 'sn-split' },
      h('div', { class: 'sn-main' }, chart.root, h('p', { class: 'sn-small' }, t(texts.chartHelp)), tiles),
      panel));

  const labelOf = (entry) => (teams ? entry.name.replace(/ (Racing|F1 Team)$/, '') : entry.id);
  function isWin(id, i) {
    if (rows[i].type !== 'R') return false;
    const winner = page.byCode.get(rows[i].winner);
    return teams ? winner && (winner.teams?.[i] ?? winner.team) === id : rows[i].winner === id;
  }

  function count(asked) {
    left = leftAfter(season, schedule, officialPoints(season.year), teams);
    entries = officialEntries(season, schedule, teams);
    fight = titleFight(entries, season.rounds, left);
    const order = fight.steps.at(-1).order;
    const wanted = (asked || '').split(',').filter((id) => order.includes(id));
    // In colour from the start: those who led, and the first three of the final table.
    chosen = new Set(wanted.length ? wanted : [...new Set([...order.slice(0, 3), ...plotOf(fight, entries).leaders])].slice(0, 5));
    drawWords();
    drawPanel(pinned);
    chart.redraw();
  }

  function pin(i) {
    pinned = i;
    const row = rows[i];
    page.keep({ r: i === last ? null : `${row.round}${row.type === 'S' ? 's' : ''}` });
    drawPanel(i);
    chart.redraw();
  }

  function toggle(id) {
    if (!chosen.delete(id)) chosen.add(id);
    page.keep({ d: [...chosen].join(',') });
    chart.redraw();
    drawPanel(now);
  }

  function drawWords() {
    const nameFor = (id) => entries.find((entry) => entry.id === id)?.name;
    lead.textContent = titleSentence(page, fight, entries);
    // The other championship in one line.
    const others = officialEntries(season, schedule, !teams);
    second.textContent = titleSentence(page, titleFight(others, season.rounds, leftAfter(season, schedule, officialPoints(season.year), !teams)), others);
    const story = plotOf(fight, entries);
    fill(tiles,
      tile(t(texts.tileDecided), fight.decided === null ? t(texts.open) : rows[fight.decided].title,
        fight.decided === null ? null : new Intl.DateTimeFormat(page.lang, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(rows[fight.decided].date))),
      tile(t(texts.tileFinal), say(story.final ?? 0, 'pointWords'), put(t(texts.aheadOf), { who: nameFor(story.second) })),
      // Who led and how far back the champion was is known only with every round there.
      !page.missing.length && tile(t(texts.tileLeaders), String(story.leaders.length),
        `${story.leaders.map((id) => (teams ? id : nameFor(id))).join(', ')}; ${story.changes ? put(t(story.changes === 1 ? texts.changedOnce : texts.changes), { n: say(story.changes, 'timesWords') }) : t(texts.noChange)}`),
      !page.missing.length && tile(t(fight.decided === null ? texts.tileBehindNow : texts.tileBehind), story.behind.points ? say(story.behind.points, 'pointWords') : '0',
        story.behind.points ? put(t(texts.behindWho), { who: nameFor(story.behind.leader), place: rows[story.behind.at].title }) : t(texts.never)));
  }

  function label(i) {
    const winner = page.byCode.get(rows[i].winner);
    return [
      h('b', null, rows[i].title), h('br'),
      winner && put(t(texts.win), { who: winner.name }), h('br'),
      fight.steps[i].left ? put(t(texts.toWin), { points: say(fight.steps[i].left, 'pointWords') }) : t(texts.leftNone),
    ];
  }

  function drawPanel(i) {
    now = i;
    const step = fight.steps[i];
    const before = i > 0 ? fight.steps[i - 1].order : null;
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    const left_ = step.left ? put(t(teams ? texts.leftTeams : texts.leftToWin), { points: say(step.left, 'pointWords') }) : t(texts.leftNone);
    fill(panel,
      h('header', null,
        h('h2', null, put(t(texts.standings), { place: rows[i].title })),
        h('span', { class: 'sn-soft' }, put(t(texts.standingsRound), { n: rows[i].round, all: page.races })),
        h('p', null, left_),
        h('a', { href: page.ctx.link('race', { s: rows[i].key }) }, t(texts.goRace))),
      h('table', { class: 'sn-table' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, h('span', { class: 'hidden' }, t(texts.place))),
          h('th', { scope: 'col' }, t(teams ? texts.team : texts.driver)), h('th', { scope: 'col' }, t(texts.points)),
          h('th', { scope: 'col' }, t(texts.gapShort)), h('th', { scope: 'col' }, h('span', { class: 'hidden' }, t(texts.moves))), h('th', { scope: 'col' }, t(texts.chance)))),
        h('tbody', null, step.order.map((id, k) => {
          const entry = byId.get(id);
          const old = before?.indexOf(id) ?? -1;
          const moved = old < 0 ? 0 : old - k;
          const champion = fight.decided !== null && i >= fight.decided && k === 0;
          const open = step.open.has(id);
          return h('tr', { class: open ? null : 'is-out' },
            h('td', { class: 'figures' }, String(k + 1)),
            h('th', { scope: 'row' }, h('button', {
              type: 'button', class: 'sn-plain', 'data-id': id, 'aria-pressed': String(chosen.has(id)),
              title: put(t(texts.showLine), { who: entry.name }), onclick: () => toggle(id),
            }, chosen.has(id) ? lineKey(styles.get(id)) : h('i', { class: 'sn-key is-off', 'aria-hidden': 'true' }), nameOf(entry))),
            h('td', { class: 'figures' }, String(step.points[k])),
            h('td', { class: 'figures sn-soft' }, k ? `−${step.points[0] - step.points[k]}` : ''),
            h('td', { class: 'figures sn-move' }, moved ? `${moved > 0 ? '▲' : '▼'}${Math.abs(moved)}` : ''),
            h('td', { class: 'sn-chance' }, champion ? h('b', null, t(texts.champion)) : open ? t(texts.yes)
              : h('span', { title: t(texts.couldNot) }, '–')));
        }))),
      h('p', { class: 'sn-small' }, t(texts.pickHelp)));
    if (focused) panel.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  count(params.d);
  return { destroy: () => chart.destroy() };
}
