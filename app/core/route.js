// The address is the only saved state: #/duel?circuit=10&a=2025-4&b=2026-63

export function parseHash(hash) {
  const text = String(hash || '').replace(/^#\/?/, '');
  const cut = text.indexOf('?');
  const id = (cut < 0 ? text : text.slice(0, cut)).replace(/\/+$/, '');
  const params = Object.fromEntries(new URLSearchParams(cut < 0 ? '' : text.slice(cut + 1)));
  return { id, params };
}

export function buildHash(id, params = {}) {
  const kept = Object.entries(params).filter(([, value]) => value !== null && value !== undefined && value !== '');
  const query = new URLSearchParams(kept.map(([key, value]) => [key, String(value)])).toString();
  return `#/${id}${query ? `?${query}` : ''}`;
}

/** A number from the address, or null when it is missing, malformed or out of range. */
export function numberParam(value, min, max) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : null;
}
