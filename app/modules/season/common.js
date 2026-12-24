// What the views of the season page share: names of places, small controls, lists with bars.
import { h } from '../../core/dom.js';
import { driverStyles, lineColor } from '../../core/marks.js';
import { safeColor } from '../../core/format.js';

/** Fans say "at Monza", so races are named by the place wherever the source has another word for it. */
const PLACES = {
  'Monte Carlo': 'Monaco', Catalunya: 'Barcelona', 'Spa-Francorchamps': 'Spa', Hungaroring: 'Budapest', Madring: 'Madrid',
  'Yas Marina Circuit': 'Abu Dhabi', 'Mexico City': { en: 'Mexico City', ro: 'Ciudad de Mexico' }, Interlagos: 'Interlagos',
};
export const placeName = (place, t) => {
  const known = PLACES[place] ?? place;
  return typeof known === 'string' ? known : t(known);
};

/** Three letters for the head of a column, as on television. */
const CODES = {
  Bahrain: 'BHR', 'Saudi Arabian': 'KSA', Australian: 'AUS', Azerbaijan: 'AZE', Miami: 'MIA', Monaco: 'MON', Spanish: 'ESP', Canadian: 'CAN',
  Austrian: 'AUT', British: 'GBR', Hungarian: 'HUN', Belgian: 'BEL', Dutch: 'NED', Italian: 'ITA', Singapore: 'SGP', Japanese: 'JPN',
  Qatar: 'QAT', 'United States': 'USA', 'Mexico City': 'MEX', 'São Paulo': 'SAO', 'Las Vegas': 'LVG', 'Abu Dhabi': 'ABU', Chinese: 'CHN',
  'Emilia Romagna': 'EMI', Barcelona: 'BAR',
};
export const shortName = (name) => String(name ?? '').replace(/ Grand Prix.*$/, '');
export const raceCode = (name) => CODES[shortName(name)] ?? shortName(name).normalize('NFD').replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase();

/** Like replaceChildren, but leaves out what is not there. */
export const fill = (box, ...children) => box.replaceChildren(
  ...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));

/** Buttons of which one is pressed. `options`: [[value, text], ...]. */
export function choice(label, options, value, onpick) {
  const box = h('div', { class: 'group sn-choice', role: 'group', 'aria-label': label },
    options.map(([key, text]) => h('button', {
      type: 'button', 'data-key': key, 'aria-pressed': String(key === value), onclick: () => { box.set(key); onpick(key); },
    }, text)));
  box.set = (key) => { for (const button of box.children) button.setAttribute('aria-pressed', String(button.dataset.key === String(key))); };
  return box;
}

/** A choice with its name in front of it. */
export const named = (text, ...controls) => h('div', { class: 'sn-named' }, h('span', { class: 'sn-soft' }, text), controls);

/** The colours of drivers (by code) and teams (by name): the second car of a team is dashed. */
export function stylesOf(season) {
  const styles = driverStyles(season.drivers.map((d) => ({ num: d.code, team: d.team, color: d.color })));
  for (const team of season.teams) styles.set(team.name, { color: lineColor(team.color), dash: null });
  return styles;
}

export const chip = (color) => h('span', { class: 'chip', 'aria-hidden': 'true', style: { '--team': safeColor(color) } });

/** A name with the colour of the team in front; teams have a name only, drivers a code too. */
export const nameOf = (entry, full = true) => h('span', { class: 'who' }, chip(entry.color), full ? entry.name : entry.id ?? entry.code);

/** The line of a driver in the legend and the table: colour, and dashed for the second car. */
export const lineKey = ({ color, dash }) => h('i', { class: 'sn-key', 'aria-hidden': 'true', style: { 'border-top': `3px ${dash ? 'dashed' : 'solid'} ${color}` } });

/** A ranking as bars: rows of { entry, value, text, href }. */
export function barList(title, rows, { note = null, top = Math.max(1, ...rows.map((row) => row.value)) } = {}) {
  return h('section', { class: 'sn-bars' },
    h('h3', null, title), note && h('p', { class: 'sn-small' }, note),
    h('ol', null, rows.map(({ entry, value, text = String(value) }) => h('li', null,
      h('span', { class: 'sn-bar-name', title: entry.name }, nameOf(entry)),
      h('span', { class: 'sn-bar-room', 'aria-hidden': 'true' },
        h('span', { class: 'sn-bar', style: { width: `${(value / top) * 100}%`, background: lineColor(entry.color) } })),
      h('b', { class: 'figures' }, text)))));
}

/** One figure with its name and an explanation. */
export const tile = (label, value, note) => h('div', { class: 'sn-tile' },
  h('dt', null, label), h('dd', null, h('strong', null, value), note && h('span', null, note)));
