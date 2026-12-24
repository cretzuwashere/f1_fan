// The best few facts for a page that has room for no more: never two of the same kind, and as long
// as there is a choice from different families and about different people.
import { GOOD, familyOf, kindOf } from './engine.js';
import { sessionFacts } from './index.js';

/** Up to `count` facts out of a list that is sorted by weight. `least` is the weight they need. */
export function pick(facts, count = 3, { least = GOOD } = {}) {
  const chosen = [];
  const good = facts.filter((fact) => fact.weight >= least);
  const kinds = () => new Set(chosen.map(kindOf));
  const families = () => new Set(chosen.map(familyOf));
  const people = () => new Set(chosen.flatMap((fact) => fact.about));
  const rules = [
    (fact) => !families().has(familyOf(fact)) && !fact.about.some((code) => people().has(code)),
    (fact) => !families().has(familyOf(fact)),
    (fact) => !kinds().has(kindOf(fact)),
  ];
  for (const rule of rules) {
    for (const fact of good) {
      if (chosen.length >= count) break;
      if (!chosen.includes(fact) && !kinds().has(kindOf(fact)) && rule(fact)) chosen.push(fact);
    }
  }
  return chosen.sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
}

/** The three best facts of a session. `options` as for sessionFacts: history, season, circuit, keypoints. */
export const bestThree = (timing, options = {}) => pick(sessionFacts(timing, options), 3);
