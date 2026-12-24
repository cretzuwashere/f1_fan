// One line per module. The first one is the home page.
export default [
  () => import('./modules/library/index.js'),
  () => import('./modules/race/index.js'),
  () => import('./modules/duel/index.js'),
  () => import('./modules/compare/index.js'),
  () => import('./modules/season/index.js'),
  () => import('./modules/battery/index.js'),
  () => import('./modules/facts/index.js'),
];
