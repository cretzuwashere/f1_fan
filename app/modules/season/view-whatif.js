// What if: the results as they were, counted with other points.
import { h, svg } from '../../core/dom.js';
import { fixed, put } from '../../core/format.js';
import { choice, fill, nameOf, raceCode } from './common.js';
import { SPRINTS, SYSTEMS, isOver, officialPoints, parsePoints, recount } from './model.js';
import { makeTitleChart } from './titlechart.js';
import { roundTicks } from './view-title.js';

const ROW = 26; // height of a line in the two lists
const OWN = [12, 9, 7, 5, 3, 1];
const BEST = [18, 16, 14, 11];

const rowId = (row) => `${row.round}${row.type === 'S' ? 's' : ''}`;

export default function drawWhatIf(box, page) {
  const { t, texts, season, schedule, rows, styles, say, params } = page;
  const official = officialPoints(season.year);
  let state = read(params);

  function read(p) {
    const own = parsePoints(p.pts);
    const system = p.sys === 'own' || SYSTEMS.some((one) => one.id === p.sys) ? p.sys : 'now';
    return {
      system, own: own ?? OWN, teams: p.who === 'teams',
      sprint: SPRINTS[p.sprint] ? p.sprint : null, fastest: ['0', '1'].includes(p.fl) ? Number(p.fl) : null, double: p.dbl === '1',
      best: BEST.includes(Number(p.best)) ? Number(p.best) : null, without: page.byCode.has(p.no) ? p.no : null,
      skip: new Set((p.skip || '').split('.').map((id) => rows.findIndex((row) => rowId(row) === id)).filter((i) => i >= 0)),
    };
  }

  /** The points of a system with the choices of the reader. */
  function pointsOf(id) {
    const system = id === 'own' ? { race: state.own } : SYSTEMS.find((one) => one.id === id);
    return {
      race: system.race, sprint: SPRINTS[state.sprint ?? (id === 'now' ? 'full' : 'none')],
      fastest: state.fastest ?? (id === 'now' ? official.fastest : system.fastest ?? 0), double: state.double,
    };
  }
  const count = (id, teams = state.teams) => recount(season, schedule, pointsOf(id), {
    teams, best: state.best, skip: state.skip, without: new Set(state.without ? [state.without] : []),
  });
  const plain = (teams) => recount(season, schedule, { ...official, race: SYSTEMS[0].race }, { teams });
  const changed = () => state.system !== 'now' || state.sprint !== null || state.fastest !== null || state.double || state.best || state.without || state.skip.size;

  let result;
  const lead = h('p', { class: 'sn-lead-text figures', role: 'status' });
  const second = h('p', { class: 'sn-soft' });
  const systems = h('div', { class: 'sn-systems', role: 'radiogroup', 'aria-label': t(texts.systems) });
  const extras = h('div', { class: 'sn-extras' });
  const chips = h('div', { class: 'sn-chips', role: 'group', 'aria-label': t(texts.skip) });
  const slope = h('div', { class: 'sn-slope' });
  const reset = h('button', { type: 'button', class: 'button', onclick: () => change({ system: 'now', sprint: null, fastest: null, double: false, best: null, without: null, skip: new Set() }) }, t(texts.reset));
  const chart = makeTitleChart({
    height: 380, name: t(texts.whatChart),
    state: () => ({
      entries: result.entries.map((entry) => ({ id: entry.id, label: state.teams ? entry.name.replace(/ (Racing|F1 Team)$/, '') : entry.id, after: entry.after })),
      styles, chosen: new Set([...result.entries.slice(0, 3).map((entry) => entry.id), before().entries[0].id]), gap: true,
      // With only the best results counting there is no one line that parts those with a chance from the rest.
      left: state.best ? null : result.left.map((row) => row.points), ticks: roundTicks(rows), decided: page.missing.length ? null : result.fight.decided,
      words: { out: t(texts.out), decided: result.fight.decided === null ? '' : put(t(texts.decidedHere), { place: rows[result.fight.decided].title }) },
    }),
    hover: (i) => {
      if (i === null) return null;
      const step = result.fight.steps[i];
      return [h('b', null, rows[i].title), step.order.slice(0, 5).map((id, k) => h('div', null, `${k + 1}. ${result.entries.find((entry) => entry.id === id).name} `, h('b', null, String(step.points[k]))))];
    },
  });

  const own = h('input', {
    type: 'text', class: 'figures', inputmode: 'numeric', 'aria-label': t(texts.ownField), value: state.own.join('-'),
    oninput: () => {
      const list = parsePoints(own.value);
      wrong.hidden = Boolean(list);
      own.setAttribute('aria-invalid', String(!list));
      if (list) change({ own: list, system: 'own' }, own);
    },
    onfocus: () => { if (state.system !== 'own') change({ system: 'own' }, own); },
  });
  const wrong = h('p', { class: 'sn-small', role: 'alert', hidden: true }, t(texts.ownWrong));

  fill(box,
    h('div', { class: 'sn-what' },
      h('div', { class: 'sn-controls' },
        choice(t(texts.who), [['drivers', t(texts.drivers)], ['teams', t(texts.teams)]], state.teams ? 'teams' : 'drivers', (key) => change({ teams: key === 'teams' })),
        h('h2', null, t(texts.systems)), systems,
        h('label', { class: 'sn-own' }, h('span', { class: 'sn-small' }, t(texts.ownField)), own), wrong,
        extras, reset),
      h('div', { class: 'sn-result' }, h('div', { class: 'sn-opening' }, lead, second), slope),
      h('div', { class: 'sn-side' },
        h('section', null, h('h2', null, t(texts.whatChart)), chart.root),
        h('section', null, h('h2', null, t(texts.skip)), h('p', { class: 'sn-small' }, t(texts.skipHelp)), chips),
        h('p', { class: 'sn-small' }, t(texts.whatFoot)))));

  let kept = null; // the real standings, once for drivers and once for teams
  function before() {
    if (kept?.teams !== state.teams) kept = { teams: state.teams, ...plain(state.teams) };
    return kept;
  }

  function change(patch, focus = null) {
    state = { ...state, ...patch };
    page.keep({
      who: state.teams ? 'teams' : null, sys: state.system === 'now' ? null : state.system, pts: state.system === 'own' ? state.own.join('-') : null,
      sprint: state.sprint, fl: state.fastest, dbl: state.double ? 1 : null, best: state.best, no: state.without,
      skip: [...state.skip].sort((a, b) => a - b).map((i) => rowId(rows[i])).join('.') || null,
    });
    draw();
    if (focus && document.activeElement !== focus) focus.focus();
  }

  function draw() {
    result = count(state.system);
    drawSystems();
    drawExtras();
    drawChips();
    drawWords();
    drawSlope();
    chart.redraw();
    reset.hidden = !changed();
  }

  function drawSystems() {
    const focused = systems.contains(document.activeElement);
    fill(systems, [...SYSTEMS, { id: 'own', race: state.own }].map((system) => {
      const { entries, fight } = system.id === state.system ? result : count(system.id);
      const lead_ = fight.steps.at(-1)?.lead ?? 0;
      const list = system.race.length > 12 ? null : system.race.join('-');
      const note = texts.systemNote[system.id];
      const active = system.id === state.system;
      return h('button', {
        type: 'button', role: 'radio', class: 'sn-system', 'aria-checked': String(active), tabindex: active ? 0 : -1, 'data-id': system.id,
        onclick: () => change({ system: system.id }),
        onkeydown: (event) => {
          const way = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
          if (!way) return;
          event.preventDefault();
          const all = [...SYSTEMS.map((one) => one.id), 'own'];
          change({ system: all[(all.indexOf(system.id) + way + all.length) % all.length] });
        },
      },
      h('span', { class: 'sn-system-name' }, h('b', null, put(t(texts.system[system.id]), { y: season.year })), h('small', { class: 'figures' }, [system.id === 'wins' ? null : list, note && t(note)].filter(Boolean).join(', '))),
      h('span', { class: 'sn-system-who' }, entries[0] && nameOf(entries[0], state.teams), h('small', { class: 'figures' }, `+${lead_}`)));
    }));
    if (focused) systems.querySelector('[aria-checked="true"]')?.focus();
  }

  function drawExtras() {
    const at = [...extras.querySelectorAll('button, input, select')].indexOf(document.activeElement);
    const points = pointsOf(state.system);
    const tick = (text, on, onchange) => h('label', { class: 'sn-check-box' }, h('input', { type: 'checkbox', checked: on, onchange: (event) => onchange(event.target.checked) }), t(text));
    const sprintNow = state.sprint ?? (state.system === 'now' ? 'full' : 'none');
    fill(extras,
      rows.some((row) => row.type === 'S') && h('div', { class: 'sn-line' }, h('span', null, t(texts.sprints)),
        choice(t(texts.sprints), [['none', t(texts.sprintNone)], ['small', t(texts.sprintSmall)], ['full', t(texts.sprintFull)]], sprintNow, (key) => change({ sprint: key }))),
      h('div', { class: 'sn-line' }, h('span', null, t(texts.bestOf)), h('select', { 'aria-label': t(texts.bestOf), onchange: (event) => change({ best: Number(event.target.value) || null }) },
        h('option', { value: '' }, t(texts.bestAll)), BEST.map((n) => h('option', { value: n, selected: state.best === n }, put(t(texts.bestN), { n }))))),
      h('div', { class: 'sn-line' }, h('span', null, t(texts.without)), h('select', { 'aria-label': t(texts.without), onchange: (event) => change({ without: event.target.value || null }) },
        h('option', { value: '' }, t(texts.nobody)), season.drivers.map((d) => h('option', { value: d.code, selected: state.without === d.code }, d.name)))),
      tick(texts.extraFastest, Boolean(points.fastest), (on) => change({ fastest: on ? 1 : 0 })),
      tick(texts.extraDouble, state.double, (on) => change({ double: on })));
    if (at >= 0) extras.querySelectorAll('button, input, select')[at]?.focus();
  }

  function drawChips() {
    const at = [...chips.children].indexOf(document.activeElement);
    fill(chips, rows.map((row, i) => h('button', {
      type: 'button', class: row.type === 'S' ? 'is-sprint' : null, 'aria-pressed': String(!state.skip.has(i)), title: row.title, 'aria-label': row.title,
      onclick: () => {
        const skip = new Set(state.skip);
        if (!skip.delete(i)) skip.add(i);
        change({ skip });
      },
    }, row.type === 'S' ? 'S' : raceCode(row.name))));
    if (at >= 0) chips.children[at]?.focus();
  }

  function drawWords() {
    const { fight, entries } = result;
    const [first, next] = entries;
    const step = fight.steps.at(-1);
    if (!first || !step.points[0]) { lead.textContent = t(texts.nobodyLeft); second.textContent = ''; return; }
    const old = before().entries[0];
    const partial = page.missing.length > 0; // a count without some races says nothing about the title
    const over = isOver(schedule) && !partial;
    const values = { who: first.name, old: old.name, second: next?.name, points: say(step.lead ?? 0, state.system === 'wins' ? 'winWords' : 'pointWords') };
    const text = !changed() ? (over ? texts.whatSame : texts.whatNow) : !over ? texts.whatNow : step.lead === 0 ? texts.whatLeadLevel : first.id === old.id ? texts.whatLead : texts.whatLeadNew;
    lead.textContent = put(t(text), values);
    if (partial) { second.textContent = t(texts.whatPartial); return; }
    if (fight.decided === null) { second.textContent = ''; return; }
    const togo = result.left[fight.decided].races;
    second.textContent = togo ? put(t(texts.whatDecided), { place: rows[fight.decided].place, races: say(togo, 'raceWords') }) : t(texts.whatDecidedLast);
  }

  /** The real order on the left, the new one on the right, and lines for whoever moved. */
  function drawSlope() {
    const old = before().entries.filter((entry) => entry.id !== state.without);
    const now = result.entries;
    const points = (entry) => entry.after.at(-1) ?? 0;
    const line = (entry, k, more) => h('li', null, h('span', { class: 'figures sn-soft' }, String(k + 1)), nameOf(entry, state.teams), h('b', { class: 'figures' }, fixed(points(entry), 0)), more);
    const move = (entry, k) => old.findIndex((one) => one.id === entry.id) - k;
    const height = Math.max(old.length, now.length) * ROW;
    fill(slope,
      h('div', null, h('h3', null, t(texts.official)), h('ol', null, old.map((entry, k) => line(entry, k)))),
      svg('svg', { viewBox: `0 0 100 ${height}`, preserveAspectRatio: 'none', height, 'aria-hidden': 'true' },
        now.map((entry, k) => {
          const from = old.findIndex((one) => one.id === entry.id);
          const [y0, y1] = [from * ROW + ROW / 2, k * ROW + ROW / 2];
          return svg('path', {
            d: `M0 ${y0}C50 ${y0} 50 ${y1} 100 ${y1}`, class: from === k ? 'is-still' : null, style: from === k ? null : { stroke: styles.get(entry.id)?.color ?? '#8a9199' },
            'stroke-dasharray': from === k ? null : styles.get(entry.id)?.dash, 'vector-effect': 'non-scaling-stroke',
          });
        })),
      h('div', null, h('h3', null, t(texts.newOrder)), h('ol', null, now.map((entry, k) => {
        const by = move(entry, k);
        return line(entry, k, h('span', { class: `figures sn-move${by > 0 ? ' is-up' : by < 0 ? ' is-down' : ''}` }, by ? `${by > 0 ? '▲' : '▼'}${Math.abs(by)}` : ''));
      }))));
  }

  draw();
  return { destroy: () => chart.destroy() };
}
