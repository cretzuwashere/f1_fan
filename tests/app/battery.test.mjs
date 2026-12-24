import assert from 'node:assert/strict';
import test from 'node:test';

import texts from '../../app/modules/battery/texts.js';
import { pickYears, sameCircuit, yearsOf } from '../../app/modules/battery/years.js';

const YEARS = [2023, 2024, 2025, 2026];

test('years come from the rows, oldest first', () => {
  assert.deepEqual(yearsOf([{ year: 2026 }, { year: 2024 }, { year: 2026 }, { year: 2023 }]), [2023, 2024, 2026]);
  assert.deepEqual(yearsOf([]), []);
});

test('by default the newest year meets the one before', () => {
  for (const asked of [[], ['x', '1999'], [undefined, '2026'], ['2026', '2026']]) {
    assert.deepEqual(pickYears(YEARS, ...asked), { a: 2025, b: 2026 });
  }
  assert.deepEqual(pickYears([2023, 2026]), { a: 2023, b: 2026 });
  assert.deepEqual(pickYears([2026]), { a: 2025, b: 2026 });
});

test('any two years can be asked for, the older one first', () => {
  assert.deepEqual(pickYears(YEARS, '2023', '2026'), { a: 2023, b: 2026 });
  assert.deepEqual(pickYears(YEARS, '2023', '2024'), { a: 2023, b: 2024 });
  assert.deepEqual(pickYears(YEARS, '2026', '2024'), { a: 2023, b: 2024 });
  assert.deepEqual(pickYears(YEARS, '2023', '2023'), { a: 2023, b: 2024 });
});

test('the year just chosen stays and the other one makes room', () => {
  assert.deepEqual(pickYears(YEARS, 2025, 2024, 'a'), { a: 2025, b: 2026 });
  assert.deepEqual(pickYears(YEARS, 2024, 2024, 'b'), { a: 2023, b: 2024 });
  assert.deepEqual(pickYears(YEARS, 2023, 2026, 'a'), { a: 2023, b: 2026 });
  assert.deepEqual(pickYears(YEARS, 2026, 2026, 'a'), { a: 2025, b: 2026 });
});

test('a circuit is found in the other year, or not at all', () => {
  const rows = [{ year: 2025, circuit: 6, id: 'x' }, { year: 2026, circuit: 10 }];
  assert.equal(sameCircuit(rows, { circuit: 6 }, 2025).id, 'x');
  assert.equal(sameCircuit(rows, { circuit: 10 }, 2025), null);
});

test('the headline names both years', () => {
  for (const text of [texts.lead, texts.leadTime]) {
    for (const lang of ['en', 'ro']) assert.match(text[lang], /\{now\}.*\{x\}.*\{before\}.*\{y\}/);
  }
});
