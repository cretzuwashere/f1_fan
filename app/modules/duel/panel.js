// One side of the duel: what is chosen, who that is, and what the car does at the cursor.
import { h, mark, setText } from '../../core/dom.js';
import { fixed, km, lapTime, put, safeColor } from '../../core/format.js';
import { telemetryAt, worstFade } from '../../core/lap.js';
import texts from './texts.js';

/**
 * on: year(number), session(key), driver(number), lap(number), place(s), action()
 */
export function makePanel(side, { t, on }) {
  const letter = side.toUpperCase();
  const choice = (name, change) => {
    const node = h('select', { 'aria-label': `${t(texts[name])} ${letter}`, onchange: () => change(node.value) });
    return node;
  };
  const year = choice('year', (value) => on.year(Number(value)));
  const session = choice('session', (value) => on.session(value));
  const driver = choice('driver', (value) => on.driver(Number(value)));
  const number = choice('lap', (value) => on.lap(Number(value)));
  const news = h('p', { role: 'status' });
  const action = h('button', { type: 'button', class: 'button', onclick: () => on.action() });
  const status = h('div', { class: 'panel-status' }, news, action);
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
  const fade = h('button', { type: 'button', class: 'panel-fade', onclick: () => target && on.place(target.s0) });

  const root = h('section', { class: `panel panel-${side}`, 'aria-label': `${t(texts.lap)} ${letter}` },
    h('div', { class: 'panel-who' }, mark(side), name, time),
    h('div', { class: 'panel-choice' }, year, session, driver, number),
    status,
    h('div', { class: 'panel-lap' },
      facts,
      h('div', { class: 'live' },
        h('div', { class: 'live-main' }, speed, h('span', { class: 'unit' }, 'km/h')),
        h('div', { class: 'live-row' }, h('span', null, t(texts.gear)), gear),
        h('div', { class: 'live-row' }, h('span', null, t(texts.throttle)), throttle, h('span', { class: 'live-bar' }, bar)),
        h('div', { class: 'live-row' }, h('span', null, t(texts.brake)), brakeText, brake)),
      fade, notes));

  const option = ({ value, text, disabled }) => h('option', { value, disabled }, text);

  /** Options are only replaced when they changed: an open list would close otherwise. */
  function setOptions(select, groups, value) {
    const filled = groups.filter((group) => group.options.length);
    const print = JSON.stringify(filled);
    if (select.dataset.print !== print) {
      select.replaceChildren(...filled.flatMap(({ label, options }) => (
        label ? h('optgroup', { label }, options.map(option)) : options.map(option))));
      select.dataset.print = print;
    }
    select.disabled = !filled.length;
    if (filled.length) select.value = value;
  }

  return {
    root,
    /** years, sessions, drivers: { options, value }; laps: { groups, value }. */
    setChoices({ years, sessions, drivers, laps }) {
      setOptions(year, [years], years.value);
      setOptions(session, [sessions], sessions.value);
      setOptions(driver, [drivers], drivers.value);
      setOptions(number, laps.groups, laps.value);
    },
    /**
     * What the page is doing for this side, and what the reader can do about it.
     * old: the lap below is not the chosen one. closed: there is no driver to choose yet.
     * late: the text may be over in a moment, so it only shows after one.
     */
    setStatus({ text = '', button = '', late = false, old = false, closed = false }) {
      setText(news, text);
      setText(action, button);
      action.style.display = button ? '' : 'none';
      status.style.display = text || button ? '' : 'none';
      status.classList.toggle('is-late', late);
      root.classList.toggle('is-old', old);
      root.classList.toggle('is-closed', closed);
    },
    setLap(next, { label, about, remarks, length }) {
      lap = next;
      setText(name, label);
      setText(time, lapTime(lap.time));
      facts.replaceChildren(
        h('span', { class: 'chip', style: { '--team': safeColor(lap.color) } }),
        about.filter(Boolean).join(' · '));
      notes.replaceChildren(...remarks.filter(Boolean).map((text) => h('li', null, text)));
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
