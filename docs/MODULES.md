# How the app is put together

A static page: no build step, no server code, no account. Everything is an ES module, so
GitHub Pages can serve the repository as it is.

```
index.html            the page
app/main.js           shell: menu, routing, language
app/modules.js        the list of modules, one line each
app/core/             shared by all modules; knows nothing about any of them
app/modules/<id>/     one folder per module; modules never import each other
data/                 files made by `python -m f1fan build` (see DATA-FORMAT.md)
```

## Adding a module

1. Create `app/modules/<id>/index.js`:

```js
export default {
  id: 'duel',                                // also the address: #/duel
  title: { en: 'Duel', ro: 'Duel' },
  intro: { en: 'Two laps, one track.', ro: 'Două tururi, aceeași pistă.' },
  async mount(root, ctx) {                   // draw into root
    return { update(params) {}, unmount() {} };  // both optional
  },
};
```

2. Add one line to `app/modules.js`:

```js
() => import('./modules/duel/index.js'),
```

Nothing else changes. A module that fails to load shows an error in its own page and the
others keep working.

## What a module gets in `ctx`

| Member | Use |
|---|---|
| `ctx.data` | `index()`, `session(id)`, `circuit(key)`, `keypoints()`: promises, each file loaded once; and all of [TIMING-FORMAT.md](TIMING-FORMAT.md) |
| `ctx.params` | the choices in the address, as an object of strings |
| `ctx.setParams(patch)` | changes the address without remounting, so every view can be shared as a link |
| `ctx.link(id, params)` | the address of another module: the only way modules refer to each other |
| `ctx.t(texts)` | picks the language from `{ en, ro }` |
| `ctx.lang` | `'en'` or `'ro'` |

Numbers in the interface come from `data/` or from a session loaded by the reader. A module may
compute a view of them (`model.js`, no drawing in it, with tests), but a definition used twice
(what counts as a fade or as a clean lap, say) belongs in `app/core` or in the Python package.

Charts use `app/core/plot.js`, signs for tyres, flags and teams `app/core/marks.js`. A page that
needs a session shows `openSession` from `app/core/gate.js`, which offers to load it.
