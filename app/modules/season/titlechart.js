// The title fight as lines over the rounds: points, or the gap to the leader. Used for the season
// as it was, for other points systems, and for wins added up in the seasons before 2023.
import { svg } from '../../core/dom.js';
import { niceStep } from '../../core/format.js';
import { linePath, makePlot, spread } from '../../core/plot.js';

/**
 * `state()` gives what is drawn now:
 * { entries: [{ id, label, after }], styles, chosen: Set of ids, gap: true for the gap to the leader,
 *   left: points still to be had per row or null, marks: (id, i) => a win there,
 *   ticks: [[i, text]], decided: row or null, words: { out, decided }, pinned: row }.
 */
export function makeTitleChart({ height, name, state, hover, pick }) {
  const top = 26;
  const bottom = 28;
  return makePlot({ height, left: 50, right: 92, top, bottom, name, draw, hover, pick: (value) => pick?.(Math.round(value)) });

  function draw(plot) {
    const { entries, styles, chosen, gap, left, marks, ticks, decided, words, pinned = null } = state();
    const count = Math.max(0, ...entries.map((entry) => entry.after.length));
    if (!count) return;
    const leader = Array.from({ length: count }, (_, i) => Math.max(0, ...entries.map((entry) => entry.after[i] ?? 0)));
    const valueOf = (entry) => entry.after.map((points, i) => (points === null || points === undefined ? null : gap ? points - leader[i] : points));
    const shown = entries.filter((entry) => chosen.has(entry.id));
    const seen = (shown.length ? shown : entries).flatMap(valueOf).filter((value) => value !== null);

    // The gap is drawn as deep as the chosen ones fell behind; whoever is further back leaves the picture.
    const deep = Math.max(gap ? 10 : 1, ...(gap ? seen.map((value) => -value) : [Math.max(...leader)]));
    const step = Math.max(1, niceStep(deep, 5));
    const end = gap ? Math.ceil((deep * 1.04) / step) * step : deep * 1.03;
    plot.scales({ x: [0, Math.max(1, count - 1)], y: gap ? [-end, 0] : [0, end] });
    const { x, y } = plot;
    const values = Array.from({ length: Math.floor(end / step + 1e-9) + 1 }, (_, i) => (gap ? -i * step : i * step));
    plot.axisY(values, (value) => (value < 0 ? `−${-value}` : String(value)));

    const room = (plot.width - plot.left - plot.right) / Math.max(1, count - 1);
    let free = -Infinity;
    for (const [i, text, small] of ticks) {
      plot.back.append(svg('line', { class: small ? 'sn-tick is-small' : 'sn-tick', x1: x(i), x2: x(i), y1: height - bottom, y2: height - bottom + (small ? 3 : 5) }));
      if (small || x(i) - free < Math.max(29, room * 0.9)) continue;
      free = x(i);
      plot.back.append(svg('text', { class: 'plot-tick', x: x(i), y: height - bottom + 19, 'text-anchor': 'middle' }, text));
    }

    // Lines that are too far back must not run over the axis below.
    const box = svg('svg', { x: 0, y: 0, width: plot.width, height: height - bottom });
    plot.inside.append(box);
    const xs = Array.from({ length: count }, (_, i) => i);

    if (left) {
      const edge = xs.map((i) => (gap ? -left[i] : leader[i] - left[i]));
      const line = linePath(xs, edge, x, y);
      box.append(
        svg('path', { class: 'sn-out', d: `${line}L${x(count - 1)} ${height}L${x(0)} ${height}Z` }),
        svg('path', { class: 'sn-out-edge', d: line }));
      // The name of the zone stands where the zone is highest: at the end of the year.
      const at = Math.max(1, Math.round((count - 1) * 0.86));
      if (words?.out && y(edge[at]) < height - bottom - 34) {
        plot.front.append(svg('text', { class: 'sn-note', x: x(count - 1) - 8, y: height - bottom - 10, 'text-anchor': 'end' }, words.out));
      }
    }

    for (const entry of entries) {
      if (!chosen.has(entry.id)) box.append(svg('path', { class: 'plot-line is-back', d: linePath(xs, valueOf(entry), x, y) }));
    }
    for (const entry of [...shown].reverse()) {
      const { color, dash } = styles.get(entry.id) ?? { color: '#8a9199' };
      const own = valueOf(entry);
      box.append(svg('path', { class: 'plot-line', stroke: color, 'stroke-dasharray': dash, d: linePath(xs, own, x, y) }));
    }
    for (const entry of [...shown].reverse()) {
      const { color } = styles.get(entry.id) ?? { color: '#8a9199' };
      valueOf(entry).forEach((value, i) => {
        if (value !== null && marks?.(entry.id, i)) plot.front.append(svg('circle', { class: 'sn-dot', cx: x(i), cy: y(value), r: 4.5, fill: color }));
      });
    }

    if (decided !== null && decided !== undefined) {
      const px = x(decided);
      const right = px > plot.width * 0.6;
      plot.front.append(
        svg('line', { class: 'sn-decided', x1: px, x2: px, y1: 14, y2: height - bottom }),
        svg('text', { class: 'plot-name', x: right ? Math.min(px, plot.width - 4) : px, y: 10, 'text-anchor': right ? 'end' : 'start' }, words.decided));
    }
    if (pinned !== null && pinned !== decided) {
      plot.back.append(svg('line', { class: 'sn-pinned', x1: x(pinned), x2: x(pinned), y1: top, y2: height - bottom }));
    }

    const ends = shown.map((entry) => ({ entry, value: valueOf(entry).findLast((value) => value !== null) ?? 0 }));
    const wanted = ends.map(({ value }) => Math.min(height - bottom, y(value)));
    const placed = spread(wanted, 15, top, height - bottom);
    ends.forEach(({ entry }, k) => {
      const from = plot.width - plot.right;
      const { color, dash } = styles.get(entry.id) ?? { color: '#8a9199' };
      plot.front.append(
        svg('path', { class: 'sn-lead', stroke: color, 'stroke-dasharray': dash ? '3 2' : null, d: `M${from + 3} ${wanted[k].toFixed(1)}L${from + 14} ${placed[k].toFixed(1)}` }),
        svg('text', { class: 'plot-name', x: from + 18, y: placed[k], dy: '0.34em' }, entry.label));
    });
  }
}
