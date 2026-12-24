import test from 'node:test';
import assert from 'node:assert/strict';

import { lapTicks, linePath, scale, spread } from '../../app/core/plot.js';
import { driverStyles, lineColor, tyre } from '../../app/core/marks.js';

test('plot: a scale goes there and back', () => {
  const x = scale(1, 58, 40, 640);
  assert.equal(x(1), 40);
  assert.equal(x(58), 640);
  assert.ok(Math.abs(x.invert(x(23)) - 23) < 1e-9);
  assert.equal(scale(5, 5, 0, 100)(5), 0);
});

test('plot: a line is broken where a value is missing, not drawn across', () => {
  const same = (value) => value;
  assert.equal(linePath([1, 2, 3, 4], [5, null, 7, 8], same, same), 'M1.0 5.0M3.0 7.0L4.0 8.0');
  assert.equal(linePath([1, 2], [0, 0], same, same), 'M1.0 0.0L2.0 0.0');
});

test('plot: labels keep their distance and their order, and stay inside', () => {
  const placed = spread([50, 52, 51, 200], 14, 0, 210);
  const sorted = [...placed].sort((p, q) => p - q);
  for (let i = 1; i < sorted.length; i += 1) assert.ok(sorted[i] - sorted[i - 1] >= 14 - 1e-9);
  assert.ok(placed[0] < placed[2] && placed[2] < placed[1]);
  assert.ok(Math.max(...placed) <= 210);
});

test('plot: lap axis starts at the first lap and has no crowded second mark', () => {
  assert.deepEqual(lapTicks(1, 58, 6), [1, 10, 20, 30, 40, 50]);
  assert.deepEqual(lapTicks(1, 3, 8), [1, 2, 3]);
});

test('marks: a dark team colour becomes visible, a light one stays', () => {
  assert.equal(lineColor('#F47600'), '#f47600');
  assert.notEqual(lineColor('#101040'), '#101040');
  assert.equal(lineColor('red; background: url(x)'), '#8a9199');
});

test('marks: team mates share the colour and differ in the dash', () => {
  const styles = driverStyles([
    { num: 1, team: 'A', color: '#F47600' }, { num: 2, team: 'B', color: '#27F4D2' }, { num: 3, team: 'A', color: '#F47600' },
  ]);
  assert.equal(styles.get(1).color, styles.get(3).color);
  assert.equal(styles.get(1).dash, null);
  assert.ok(styles.get(3).dash);
  assert.equal(tyre('SOMETHING').letter, '?');
});
