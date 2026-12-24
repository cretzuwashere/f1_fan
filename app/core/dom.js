// Small helpers for building the page. Text always goes in as text nodes, never as HTML,
// so nothing that comes from a data file can become markup.

const SVG = 'http://www.w3.org/2000/svg';

function fill(node, props, children) {
  for (const [name, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'style') for (const [key, rule] of Object.entries(value)) node.style.setProperty(key, rule);
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

export const h = (tag, props, ...children) => fill(document.createElement(tag), props, children);
export const svg = (tag, props, ...children) => fill(document.createElementNS(SVG, tag), props, children);

/** Writes only when the text changed: this runs for every frame of the race. */
export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/** Loads the style sheet that lives next to a module, once, before the module draws. */
const sheets = new Map();
export function useStyle(url) {
  const href = String(url);
  if (!sheets.has(href)) {
    sheets.set(href, new Promise((done) => {
      // A missing style sheet makes the page plain, not broken, so an error is let through.
      document.head.append(h('link', { rel: 'stylesheet', href, onload: done, onerror: done }));
    }));
  }
  return sheets.get(href);
}

/** The mark of a lap: circle for A, diamond for B. The second cue next to colour. */
export function mark(side) {
  return svg('svg', { class: `mark mark-${side}`, viewBox: '-8 -8 16 16', 'aria-hidden': 'true' }, markShape(side, 6));
}

export function markShape(side, size) {
  if (side === 'a') return svg('circle', { r: size });
  const d = size * 1.25;
  return svg('path', { d: `M0 ${-d}L${d} 0L0 ${d}L${-d} 0Z` });
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
