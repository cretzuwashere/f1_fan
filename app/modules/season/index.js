// Season: one championship from the first round to the last. This file knows the year and which part
// is open; every part draws itself (view-*.js). Seasons before 2023 have a smaller page.
import { h, useStyle } from '../../core/dom.js';
import { numberParam } from '../../core/route.js';
import { put } from '../../core/format.js';
import { fill, placeName, shortName, stylesOf } from './common.js';
import { count, isOver, missingRows, scheduleOf } from './model.js';
import texts from './texts.js';
import drawTitle from './view-title.js';
import drawResults from './view-results.js';
import drawMates from './view-mates.js';
import drawPits from './view-pits.js';
import drawNumbers from './view-numbers.js';
import drawYears from './view-years.js';
import drawWhatIf from './view-whatif.js';
import drawOld from './view-old.js';

const VIEWS = {
  title: drawTitle, results: drawResults, mates: drawMates, pits: drawPits, numbers: drawNumbers, years: drawYears, whatif: drawWhatIf,
};
const FIRST_FULL = 2023;

/** "1–4, 6" for the rounds of a list of rows. */
function spans(numbers) {
  const parts = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    if (parts.length && parts.at(-1)[1] === n - 1) parts.at(-1)[1] = n; else parts.push([n, n]);
  }
  return parts.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(', ');
}

async function mount(root, ctx) {
  const { t, lang, data } = ctx;
  await useStyle(new URL('./season.css', import.meta.url));
  const years = data.years();
  const seasons = new Map(); // year -> promise of what a view needs, or null without a season file

  /** A season with everything the views ask of it, or null when its file does not exist (yet). */
  function open(year) {
    if (!seasons.has(year)) {
      seasons.set(year, (async () => {
        if (year < FIRST_FULL) return null;
        const [season, meetings] = await Promise.all([data.season(year).catch(() => null), data.year(year).catch(() => null)]);
        if (!season?.rounds?.length) return null;
        const schedule = scheduleOf(season, meetings);
        const rows = season.rounds.map((row, i) => {
          const place = placeName(schedule.find((entry) => entry.at === i)?.place ?? shortName(row.name), t);
          return { ...row, place, title: row.type === 'S' ? put(t(texts.sprintAt), { place }) : place };
        });
        return {
          year, season, schedule, rows, over: isOver(schedule), missing: missingRows(schedule), styles: stylesOf(season),
          byCode: new Map(season.drivers.map((d) => [d.code, d])),
          races: new Set(schedule.map((row) => row.round)).size,
        };
      })());
    }
    return seasons.get(year);
  }

  let y = years.at(-1);
  let turn = 0;
  let shown = null; // the view on the page
  let last = null; // year and part shown before

  const pick = h('select', { class: 'sn-year figures', 'aria-label': t(texts.season), onchange: () => go(Number(pick.value)) },
    [...years].reverse().map((year) => h('option', { value: year }, String(year))));
  const back = h('button', { type: 'button', class: 'button sn-step', 'aria-label': t(texts.before), title: t(texts.before), onclick: () => go(y - 1) }, '‹');
  const next = h('button', { type: 'button', class: 'button sn-step', 'aria-label': t(texts.after), title: t(texts.after), onclick: () => go(y + 1) }, '›');
  const tabs = h('nav', { class: 'sn-tabs', 'aria-label': t(texts.views) });
  const facts = h('a', { class: 'sn-facts' });
  const notice = h('p', { class: 'notice' });
  const body = h('div', { class: 'sn-body' });
  root.append(h('div', { class: 'sn' },
    h('header', { class: 'sn-head' }, h('div', { class: 'sn-pick' }, back, pick, next), tabs, facts), notice, body));

  const page = {
    ctx, t, lang, texts, open, years,
    say: (n, words) => count(lang, n, texts[words]),
    /** Changes the address; the view that called it has drawn itself already. */
    keep: (patch) => ctx.setParams(patch),
  };

  function go(year) {
    if (!years.includes(year)) return;
    // Choices of one season make no sense in another one, only the part and drivers or teams stay.
    const { view, who } = ctx.params;
    location.hash = ctx.link('season', { y: year, view, who });
  }

  async function show(params) {
    turn += 1;
    const mine = turn;
    y = numberParam(params.y, years[0], years.at(-1)) ?? years.at(-1);
    pick.value = String(y);
    back.disabled = y === years[0];
    next.disabled = y === years.at(-1);
    facts.href = ctx.link('facts', { y });
    facts.textContent = put(t(texts.facts), { y });
    body.classList.add('is-loading');
    let history = null;
    let full = null;
    try {
      full = await open(y);
      if (!full) history = await data.history();
    } catch (error) { console.error(error); }
    if (mine !== turn) return;
    shown?.destroy?.();
    shown = null;
    body.classList.remove('is-loading');
    body.replaceChildren();
    const view = VIEWS[params.view] ? params.view : 'title';
    // Another year or part starts at its beginning, wherever the link to it stood.
    if (last !== null && last !== `${y} ${view}` && root.getBoundingClientRect().top < 0) root.scrollIntoView();
    last = `${y} ${view}`;
    tabs.hidden = !full;
    fill(tabs, full && Object.keys(VIEWS).map((id) => h('a', {
      href: ctx.link('season', { y, view: id === 'title' ? null : id, who: params.who }), 'aria-current': id === view ? 'page' : null,
    }, t(texts.view[id]))));
    notice.textContent = '';
    if (full) {
      const lost = [...new Set(full.missing.map((row) => row.round))];
      if (lost.length) {
        const list = put(t(lost.length > 1 ? texts.missingRounds : texts.missingRound), { list: spans(lost) });
        notice.textContent = put(t(texts.missing), { list });
      }
      shown = VIEWS[view](body, { ...page, ...full, params }) || {};
    } else if (history) {
      if (y >= FIRST_FULL) notice.textContent = put(t(texts.notYet), { y });
      shown = drawOld(body, { ...page, year: y, history, params }) || {};
    } else {
      fill(body, h('p', null, t(texts.failed)));
    }
  }

  await show(ctx.params);
  return {
    update(params) { show(params); },
    unmount() { turn += 1; shown?.destroy?.(); },
  };
}

export default {
  id: 'season',
  title: { en: 'Season', ro: 'Sezon' },
  intro: {
    en: 'One championship, round by round: the title fight, all results, and what other points would have made of it.',
    ro: 'Un campionat, etapă cu etapă: lupta la titlu, toate rezultatele și cum ar fi arătat cu alte puncte.',
  },
  mount,
};
