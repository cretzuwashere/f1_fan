// One side of the duel: who, how fast, and what the car does at the cursor.
import { h, mark, setText } from '../../core/dom.js';
import { fixed, km, lapTime, percent, put, safeColor } from '../../core/format.js';
import { telemetryAt, worstFade } from '../../core/lap.js';
import texts from './texts.js';

export function makePanel(side, { t, onYear, onDriver, onPlace }) {
  const letter = side.toUpperCase();
  const year = h('select', { 'aria-label': `${t(texts.year)} ${letter}`, onchange: () => onYear(Number(year.value)) });
  const driver = h('select', { 'aria-label': `${t(texts.driver)} ${letter}`, onchange: () => onDriver(Number(driver.value)) });
  const name = h('span', { class: 'panel-name figures' });
  const time = h('span', { class: 'panel-time figures' });
  const facts = h('p', { class: 'panel-facts' });
  const notes = h('ul', { class: 'panel-notes' });
  const speed = h('span', { class: 'live-speed figures' });
  const gear = h('span', { class: 'live-value figures' });
  const throttle = h('span', { class: 'live-value figures' });
  const bar = h('span', { class: 'live-fill' });
  const brake = h('span', { class: 'live-lamp' });
  const brakeText = h('span', { class: 'live-value figures' });
  let target = null;
  let lap = null;
  const fade = h('button', { type: 'button', class: 'panel-fade', onclick: () => target && onPlace(target.s0) });

  const root = h('section', { class: `panel panel-${side}`, 'aria-label': `${t(texts.lap)} ${letter}` },
    h('div', { class: 'panel-who' }, mark(side), name, time),
    h('div', { class: 'panel-choice' }, year, driver),
    facts,
    h('div', { class: 'live' },
      h('div', { class: 'live-main' }, speed, h('span', { class: 'unit' }, 'km/h')),
      h('div', { class: 'live-row' }, h('span', null, t(texts.gear)), gear),
      h('div', { class: 'live-row' }, h('span', null, t(texts.throttle)), throttle, h('span', { class: 'live-bar' }, bar)),
      h('div', { class: 'live-row' }, h('span', null, t(texts.brake)), brakeText, brake)),
    fade, notes);

  return {
    root,
    setChoices(sessions, session, laps, chosen) {
      year.replaceChildren(...sessions.map((entry) => h('option', { value: entry.year }, String(entry.year))));
      year.value = session.year;
      driver.replaceChildren(...laps.map((entry) => h('option', { value: entry.driver },
        `P${entry.pos ?? '–'} ${entry.code} ${lapTime(entry.time)}`)));
      driver.value = chosen.driver;
    },
    setLap(next, label, session, length) {
      lap = next;
      setText(name, label);
      setText(time, lapTime(lap.time));
      const compound = lap.compound && String(lap.compound).toLowerCase();
      const tyre = compound && (lap.tyreAge == null
        ? compound
        : put(t([texts.newTyre, texts.oneLapTyre][lap.tyreAge] || texts.tyre), { name: compound, n: lap.tyreAge }));
      facts.replaceChildren(
        h('span', { class: 'chip', style: { '--team': safeColor(lap.color) } }),
        [lap.name, lap.team, lap.phase, tyre].filter(Boolean).join(' · '));
      notes.replaceChildren(...[
        session.weather?.rain && t(texts.rain),
        lap.yellow && t(texts.yellow),
        lap.lost >= 0.05 && put(t(texts.lost), { p: percent(lap.lost) }),
      ].filter(Boolean).map((text) => h('li', null, text)));
      target = worstFade(lap);
      fade.disabled = !target;
      setText(fade, target
        ? put(t(texts.worst), { v: Math.round(target.v0 - target.v1), km: km(target.s0, length) })
        : t(texts.noFade));
    },
    show(s) {
      const now = telemetryAt(lap, s);
      setText(speed, fixed(now?.speed));
      setText(gear, now?.gear === 0 ? 'N' : fixed(now?.gear));
      setText(throttle, now?.throttle == null ? '–' : `${Math.round(now.throttle)}%`);
      bar.style.transform = `scaleX(${(now?.throttle ?? 0) / 100})`;
      setText(brakeText, now?.brake == null ? '–' : t(now.brake ? texts.on : texts.off));
      brake.classList.toggle('is-on', now?.brake === 1);
    },
  };
}
