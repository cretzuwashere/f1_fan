// The track as a ribbon with two lanes: lap A on the left, lap B on the right. Two cars a
// tenth apart are four metres apart, less than a pixel here; lanes keep both visible.
import { svg, markShape } from './dom.js';
import { cornerSpots, fitTrack, nearestPlace, pointAt, screenPoint, trackPath, turnTrack } from './track.js';
import { END } from './lap.js';

const SIDE = { a: 1, b: -1 };

/**
 * onPlace(s, event) is called for a press or drag, and for plain pointing when `canHover()`.
 * `label` names the picture for screen readers.
 */
export function makeTrackView({ label, cars = true, onPlace = null, canHover = () => false }) {
  const ribbon = svg('path', { class: 'track-ribbon' });
  const divider = svg('path', { class: 'track-divider' });
  const bandLayer = svg('g');
  const cornerLayer = svg('g');
  const markLayer = svg('g');
  const makeCar = (side) => {
    const text = svg('text', { class: 'car-label', 'text-anchor': 'middle', dy: '0.35em' });
    const shape = svg('g', { class: `car car-${side}` }, markShape(side, 7));
    return { shape, text };
  };
  const car = cars ? { a: makeCar('a'), b: makeCar('b') } : null;
  const root = svg('svg', { class: 'track', role: 'img', 'aria-label': label },
    ribbon, divider, bandLayer, cornerLayer, markLayer,
    car && [car.a.text, car.b.text, car.a.shape, car.b.shape]);

  let upright = null; // the track with north up
  let track = null; // the same, or turned to fit the box
  let view = null;
  let lane = 5;
  let bands = [];
  let marks = [];
  let corners = [];
  const places = { a: 0, b: 0 };

  function drawBands() {
    bandLayer.replaceChildren(...bands.map((band) => svg('path', {
      class: `track-band band-${band.side}`,
      d: trackPath(track, view, band.s0, band.s1, SIDE[band.side] * lane),
      'stroke-opacity': band.opacity ?? 1,
      'stroke-width': lane * 1.5,
    })));
  }

  function drawMarks() {
    markLayer.replaceChildren(...marks.flatMap(({ s, text, line }) => {
      const [x1, y1] = screenPoint(track, view, s, lane * 2.4);
      const [x2, y2] = screenPoint(track, view, s, -lane * 2.4);
      const [tx, ty] = screenPoint(track, view, s, -lane * 2.4 - 12);
      return [
        svg('line', { class: line ? 'track-line' : 'track-tick', x1, y1, x2, y2 }),
        text && svg('text', { class: 'track-text', x: tx, y: ty, dy: '0.35em', 'text-anchor': 'middle' }, text),
      ].filter(Boolean);
    }));
  }

  function drawCorners() {
    const taken = marks.filter((mark) => mark.text).map(({ s }) => screenPoint(track, view, s, -lane * 2.4 - 12));
    cornerLayer.replaceChildren(...cornerSpots(track, view, corners, { offset: lane * 2 + 11, taken })
      .map(({ x, y, text }) => svg('text', { class: 'track-text track-corner', x, y, dy: '0.35em', 'text-anchor': 'middle' }, text)));
  }

  function moveCar(side, s) {
    places[side] = s;
    if (!view || !car) return;
    const [x, y] = screenPoint(track, view, s, SIDE[side] * lane);
    car[side].shape.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    // A name is wider than tall, so it stands further away when it sits beside the track.
    const aside = Math.abs(pointAt(track, s).nx);
    const [lx, ly] = screenPoint(track, view, s, SIDE[side] * (lane + 20 + 22 * aside));
    // Near the edge the name is pushed back in, or half of it would be cut off.
    const inside = Math.min(root.clientWidth - 28, Math.max(28, lx));
    car[side].text.setAttribute('transform', `translate(${inside.toFixed(2)} ${ly.toFixed(2)})`);
  }

  function draw() {
    const { clientWidth: width, clientHeight: height } = root;
    if (!upright || !width || !height) return;
    lane = width < 480 ? 4 : 5;
    root.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const padding = cars ? 46 : 28;
    // North stays up unless a quarter turn makes the track clearly bigger (Yas Marina is
    // a tall strip, screens are wide).
    const turned = turnTrack(upright);
    const gain = fitTrack(turned, width, height, padding).scale / fitTrack(upright, width, height, padding).scale;
    track = gain > 1.25 ? turned : upright;
    view = fitTrack(track, width, height, padding);
    const line = `${trackPath(track, view)}Z`;
    ribbon.setAttribute('d', line);
    ribbon.setAttribute('stroke-width', lane * 4);
    divider.setAttribute('d', line);
    drawBands();
    drawMarks();
    drawCorners();
    moveCar('a', places.a);
    moveCar('b', places.b);
  }

  const observer = new ResizeObserver(draw);
  observer.observe(root);

  if (onPlace) {
    let held = false;
    const place = (event, reach) => {
      if (!view) return;
      const box = root.getBoundingClientRect();
      const [x, y] = view.toMetres(event.clientX - box.left, event.clientY - box.top);
      const found = nearestPlace(track, x, y);
      if (found.distance * view.scale <= reach) onPlace(Math.min(found.s, END), event);
    };
    root.classList.add('is-active');
    root.addEventListener('pointerdown', (event) => {
      held = true;
      root.setPointerCapture(event.pointerId);
      place(event, 60);
    });
    root.addEventListener('pointermove', (event) => {
      if (held) place(event, Infinity);
      else if (event.pointerType === 'mouse' && canHover()) place(event, 28);
    });
    const release = (event) => {
      if (held) onPlace(null, event);
      held = false;
    };
    root.addEventListener('pointerup', release);
    root.addEventListener('pointercancel', release);
  }

  return {
    root,
    setTrack(next) {
      upright = next;
      // Lets the style sheet give a wide track a low box and a tall one a high box.
      root.style.setProperty('--ratio', ((next.maxX - next.minX) / (next.maxY - next.minY || 1)).toFixed(3));
      draw();
    },
    setBands(next) { bands = next; if (view) drawBands(); },
    setMarks(next) { marks = next; if (view) { drawMarks(); drawCorners(); } },
    /** Corner numbers: [{ n, letter, s }] as in the circuit file. */
    setCorners(next) { corners = next || []; if (view) drawCorners(); },
    setNames(a, b) { car.a.text.textContent = a; car.b.text.textContent = b; },
    moveCar,
    destroy() { observer.disconnect(); },
  };
}
