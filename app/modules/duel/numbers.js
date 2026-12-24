// The comparison as a table: exact figures, and the version a screen reader gets.
import { h, mark } from '../../core/dom.js';
import { NONE, fixed, lapTime, put, signed } from '../../core/format.js';
import texts from './texts.js';

export function numbersTable(t, a, b, names) {
  const row = (label, of, digits, format = (value) => fixed(value, digits)) => {
    const [first, second] = [of(a), of(b)];
    const known = Number.isFinite(first) && Number.isFinite(second);
    return h('tr', null,
      h('th', { scope: 'row' }, label),
      h('td', null, format(first)),
      h('td', null, format(second)),
      h('td', null, known ? signed(second - first, digits) : NONE));
  };
  const key = (field) => (lap) => lap.key?.[field];
  const asPercent = (field) => (lap) => (Number.isFinite(lap.key?.[field]) ? lap.key[field] * 100 : null);
  const share = (value) => (Number.isFinite(value) ? `${fixed(value, 1)}%` : NONE);

  return h('section', { class: 'numbers' },
    h('h2', null, t(texts.numbers)),
    h('table', { class: 'figures' },
      h('thead', null, h('tr', null,
        h('td'),
        h('th', { scope: 'col' }, mark('a'), ' ', names.a),
        h('th', { scope: 'col' }, mark('b'), ' ', names.b),
        h('th', { scope: 'col' }, t(texts.difference)))),
      h('tbody', null,
        row(t(texts.lapTime), (lap) => lap.time, 3, lapTime),
        [0, 1, 2].map((i) => row(put(t(texts.sector), { n: i + 1 }), (lap) => lap.sectors?.[i], 3)),
        row(t(texts.vmax), key('vmax'), 0),
        row(t(texts.vmin), key('vmin'), 0),
        row(t(texts.full), asPercent('full'), 1, share),
        row(t(texts.braking), asPercent('brake'), 1, share),
        row(t(texts.coast), key('coast'), 1),
        row(t(texts.fadeLoss), key('fadeLoss'), 0),
        row(t(texts.fadeTime), key('fadeTime'), 1))));
}
