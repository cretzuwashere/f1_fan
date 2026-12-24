// Battery: where and how much the cars slow down with the pedal flat, one year next to another.
import { h, mark, setText, useStyle } from '../../core/dom.js';
import { NONE, fixed, km, median, put, safeColor, ticks } from '../../core/format.js';
import { END, fadeShare, isClean, shareStretches, worstFade } from '../../core/lap.js';
import { circuitList, lapRef, lapsOf, sameDriver } from '../../core/sessions.js';
import { makeTrack } from '../../core/track.js';
import { makeTrackView } from '../../core/trackview.js';
import texts from './texts.js';
import { pickYears, sameCircuit, yearsOf } from './years.js';

const UNIT = { loss: 'km/h', time: 's' };
const DIGITS = { loss: 0, time: 1 };
const LAP_FIELD = { loss: 'fadeLoss', time: 'fadeTime' };

async function mount(root, ctx) {
  const { t } = ctx;
  const [index, keypoints] = await Promise.all([
    ctx.data.index(), ctx.data.keypoints(), useStyle(new URL('./battery.css', import.meta.url)),
  ]);
  const years = yearsOf(keypoints.sessions);
  if (!years.length) {
    root.append(h('p', { class: 'battery' }, t(texts.empty)));
    return {};
  }
  const circuits = circuitList(index);

  let before; // the older year
  let now; // the newer year
  let season = []; // the rows of the newer year, in calendar order
  let by = 'loss';
  let sort = 'size';
  let chosen = null; // circuit key, as text
  let turn = 0;

  const valueOf = (row) => row.fade?.[by] ?? null;
  const older = (row) => sameCircuit(keypoints.sessions, row, before);
  const oldValueOf = (row) => older(row)?.fade?.[by] ?? null;
  const wetYears = (row) => [older(row)?.rain && before, row.rain && now].filter(Boolean);
  const amount = (value) => `${fixed(value, DIGITS[by])}\u00a0${UNIT[by]}`; // never split over two lines

  // ---- Page ----------------------------------------------------------------------------

  const lead = h('p', { class: 'lead figures' });
  const basis = h('p', { class: 'basis' });
  const honest = h('p', { class: 'honest' });
  const pickers = Object.fromEntries([['a', texts.older], ['b', texts.newer]].map(([side, text]) => [side,
    h('select', { 'aria-label': t(text), onchange: (event) => chooseYear(side, Number(event.target.value)) },
      (side === 'a' ? years.slice(0, -1) : years.slice(1)).map((year) => h('option', { value: year }, String(year))))]));
  const pair = h('div', { class: 'years', role: 'group', 'aria-label': t(texts.years) },
    mark('a'), pickers.a, h('span', null, t(texts.against)), mark('b'), pickers.b);
  const measures = h('div', { class: 'group', role: 'group', 'aria-label': t(texts.measure) },
    ['loss', 'time'].map((key) => h('button', { type: 'button', 'data-key': key, onclick: () => choose({ by: key }) }, t(texts[key]))));
  const orders = h('div', { class: 'group', role: 'group', 'aria-label': t(texts.order) },
    [['size', texts.bySize], ['calendar', texts.byDate]].map(([key, text]) =>
      h('button', { type: 'button', 'data-key': key, onclick: () => choose({ sort: key }) }, t(text))));
  const table = h('table', { class: 'season-table' });
  const overview = h('section', null, table);

  const title = h('h2', { class: 'detail-title', tabindex: '-1' });
  const figures = h('div', { class: 'pair' });
  const rain = h('p', { class: 'notice' });
  const track = makeTrackView({ label: '', cars: false, onPlace: (s) => s !== null && describe(s), canHover: () => true });
  const here = h('p', { class: 'here', role: 'status' });
  const duel = h('a', { class: 'button duel-link' });
  const drivers = h('div');
  const detail = h('section', { class: 'detail' },
    title, figures, rain,
    h('div', { class: 'map' }, track.root), here,
    h('p', { class: 'basis' }, t(texts.mapHelp)), duel, drivers);

  root.append(h('div', { class: 'battery' },
    h('div', { class: 'overview' },
      h('div', { class: 'opening' }, lead, basis, honest),
      h('div', { class: 'filters' }, years.length > 1 && pair, measures, orders),
      overview),
    detail));

  // ---- Season --------------------------------------------------------------------------

  function drawSeason() {
    pickers.a.value = before;
    pickers.b.value = now;
    setText(honest, put(t(texts.honest), { before }));
    overview.setAttribute('aria-label', put(t(texts.season), { now }));
    // On a wet track the drivers are rarely flat out, so rain would pass for a better car.
    const both = season.filter((row) => valueOf(row) !== null && oldValueOf(row) !== null && !wetYears(row).length);
    const sentence = by === 'loss' ? texts.lead : texts.leadTime;
    setText(lead, put(t(both.length ? sentence : texts.tooFew), {
      now, before, x: amount(median(both.map(valueOf))), y: amount(median(both.map(oldValueOf))),
    }));
    setText(basis, both.length ? put(t(texts.basis), { n: both.length }) : '');
    for (const [group, value] of [[measures, by], [orders, sort]]) {
      for (const button of group.children) button.setAttribute('aria-pressed', String(button.dataset.key === value));
    }

    // Circuits without a value go last, they are not "zero".
    const rows = sort === 'size' ? [...season].sort((p, q) => (valueOf(q) ?? -1) - (valueOf(p) ?? -1)) : season;
    const top = Math.max(1, ...season.flatMap((row) => [valueOf(row) ?? 0, oldValueOf(row) ?? 0])) * 1.05;
    const steps = ticks(0, top, 4);
    const left = (value) => `${(value / top) * 100}%`;
    const lines = () => steps.map((step) => h('i', { style: { left: left(step) } }));

    table.replaceChildren(
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, t(texts.circuit)),
        h('td', { class: 'plot-cell' }, h('div', { class: 'scale figures', 'aria-hidden': 'true' },
          steps.map((step) => h('span', { style: { left: left(step) } }, String(step))))),
        h('th', { scope: 'col' }, mark('a'), ' ', String(before)),
        h('th', { scope: 'col' }, mark('b'), ' ', String(now)))),
      h('tbody', null, rows.map((row) => {
        const [value, old] = [valueOf(row), oldValueOf(row)];
        const cell = (number) => h('td', { class: 'figures' }, number === null ? h('span', { class: 'none' }, t(texts.noData)) : fixed(number, DIGITS[by]));
        const key = String(row.circuit);
        return h('tr', { class: key === chosen ? 'is-chosen' : null, 'data-circuit': key, onclick: () => choose({ circuit: key }, true) },
          h('th', { scope: 'row' }, h('button', { type: 'button', 'aria-current': key === chosen ? 'true' : null }, row.name),
            wetYears(row).length > 0 && h('small', null, put(t(texts.wet), { years: wetYears(row).join(', ') }))),
          h('td', { class: 'plot-cell', 'aria-hidden': 'true' }, h('div', { class: 'range' }, lines(),
            value !== null && old !== null && h('b', { style: { left: left(Math.min(value, old)), width: left(Math.abs(value - old)) } }),
            old !== null && h('span', { class: 'point', style: { left: left(old) } }, mark('a')),
            value !== null && h('span', { class: 'point', style: { left: left(value) } }, mark('b')))),
          cell(old), cell(value));
      })));
  }

  // ---- One circuit ---------------------------------------------------------------------

  let shares = null; // what describe() reads

  function describe(s) {
    if (!shares) return;
    const list = [shares.b, shares.a].filter((year) => year.count).map((year) => put(t(texts.count), {
      n: Math.round(year.list[Math.min(year.list.length - 1, Math.floor((s / END) * year.list.length))] * year.count),
      all: year.count, year: year.year,
    }));
    setText(here, list.length ? put(t(texts.here), { km: km(s, shares.length, 1), list: list.join(', ') }) : '');
  }

  async function lapsIn(circuit, year) {
    const entry = circuit?.sessions.find((session) => session.year === year);
    if (!entry) return { laps: [], rain: false };
    const file = await ctx.data.session(entry.id);
    return { laps: lapsOf(file), rain: Boolean(file.weather?.rain) };
  }

  async function drawDetail() {
    turn += 1;
    const mine = turn;
    const row = season.find((entry) => String(entry.circuit) === chosen);
    detail.classList.add('is-loading');
    try {
      const circuit = circuits.find((entry) => entry.key === chosen);
      const [line, old, recent] = await Promise.all([ctx.data.circuit(chosen), lapsIn(circuit, before), lapsIn(circuit, now)]);
      if (mine !== turn) return;

      setText(title, row.name);
      figures.replaceChildren(...[['a', before, oldValueOf(row)], ['b', now, valueOf(row)]].map(([side, year, value]) =>
        h('p', null, mark(side), h('span', null, String(year)), h('strong', { class: 'figures' }, value === null ? t(texts.noData) : amount(value)))),
        h('p', { class: 'basis' }, t(texts.median)));
      const wet = [old.rain && before, recent.rain && now].filter(Boolean);
      const empty = [!old.laps.length && before, !recent.laps.length && now].filter(Boolean);
      setText(rain, [
        wet.length && put(t(texts.rain), { years: wet.join(', ') }),
        ...empty.map((year) => put(t(texts.noLaps), { year })),
      ].filter(Boolean).join(' '));

      // The same laps the medians use: top ten, clean.
      const top = (laps) => laps.filter((lap) => (lap.pos ?? 99) <= 10 && isClean(lap));
      const share = (laps, year) => ({ year, count: top(laps).length, list: fadeShare(top(laps)) });
      shares = { a: share(old.laps, before), b: share(recent.laps, now), length: line.length };
      track.root.setAttribute('aria-label', put(t(texts.map), { name: row.name }));
      track.setTrack(makeTrack(line));
      track.setMarks([{ s: 0, line: true }]);
      track.setBands(['a', 'b'].flatMap((side) => shareStretches(shares[side].list)
        .map(({ s0, s1, share: part }) => ({ side, s0, s1, opacity: 0.15 + 0.85 * part }))));
      const busiest = shares.b.list.indexOf(Math.max(...shares.b.list));
      describe(((busiest + 0.5) / shares.b.list.length) * END);

      const [oldPole, pole] = [old.laps[0], recent.laps[0]];
      duel.style.display = oldPole && pole ? '' : 'none';
      if (oldPole && pole) {
        setText(duel, put(t(texts.openDuel), { before, now }));
        duel.href = ctx.link('duel', { circuit: chosen, a: lapRef(oldPole), b: lapRef(pole), at: placeOf(pole) });
      }
      drawDrivers(old.laps, recent.laps);
    } catch (error) {
      if (mine !== turn) return;
      console.error(error);
      // Nothing from the previous circuit may stay under the new name.
      setText(title, row.name);
      shares = null;
      figures.replaceChildren();
      drivers.replaceChildren();
      track.setBands([]);
      setText(here, '');
      duel.style.display = 'none';
      setText(rain, t(texts.failed));
    } finally {
      if (mine === turn) detail.classList.remove('is-loading');
    }
  }

  /** The duel opens just before the car starts to slow down. */
  function placeOf(lap) {
    const fade = worstFade(lap);
    return fade ? Math.max(0, Math.round(fade.s0) - 50) : null;
  }

  function drawDrivers(oldLaps, laps) {
    const field = LAP_FIELD[by];
    const of = (lap) => lap?.key?.[field] ?? null;
    const ranked = [...laps].sort((p, q) => (of(q) ?? -1) - (of(p) ?? -1));
    drivers.replaceChildren(laps.length ? h('table', { class: 'drivers' },
      h('caption', null, h('span', null, put(t(texts.drivers), { now })), h('span', { class: 'unit' }, t(texts[by]))),
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, t(texts.driver)),
        h('th', { scope: 'col' }, mark('a'), ' ', String(before)),
        h('th', { scope: 'col' }, mark('b'), ' ', String(now)),
        h('td'))),
      h('tbody', null, ranked.map((lap) => {
        const old = sameDriver(oldLaps, lap);
        const rival = old || oldLaps[0];
        return h('tr', null,
          h('th', { scope: 'row' },
            h('span', { class: 'chip', style: { '--team': safeColor(lap.color) } }), lap.name || lap.code,
            !isClean(lap) && h('small', null, t(texts.unclean))),
          h('td', { class: 'figures' }, of(old) === null ? NONE : fixed(of(old), DIGITS[by])),
          h('td', { class: 'figures' }, of(lap) === null ? NONE : fixed(of(lap), DIGITS[by])),
          h('td', null, rival && h('a', {
            href: ctx.link('duel', { circuit: chosen, a: lapRef(rival), b: lapRef(lap), at: placeOf(lap) }),
            'aria-label': put(t(texts.driverDuel), { name: lap.name || lap.code, before, now }),
          }, t(texts.duel))));
      }))) : '');
  }

  // ---- Choices -------------------------------------------------------------------------

  function read(params) {
    ({ a: before, b: now } = pickYears(years, params.a, params.b));
    season = keypoints.sessions.filter((row) => row.year === now)
      .sort((p, q) => String(p.date).localeCompare(String(q.date)));
    by = params.by === 'time' ? 'time' : 'loss';
    sort = params.sort === 'calendar' ? 'calendar' : 'size';
    const known = season.some((row) => String(row.circuit) === params.circuit);
    const biggest = [...season].sort((p, q) => (valueOf(q) ?? -1) - (valueOf(p) ?? -1))[0];
    chosen = known ? params.circuit : String(biggest.circuit);
  }

  function chooseYear(side, year) {
    choose(pickYears(years, side === 'a' ? year : before, side === 'b' ? year : now, side));
  }

  function choose(patch, move = false) {
    const focused = table.contains(document.activeElement);
    ctx.setParams({ a: before, b: now, by, sort, circuit: chosen, ...patch });
    read(ctx.params);
    drawSeason();
    // The table was redrawn, so the focus is put back where the reader had it.
    if (focused) table.querySelector('[aria-current]')?.focus({ preventScroll: true });
    drawDetail().then(() => {
      // On a narrow screen the circuit is below the list and would open out of sight.
      if (move && matchMedia('(max-width: 900px)').matches) {
        detail.scrollIntoView({ block: 'start' });
        title.focus({ preventScroll: true });
      }
    });
  }

  read(ctx.params);
  drawSeason();
  drawDetail();

  return {
    update(params) { read(params); drawSeason(); drawDetail(); },
    unmount() { turn += 1; track.destroy(); },
  };
}

export default {
  id: 'battery',
  title: { en: 'Battery', ro: 'Baterie' },
  intro: {
    en: 'Where the cars slow down at full throttle, one year against another.',
    ro: 'Unde încetinesc mașinile cu accelerația la podea, un an față de altul.',
  },
  mount,
};
