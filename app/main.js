// The shell: menu, address, language. It knows modules only through app/modules.js.
import sources from './modules.js';
import { h } from './core/dom.js';
import { makeData, MissingData } from './core/data.js';
import { buildHash, parseHash } from './core/route.js';

const LANGUAGE_KEY = 'f1fan.lang';
const page = document.getElementById('page');
const menu = document.getElementById('menu');
const languages = document.getElementById('languages');
const footer = document.getElementById('footer');
const data = makeData();

// Storage can be switched off in the browser; the language then lasts until a reload.
const stored = () => { try { return localStorage.getItem(LANGUAGE_KEY); } catch { return null; } };
const store = (value) => { try { localStorage.setItem(LANGUAGE_KEY, value); } catch { /* see above */ } };

let lang = ['en', 'ro'].includes(stored()) ? stored() : (/^ro\b/i.test(navigator.language) ? 'ro' : 'en');
const t = (texts) => texts?.[lang] ?? texts?.en ?? '';

let modules = [];
let current = null; // { module, handle, ctx }
let turn = 0;

const WORDS = {
  broken: { en: 'This page could not be loaded.', ro: 'Pagina aceasta nu s-a putut încărca.' },
  noData: {
    en: 'The lap data is missing. If you run the project yourself, build it with: python -m f1fan build',
    ro: 'Lipsesc datele tururilor. Dacă rulezi proiectul la tine, le generezi cu: python -m f1fan build',
  },
  retry: { en: 'Try again', ro: 'Încearcă din nou' },
  menu: { en: 'Pages', ro: 'Pagini' },
  language: { en: 'Language', ro: 'Limba' },
  and: { en: ' and ', ro: ' și ' },
  unofficial: {
    en: 'Unofficial fan project, not associated with Formula 1. Data from ',
    ro: 'Proiect neoficial, făcut de un fan, fără legătură cu Formula 1. Date de la ',
  },
};

/** Loads every module's entry file. One that fails keeps its place in the menu. */
async function loadModules() {
  const results = await Promise.allSettled(sources.map((source) => source()));
  return results.map((result, i) => {
    if (result.status === 'fulfilled') return result.value.default;
    console.error(result.reason);
    // A file that did not load cannot say its name, so it is read from the import path.
    const id = /modules\/([\w-]+)\//.exec(String(sources[i]))?.[1] || `module-${i + 1}`;
    return { id, title: { en: id }, mount() { throw result.reason; } };
  });
}

function drawFrame(active) {
  document.documentElement.lang = lang;
  menu.setAttribute('aria-label', t(WORDS.menu));
  menu.replaceChildren(...modules.map((module) => h('a', {
    href: buildHash(module.id),
    'aria-current': module.id === active ? 'page' : null,
  }, t(module.title))));
  languages.setAttribute('aria-label', t(WORDS.language));
  languages.replaceChildren(...['ro', 'en'].map((code) => h('button', {
    type: 'button',
    lang: code,
    'aria-pressed': String(code === lang),
    'aria-label': code === 'ro' ? 'Română' : 'English',
    onclick: () => changeLanguage(code),
  }, code.toUpperCase())));
  footer.replaceChildren(
    t(WORDS.unofficial),
    h('a', { href: 'https://openf1.org', rel: 'noopener' }, 'OpenF1'), t(WORDS.and),
    h('a', { href: 'https://github.com/jolpica/jolpica-f1', rel: 'noopener' }, 'Jolpica'), ', ',
    h('a', { href: 'https://creativecommons.org/licenses/by-nc-sa/4.0/', rel: 'noopener license' }, 'CC BY-NC-SA 4.0'), '.',
  );
}

function showProblem(root, error) {
  console.error(error);
  root.replaceChildren(h('div', { class: 'problem', role: 'alert' },
    h('p', null, t(error instanceof MissingData ? WORDS.noData : WORDS.broken)),
    h('button', { type: 'button', class: 'button', onclick: () => open(true) }, t(WORDS.retry))));
}

/** Shows what the address asks for. `fresh` rebuilds the page even if the module stays. */
async function open(fresh = false) {
  const { id, params: asked } = parseHash(location.hash);
  let params = asked;
  const module = modules.find((entry) => entry.id === id) || modules[0];
  if (!module) return;
  if (module.id !== id) {
    // The choices belonged to a page that does not exist, so they are dropped with it.
    params = {};
    history.replaceState(null, '', buildHash(module.id));
  }

  if (!fresh && current?.module === module && current.handle?.update) {
    current.ctx.params = params;
    current.handle.update(params);
    return;
  }

  turn += 1;
  const mine = turn;
  try { current?.handle?.unmount?.(); } catch (error) { console.error(error); }
  drawFrame(module.id);
  document.title = `${t(module.title)} – F1 Fan`;

  const root = h('div', { class: `module module-${module.id}` });
  const ctx = {
    data, lang, t, params,
    setParams(patch) {
      // A module that was left behind while loading must not touch the address.
      if (mine !== turn) return;
      ctx.params = parseHash(buildHash(module.id, { ...ctx.params, ...patch })).params;
      history.replaceState(null, '', buildHash(module.id, ctx.params));
    },
    link: buildHash,
  };
  current = { module, handle: null, ctx };
  page.replaceChildren(h('h1', { class: 'hidden' }, `${t(module.title)}. ${t(module.intro)}`), root);
  try {
    const handle = await module.mount(root, ctx);
    if (mine === turn) current.handle = handle || {};
    else handle?.unmount?.();
  } catch (error) {
    if (mine === turn) showProblem(root, error);
  }
}

function changeLanguage(code) {
  if (code === lang) return;
  lang = code;
  store(code);
  open(true).then(() => languages.querySelector('[aria-pressed="true"]')?.focus());
}

modules = await loadModules();
addEventListener('hashchange', () => open());
open();
