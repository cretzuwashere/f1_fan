// What OpenF1 lacks and Jolpica has: race ("year/round") → tables of Jolpica, named as in its addresses.
// "laps/1" is that lap alone, "laps" the whole race. Found on 2026-12-24 by comparing the two.
// In neither of them: Q1 of Hadjar (Miami 2026) and Lawson (Mexico 2026), pit lists of sprints, and the
// time of the nine cars that came through the pit lane on lap 1 of Mexico 2026.
const PITS = ['pitstops'];
const FIRST = ['laps/1'];

export const HOLES = {
  '2023/1': PITS, '2023/2': PITS, '2023/3': [...PITS, ...FIRST], '2023/4': [...PITS, ...FIRST], '2023/5': PITS, '2023/6': PITS,
  '2023/7': FIRST, '2023/9': FIRST, '2023/12': FIRST, '2023/13': FIRST, '2023/14': ['laps'], '2023/15': FIRST, '2023/16': FIRST,
  '2023/17': FIRST, '2023/18': FIRST, '2023/19': FIRST,
  '2024/3': FIRST, '2024/4': ['laps/2', 'laps/3'], '2024/5': FIRST, '2024/7': FIRST, '2024/8': FIRST, '2024/10': FIRST, '2024/11': FIRST,
  '2024/12': FIRST, '2024/13': FIRST, '2024/15': FIRST, '2024/17': FIRST, '2024/19': FIRST, '2024/20': FIRST, '2024/21': FIRST,
  '2024/22': FIRST,
  // The row called lap 1 is lap 24 or 25 here, and the laps before it are lost.
  '2025/6': ['laps', ...PITS],
  '2026/1': PITS, '2026/12': ['laps/3', 'laps/4'], '2026/21': FIRST, '2026/22': ['laps', ...PITS],
};
