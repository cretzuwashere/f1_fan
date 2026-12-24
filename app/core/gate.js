// A session that is not on this device yet: say so, and offer to load it, on any page.
import { NotLoaded } from './data.js';
import { h, setText } from './dom.js';
import { put } from './format.js';

const TYPES = {
  FP1: { en: 'practice 1', ro: 'antrenamente 1' }, FP2: { en: 'practice 2', ro: 'antrenamente 2' }, FP3: { en: 'practice 3', ro: 'antrenamente 3' },
  SQ: { en: 'sprint qualifying', ro: 'calificări sprint' }, S: { en: 'sprint', ro: 'sprint' }, Q: { en: 'qualifying', ro: 'calificări' },
  R: { en: 'race', ro: 'cursa' }, T: { en: 'testing', ro: 'teste' },
};
const WORDS = {
  absent: { en: '{name} is not loaded yet.', ro: '{name} nu e încărcată încă.' },
  session: { en: 'This session', ro: 'Sesiunea' },
  load: { en: 'Load it now', ro: 'Încarc-o acum' },
  stop: { en: 'Stop', ro: 'Oprește' },
  working: { en: 'Loading: {done} of {total}', ro: 'Se încarcă: {done} din {total}' },
  waiting: { en: 'The free source asks for a pause of {s} s.', ro: 'Sursa gratuită cere o pauză de {s} s.' },
  failed: {
    en: 'It could not be loaded. Check the connection and try again.',
    ro: 'Nu s-a putut încărca. Verifică legătura la internet și încearcă din nou.',
  },
  nothing: { en: 'The source has no data for this session.', ro: 'Sursa nu are date pentru această sesiune.' },
};

/**
 * The session `key`. When it is absent, `root` shows a button that loads it, and the promise
 * waits for that click. It is rejected with an AbortError when `signal` ends the waiting.
 */
export async function openSession(ctx, key, root, { signal } = {}) {
  try {
    return await ctx.data.timing(key);
  } catch (error) {
    if (!(error instanceof NotLoaded)) throw error;
  }
  const place = await ctx.data.find(key).catch(() => null);
  const name = place ? `${place.meeting.name} ${place.year}, ${TYPES[place.session.type] ? ctx.t(TYPES[place.session.type]) : place.session.type}` : ctx.t(WORDS.session);
  return new Promise((resolve, reject) => {
    let control = null;
    const text = h('p', { role: 'status' }, put(ctx.t(WORDS.absent), { name }));
    const button = h('button', { type: 'button', class: 'button', onclick: toggle }, ctx.t(WORDS.load));
    root.replaceChildren(h('div', { class: 'problem' }, text, button));
    signal?.addEventListener('abort', () => {
      control?.abort();
      reject(signal.reason ?? new DOMException('Left', 'AbortError'));
    }, { once: true });

    function idle(message) {
      control = null;
      setText(text, message);
      setText(button, ctx.t(WORDS.load));
    }

    async function toggle() {
      if (control) { control.abort(); return; }
      control = new AbortController();
      setText(button, ctx.t(WORDS.stop));
      setText(text, put(ctx.t(WORDS.working), { done: 0, total: '…' }));
      try {
        resolve(await ctx.data.load(key, {
          signal: control.signal,
          onProgress({ done, total, wait }) {
            const pause = wait > 1 ? ` ${put(ctx.t(WORDS.waiting), { s: Math.ceil(wait) })}` : '';
            setText(text, put(ctx.t(WORDS.working), { done, total }) + pause);
          },
        }));
      } catch (error) {
        if (error?.name === 'AbortError') idle(put(ctx.t(WORDS.absent), { name }));
        else idle(ctx.t(error?.status === 404 ? WORDS.nothing : WORDS.failed));
      }
    }
  });
}
