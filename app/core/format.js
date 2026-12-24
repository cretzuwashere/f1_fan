// Numbers are written the way timing screens write them, with a point, in both languages.

export const NONE = '–';
const MINUS = '−';

const missing = (value) => value === null || value === undefined || !Number.isFinite(value);

/** 78.518 -> "1:18.518" */
export function lapTime(seconds) {
  if (missing(seconds)) return NONE;
  const ms = Math.round(seconds * 1000);
  const minutes = Math.floor(ms / 60000);
  const rest = ((ms % 60000) / 1000).toFixed(3);
  return minutes ? `${minutes}:${rest.padStart(6, '0')}` : rest;
}

export function fixed(value, digits = 0) {
  if (missing(value)) return NONE;
  const text = Math.abs(value).toFixed(digits);
  // Never "-0.0": a rounded zero has no direction.
  return value < 0 && Number(text) !== 0 ? MINUS + text : text;
}

export function signed(value, digits = 0) {
  if (missing(value)) return NONE;
  const text = fixed(value, digits);
  return value > 0 && Number(text) !== 0 ? `+${text}` : text;
}

export function percent(share) {
  return missing(share) ? NONE : `${Math.round(share * 100)}%`;
}

/** Place on the ruler (0 to 10000) as kilometres from the line. */
export function km(s, length, digits = 2) {
  return missing(s) ? NONE : ((s / 10000) * length / 1000).toFixed(digits);
}

/** Round axis steps: 1, 2 or 5 times a power of ten, at most `count` of them. */
export function niceStep(span, count) {
  const rough = span / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(rough));
  const unit = [1, 2, 5, 10].find((step) => step * power >= rough * 0.999);
  return unit * power;
}

export function ticks(from, to, count) {
  if (!(to > from)) return [from];
  const step = niceStep(to - from, count);
  const result = [];
  for (let i = Math.ceil(from / step - 1e-9); i * step <= to + step * 1e-9; i += 1) {
    result.push(Number((i * step).toPrecision(12)));
  }
  return result;
}

/** Team colours come from the data, so only a plain hex colour is let through. */
export function safeColor(color) {
  return /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#8a9199';
}

/** Fills {name} style places in a text. */
export const put = (text, values) => text.replace(/\{(\w+)\}/g, (all, key) => values[key] ?? all);

/** Middle value of the known numbers, or null when there are none. */
export function median(values) {
  const known = values.filter((value) => !missing(value)).sort((p, q) => p - q);
  if (!known.length) return null;
  const half = known.length >> 1;
  return known.length % 2 ? known[half] : (known[half - 1] + known[half]) / 2;
}