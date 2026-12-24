// Facts about who was where: the finish, the lead, places won and lost. Each maker gets a session
// from read.js and stays silent (returns nothing) where the data does not carry the sentence.
import { seen } from './engine.js';
import { best, known, range } from './read.js';
import { CARS, DRIVERS, GPS, KM, LAPS, METRES, PASSES, PLACES, RACES, SECONDS, TIMES, capital, each, names, nth, say } from './words.js';

/** "3rd" and "locul 3". */
const at = (n) => say(nth(n), `locul ${n}`);
const fromGrid = (S, car) => (car.grid === 0
  ? say('started from the pit lane', 'a pornit de la boxe')
  : say(`started ${nth(car.grid)}`, `a pornit de pe locul ${car.grid}`));
const leadLap = (S) => S.placed.filter((car) => known(car.d.gap));
const lapsDown = (car) => Number(/^\+(\d+) LAP/.exec(car.d.gap ?? '')?.[1] ?? NaN);

/** Which safety car, if any, came out between two laps. */
export function neutralBetween(S, from, to) {
  const flag = S.neutrals.find((f) => f.lap0 !== null && f.lap0 > from && f.lap0 <= to);
  if (!flag) return null;
  return { SC: say('the safety car', 'safety car-ul'), VSC: say('the virtual safety car', 'safety car-ul virtual'), RED: say('a red flag', 'steagul roșu') }[flag.kind];
}

/** Whether the margin is closer or wider than that of every other Grand Prix of the season file; a tie is neither. */
function marginRank(S, margin) {
  if (S.type !== 'R' || !S.row) return null;
  const others = S.season.rounds.filter((r) => r.type === 'R' && r !== S.row).map((r) => r.margin);
  if (others.length < 9 || !others.every(known)) return null;
  return { closest: others.every((m) => m > margin), widest: others.every((m) => m < margin), n: others.length + 1 };
}

export const finish = {
  'finish.metres'(S) {
    const { winner, second } = S;
    if (!S.distance || !second || winner.penalty !== 0 || second.penalty !== 0 || !known(second.d.gap) || second.d.gap > 5) return null;
    const last = second.lap(S.laps)?.t;
    if (!last) return null;
    const metres = second.d.gap * (S.km * 1000 / last);
    const gap = SECONDS(second.d.gap);
    const rank = marginRank(S, second.d.gap);
    return {
      value: second.d.gap, side: 'low', about: [winner.code, second.code], link: S.link,
      text: metres < 5
        ? say(`After ${KM(S.distance)}, ${winner.name} won by ${gap}: less than the length of a car.`, `După ${KM(S.distance)}, ${winner.name} a câștigat cu un avans de ${gap}: mai puțin de o lungime de mașină.`)
        : say(`After ${KM(S.distance)}, ${winner.name} won by ${gap}: ${METRES(metres)} of asphalt.`, `După ${KM(S.distance)}, ${winner.name} a câștigat cu un avans de ${gap}: ${METRES(metres)} de asfalt.`),
      detail: rank?.closest
        ? say(`The closest finish of the ${GPS(rank.n).en} of ${S.year}. The distance is worked out from the average speed of the last lap; ${second.name} was second.`, `Cea mai strânsă sosire din cele ${GPS(rank.n).ro} din ${S.year}. Distanța e calculată din viteza medie a ultimului tur; pe locul 2, ${second.name}.`)
        : say(`At the average speed of the last lap. Second: ${second.name}.`, `La viteza medie din ultimul tur. Pe locul 2: ${second.name}.`),
    };
  },

  'finish.per-km'(S) {
    const { winner, second } = S;
    if (!S.distance || !second || !known(second.d.gap) || second.d.gap < 8) return null;
    const gap = second.d.gap;
    const rank = marginRank(S, gap);
    return {
      value: gap, about: [winner.code, second.code], link: S.link,
      text: say(`${winner.name} won by ${SECONDS(gap)}: on average ${SECONDS(gap / S.distance, 2)} for every kilometre of the race.`, `${winner.name} a câștigat cu un avans de ${SECONDS(gap)}: în medie, ${SECONDS(gap / S.distance, 2)} la fiecare kilometru de cursă.`),
      detail: rank?.widest ? say(`The biggest margin of the ${rank.n} Grands Prix of ${S.year}.`, `Cel mai mare avans din cele ${GPS(rank.n).ro} din ${S.year}.`) : say(`Second: ${second.name}.`, `Pe locul 2: ${second.name}.`),
    };
  },

  'finish.pair'(S) {
    const list = leadLap(S);
    const pairs = list.slice(2).map((car, i) => ({ car, ahead: list[i + 1], gap: car.d.gap - list[i + 1].d.gap }))
      .filter(({ car, ahead }) => car.penalty === 0 && ahead.penalty === 0 && car.pos === ahead.pos + 1);
    const pair = best(pairs, (p) => -p.gap);
    if (!pair || pair.gap > 0.5) return null;
    const { car, ahead, gap } = pair;
    return {
      value: gap, side: 'low', about: [ahead.code, car.code], link: S.link,
      text: say(`After ${LAPS(S.laps).en}, ${SECONDS(gap)} decided who was ${nth(ahead.pos)}: ${ahead.name}, not ${car.name}.`, `După ${LAPS(S.laps).ro}, ${at(ahead.pos).ro} s-a hotărât la ${SECONDS(gap)}: ${ahead.name}, nu ${car.name}.`),
      detail: gap < 0.1 ? say('A blink of an eye takes longer: at least a tenth of a second.', 'Un clipit durează mai mult: cel puțin o zecime de secundă.') : null,
    };
  },

  'finish.podium'(S) {
    const third = S.placed[2];
    if (third?.pos !== 3 || !known(third.d.gap)) return null;
    const three = S.placed.slice(0, 3);
    return {
      value: third.d.gap, side: 'low', about: three.map((c) => c.code), link: S.link,
      text: say(`The whole podium finished within ${SECONDS(third.d.gap)}: ${names(three.map((c) => c.name)).en}.`, `Tot podiumul a încăput în ${SECONDS(third.d.gap)}: ${names(three.map((c) => c.name)).ro}.`),
    };
  },

  'finish.ten'(S) {
    const tenth = S.placed[9];
    if (tenth?.pos !== 10 || !known(tenth.d.gap)) return null;
    const lanes = (S.stops ?? []).map((p) => p.lane).filter(known).sort((a, b) => a - b);
    const lane = lanes[lanes.length >> 1];
    return {
      value: tenth.d.gap, side: 'low', about: [S.winner.code, tenth.code], link: S.link,
      text: say(`After ${LAPS(S.laps).en}, the first ten finished within ${SECONDS(tenth.d.gap, 1)}.`, `După ${LAPS(S.laps).ro}, primele zece mașini au sosit în ${SECONDS(tenth.d.gap, 1)}.`),
      detail: lane > tenth.d.gap ? say(`One trip through the pit lane took longer that day: ${SECONDS(lane, 1)}.`, `O trecere pe la boxe a durat mai mult în ziua aceea: ${SECONDS(lane, 1)}.`) : null,
    };
  },

  'finish.unlapped-few'(S) {
    const full = leadLap(S).length;
    if (S.placed.length < 8 || full >= S.placed.length / 2) return null;
    return {
      value: full, side: 'low', about: leadLap(S).map((c) => c.code), link: S.link,
      text: say(`Only ${CARS(full).en} drove the full ${LAPS(S.laps).en}. The other ${S.placed.length - full} with a place were at least one lap down.`, `Doar ${CARS(full).ro} ${full === 1 ? 'a' : 'au'} făcut toate cele ${LAPS(S.laps).ro}. Celelalte ${S.placed.length - full} din clasament au pierdut cel puțin un tur.`),
    };
  },

  'finish.unlapped-all'(S) {
    if (S.placed.length < 12 || leadLap(S).length < S.placed.length) return null;
    const last = S.placed.at(-1);
    return {
      value: S.placed.length, about: [last.code], link: S.link,
      text: say(`Not one lapped car at the finish: all ${S.placed.length} drove the full distance.`, `Niciun tur pierdut la sosire: toate cele ${CARS(S.placed.length).ro} au făcut distanța întreagă.`),
      detail: say(`The last of them, ${last.name}, was ${SECONDS(last.d.gap, 1)} behind.`, `Pe ultimul loc, ${last.name}, la ${SECONDS(last.d.gap, 1)}.`),
    };
  },

  'finish.void'(S) {
    const list = leadLap(S).slice(0, 10);
    const hole = best(list.slice(1).map((car, i) => ({ car, ahead: list[i], gap: car.d.gap - list[i].d.gap })), (p) => p.gap);
    if (!hole || hole.gap < 8 || hole.ahead === S.winner) return null;
    const { car, ahead, gap } = hole;
    const quick = S.timed.length >= 10 ? S.timed[0] : null;
    const times = quick && Math.floor(gap / quick.stop);
    return {
      value: gap, about: [ahead.code, car.code], link: S.link,
      text: say(`Between ${ahead.name} in ${nth(ahead.pos)} and ${car.name} in ${nth(car.pos)} there were ${SECONDS(gap, 1)}.`, `Între ${ahead.name}, ${at(ahead.pos).ro}, și ${car.name}, ${at(car.pos).ro}, au fost ${SECONDS(gap, 1)}.`),
      detail: times > 2 ? say(`Time for ${times} tyre changes, one after another, at the pace of the quickest one ${S.allTimed ? 'of the race' : 'with a known time'} (${SECONDS(quick.stop, 1)}).`, `Timp de ${times}${times >= 20 ? ' de' : ''} schimburi de pneuri la rând, în ritmul celui mai rapid ${S.allTimed ? 'din cursă' : 'cu timp cunoscut'} (${SECONDS(quick.stop, 1)}).`) : null,
    };
  },

  'finish.laps-down'(S) {
    const last = best(S.placed.filter((car) => car.d.status === 'finished' && lapsDown(car) > 1), lapsDown);
    if (!last || !S.km) return null;
    const behind = lapsDown(last);
    return {
      value: behind, about: [last.code, S.winner.code], link: S.link,
      text: say(`${last.name} was classified ${LAPS(behind).en} down: ${S.winner.name} drove ${KM(behind * S.km)} more.`, `${last.name} apare în clasament la ${LAPS(behind).ro} în urmă: ${S.winner.name} a mers cu ${KM(behind * S.km)} mai mult.`),
    };
  },

  'finish.one-two'(S) {
    const { winner, second } = S;
    if (!second || !winner.team || winner.team !== second.team || !known(second.d.gap)) return null;
    const often = seen(S.type, 'finish.one-two');
    return {
      value: 1, about: [winner.code, second.code], link: S.link,
      text: say(`First and second for ${winner.team}: ${winner.name} ahead of ${second.name} by ${SECONDS(second.d.gap)}.`, `Dublă ${winner.team}: ${winner.name}, apoi ${second.name}, la ${SECONDS(second.d.gap)}.`),
      detail: often && S.type === 'R' ? say(`In ${often.k} of the ${often.n} races from ${often.from} to ${often.to} in this app one team did that.`, `În ${often.k} din cele ${RACES(often.n).ro} din ${often.from}–${often.to} aflate în aplicație, o echipă a reușit asta.`) : null,
    };
  },

  'finish.teams'(S) {
    const ten = S.placed.slice(0, 10);
    if (ten.length < 10 || ten.some((car) => !car.team)) return null;
    const teams = new Set(ten.map((car) => car.team)).size;
    if (teams < 8) return null;
    return {
      value: teams, about: ten.map((c) => c.code), link: S.link,
      text: say(`${teams} different teams shared the first ten places.`, `${teams} echipe diferite și-au împărțit primele zece locuri.`),
    };
  },

  'finish.pairs'(S) {
    const ten = S.placed.slice(0, 10);
    if (ten.length < 10 || ten.some((car) => !car.team)) return null;
    const teams = [...new Set(ten.map((car) => car.team))];
    if (teams.length !== 5) return null;
    return {
      value: 1, about: ten.map((c) => c.code), link: S.link,
      text: say('Ten places, five teams: everyone in the first ten finished there together with a team mate.', 'Zece locuri, cinci echipe: în primele zece au intrat doar echipe complete, cu ambele mașini.'),
      detail: names(teams),
    };
  },
};

export const lead = {
  'lead.robbed'(S) {
    if (!S.leadersKnown || S.wonAfterwards) return null;
    const own = S.led(S.winner);
    const top = best(S.cars.filter((car) => car !== S.winner), S.led);
    const laps = top ? S.led(top) : 0;
    if (!own || laps <= own) return null;
    const rows = S.cars.map((car) => ({ car, n: S.led(car) })).filter((r) => r.n).sort((a, b) => b.n - a.n);
    return {
      value: (laps - own) / S.laps, about: [top.code, S.winner.code], link: S.link,
      text: own === 1
        ? say(`${top.name} led ${laps} of the ${LAPS(S.laps).en}. ${S.winner.name} led one: the last.`, `${top.name} a condus ${laps} din cele ${LAPS(S.laps).ro}. ${S.winner.name} a condus unul singur: ultimul.`)
        : say(`${top.name} led ${laps} of the ${LAPS(S.laps).en}, ${S.winner.name} only ${own}. The last one was among them.`, `${top.name} a condus ${laps} din cele ${LAPS(S.laps).ro}, ${S.winner.name} doar ${own}. Printre ele, și ultimul.`),
      draw: { type: 'bars', rows: rows.slice(0, 5).map(({ car, n }) => ({ label: car.code, value: n, color: car.color, strong: car === S.winner })), note: say('laps led', 'tururi în frunte') },
    };
  },

  'lead.late'(S) {
    if (!S.leadersKnown || S.wonAfterwards) return null;
    const first = range(1, S.laps).find((n) => S.leader(n) === S.winner);
    if (first < S.laps * 0.5) return null;
    const others = [...new Set(range(1, first - 1).map((n) => S.leader(n).name))];
    return {
      value: (S.laps - first) / S.laps, side: 'low', about: [S.winner.code], link: S.link,
      text: say(`${S.winner.name} crossed the line in the lead for the first time on lap ${first} of ${S.laps}.`, `${S.winner.name} a trecut prima dată linia pe primul loc abia în turul ${first} din ${S.laps}.`),
      detail: say(`Until then: ${names(others).en}.`, `Până atunci: ${names(others).ro}.`),
    };
  },

  'lead.every'(S) {
    if (!S.leadersKnown || S.wonAfterwards || S.led(S.winner) !== S.laps) return null;
    const often = seen(S.type, 'lead.every');
    return {
      value: 1, about: [S.winner.code], link: S.link,
      text: say(`${S.winner.name} led at the end of every one of the ${LAPS(S.laps).en}.`, `${S.winner.name} a condus la finalul fiecăruia dintre cele ${LAPS(S.laps).ro}.`),
      detail: often && S.type === 'R' ? say(`That happened in ${often.k} of the ${often.n} races from ${often.from} to ${often.to} in this app.`, `S-a întâmplat în ${often.k} din cele ${RACES(often.n).ro} din ${often.from}–${often.to} aflate în aplicație.`) : null,
    };
  },

  'lead.many'(S) {
    if (!S.leadersKnown) return null;
    const rows = S.cars.map((car) => ({ car, n: S.led(car) })).filter((r) => r.n).sort((a, b) => b.n - a.n);
    if (rows.length < 3) return null;
    return {
      value: rows.length, about: rows.map((r) => r.car.code), link: S.link,
      text: say(`${DRIVERS(rows.length).en} led at least one lap: ${names(rows.map((r) => r.car.name)).en}.`, `${DRIVERS(rows.length).ro} au condus cel puțin un tur: ${names(rows.map((r) => r.car.name)).ro}.`),
      draw: { type: 'bars', rows: rows.map(({ car, n }) => ({ label: car.code, value: n, color: car.color, strong: car === S.winner })), note: say('laps led', 'tururi în frunte') },
    };
  },

  'lead.changes'(S) {
    if (!S.leadersKnown) return null;
    const changes = range(2, S.laps).filter((n) => S.leader(n) !== S.leader(n - 1)).length;
    if (changes < 3) return null;
    return {
      value: changes / S.laps, about: [S.winner.code], link: S.link,
      text: say(`From one lap to the next, the lead changed ${TIMES(changes).en}.`, `De la un tur la altul, conducerea s-a schimbat ${TIMES(changes).ro}.`),
      detail: say(`About once every ${LAPS(Math.round(S.laps / changes)).en}, pit stops included.`, `Cam o dată la ${LAPS(Math.round(S.laps / changes)).ro}, cu tot cu opririle la boxe.`),
    };
  },

  'lead.pole-lost'(S) {
    const pole = S.cars.find((car) => car.grid === 1);
    const place = pole?.lap(1)?.pos;
    if (!known(place) || place < 3) return null;
    return {
      value: place, about: [pole.code], link: S.link,
      text: say(`${pole.name} started first and ended the opening lap ${nth(place)}.`, `${pole.name} a pornit de pe primul loc și a încheiat primul tur pe locul ${place}.`),
      detail: pole.pos === null ? say('No finish either.', 'Fără loc la sosire.') : say(`At the flag: ${nth(pole.pos)}.`, `La sosire: ${at(pole.pos).ro}.`),
    };
  },

  'lead.fallen'(S) {
    if (!S.leadersKnown) return null;
    const car = best(S.home.filter((c) => c.pos > 5 && S.led(c) > 0), (c) => c.pos + S.led(c) / 1000);
    if (!car) return null;
    const laps = S.led(car);
    return {
      value: car.pos, about: [car.code], link: S.link,
      text: say(`${car.name} led ${LAPS(laps).en} and finished ${nth(car.pos)}.`, `${car.name} a condus ${LAPS(laps).ro} și a terminat pe locul ${car.pos}.`),
    };
  },

  'lead.retired'(S) {
    if (!S.leadersKnown) return null;
    const car = best(S.cars.filter((c) => c.d.status === 'dnf' && S.led(c) > 2), S.led);
    if (!car) return null;
    const laps = S.led(car);
    return {
      value: laps / S.laps, about: [car.code], link: S.link,
      text: say(`${car.name} led ${LAPS(laps).en} and never saw the flag.`, `${car.name} a condus ${LAPS(laps).ro} și nu a mai ajuns la sosire.`),
      detail: say(`Out after ${LAPS(car.done).en} of ${S.laps}.`, `Abandon după ${LAPS(car.done).ro} din ${S.laps}.`),
    };
  },

  'lead.from-behind'(S) {
    const { winner } = S;
    if (!winner || S.wonAfterwards) return null;
    const low = best(winner.laps.filter((lap) => known(lap.pos) && lap.n < S.laps), (lap) => lap.pos + lap.n / 1000);
    if (!low || low.pos < 5) return null;
    return {
      value: low.pos, about: [winner.code], link: S.link,
      text: say(`At the end of lap ${low.n}, ${winner.name} was ${nth(low.pos)}. At the end of lap ${S.laps}, 1st.`, `La finalul turului ${low.n}, ${winner.name} era pe locul ${low.pos}. La finalul turului ${S.laps}, pe locul 1.`),
      draw: { type: 'line', values: range(1, S.laps).map((n) => winner.lap(n)?.pos ?? null), marks: [low.n], note: say('place, lap by lap', 'locul, tur cu tur') },
    };
  },

  'lead.melted'(S) {
    const { winner, second } = S;
    if (!S.has('positions') || !second || !known(second.d.gap) || winner.penalty !== 0 || second.penalty !== 0) return null;
    const leads = range(1, S.laps - 1).filter((n) => S.leader(n) === winner && S.order(n)[1]).map((n) => ({ n, gap: S.order(n)[1].lap(n).gap }));
    const top = best(leads.filter((l) => known(l.gap)), (l) => l.gap);
    if (!top || top.gap < 8 || second.d.gap > top.gap / 3) return null;
    const why = neutralBetween(S, top.n, S.laps);
    return {
      value: top.gap - second.d.gap, about: [winner.code, second.code], link: S.link,
      text: say(`On lap ${top.n}, ${winner.name} led by ${SECONDS(top.gap, 1)}. At the flag, ${SECONDS(second.d.gap, 1)} were left.`, `În turul ${top.n}, ${winner.name} avea un avans de ${SECONDS(top.gap, 1)}. La sosire mai rămăseseră ${SECONDS(second.d.gap, 1)}.`),
      detail: why ? say(`In between came ${why.en}.`, `Între timp a apărut ${why.ro}.`) : null,
    };
  },

  'lead.shadow'(S) {
    if (!S.leadersKnown) return null;
    const second = (car) => car.laps.filter((lap) => lap.pos === 2).length;
    const car = best(S.cars.filter((c) => c !== S.winner && S.led(c) === 0), second);
    if (!car || second(car) < S.laps * 0.4) return null;
    return {
      value: second(car) / S.laps, about: [car.code], link: S.link,
      text: say(`${car.name} spent ${LAPS(second(car)).en} in second place and not one in first.`, `${car.name} a stat ${LAPS(second(car)).ro} pe locul 2 și niciunul pe locul 1.`),
      detail: car.pos === null ? null : say(`At the flag: ${nth(car.pos)}.`, `La sosire: ${at(car.pos).ro}.`),
    };
  },
};

const ladder = (S, from, to) => ({ type: 'places', n: Math.max(S.starters.length, from, to), from, to });

export const place = {
  'place.climb'(S) {
    if (!S.has('grid')) return null;
    const gain = (car) => S.start(car) - car.pos;
    const car = best(S.home.filter((c) => S.start(c) !== null && !(c === S.winner && S.past)), gain);
    if (!car || gain(car) < 4) return null;
    const passes = S.passes?.filter((o) => o.by === car.num).length;
    return {
      value: gain(car), about: [car.code], link: S.link,
      text: say(`${car.name} ${fromGrid(S, car).en} and finished ${nth(car.pos)}.`, `${car.name} ${fromGrid(S, car).ro} și a terminat pe locul ${car.pos}.`),
      detail: passes ? say(`${capital(PASSES(passes).en)} on the road, not counting the first lap.`, `${capital(PASSES(passes).ro)} pe pistă, fără primul tur.`) : null,
      draw: ladder(S, S.start(car), car.pos),
    };
  },

  'place.fall'(S) {
    if (!S.has('grid')) return null;
    const loss = (car) => car.pos - car.grid;
    const car = best(S.home.filter((c) => c.grid > 0), loss);
    if (!car || loss(car) < 5) return null;
    return {
      value: loss(car), about: [car.code], link: S.link,
      text: say(`${car.name} started ${nth(car.grid)} and finished ${nth(car.pos)}.`, `${car.name} a pornit de pe locul ${car.grid} și a terminat pe locul ${car.pos}.`),
      draw: ladder(S, car.grid, car.pos),
    };
  },

  'place.launch'(S) {
    if (!S.has('grid', 'positions')) return null;
    const gain = (car) => S.start(car) - car.lap(1).pos;
    const car = best(S.starters.filter((c) => c.grid > 0 && known(c.lap(1)?.pos)), gain);
    if (!car || gain(car) < 4) return null;
    return {
      value: gain(car), about: [car.code], link: S.link,
      text: say(`One lap was enough for ${car.name} to go from ${nth(car.grid)} to ${nth(car.lap(1).pos)}.`, `Un singur tur, și ${car.name} era deja pe locul ${car.lap(1).pos}, după start de pe ${car.grid}.`),
      detail: car.pos === null ? say('It did not end with a finish.', 'La sosire n-a mai ajuns.') : say(`At the flag: ${nth(car.pos)}.`, `La sosire: ${at(car.pos).ro}.`),
      draw: ladder(S, car.grid, car.lap(1).pos),
    };
  },

  'place.comeback'(S) {
    if (!S.has('positions')) return null;
    const low = (car) => best(car.laps.filter((lap) => known(lap.pos) && lap.n < S.laps), (lap) => lap.pos + lap.n / 1000);
    const gain = (car) => low(car).pos - car.pos;
    const car = best(S.home.filter((c) => c !== S.winner && low(c)), gain);
    if (!car || gain(car) < 7) return null;
    const lap = low(car);
    return {
      value: gain(car), about: [car.code], link: S.link,
      text: say(`${car.name} was ${nth(lap.pos)} at the end of lap ${lap.n} and finished ${nth(car.pos)}.`, `${car.name} era pe locul ${lap.pos} la finalul turului ${lap.n} și a terminat pe locul ${car.pos}.`),
      draw: { type: 'line', values: range(1, S.laps).map((n) => car.lap(n)?.pos ?? null), marks: [lap.n], note: say('place, lap by lap', 'locul, tur cu tur') },
    };
  },

  'place.statue'(S) {
    if (!S.has('positions')) return null;
    const runs = S.cars.flatMap((car) => {
      const list = [];
      for (const lap of car.laps) {
        const last = list.at(-1);
        if (last && last.pos === lap.pos && last.to === lap.n - 1) last.to = lap.n;
        else if (known(lap.pos) && lap.pos > 1) list.push({ car, pos: lap.pos, from: lap.n, to: lap.n });
      }
      return list;
    });
    const run = best(runs, (r) => r.to - r.from);
    const laps = run ? run.to - run.from + 1 : 0;
    if (laps < S.laps * 0.4) return null;
    return {
      value: laps / S.laps, about: [run.car.code], link: S.link,
      text: say(`${run.car.name} was ${nth(run.pos)} for ${LAPS(laps).en} in a row, from lap ${run.from} to lap ${run.to}.`, `${run.car.name} a stat pe locul ${run.pos} timp de ${LAPS(laps).ro} la rând, din turul ${run.from} până în turul ${run.to}.`),
    };
  },

  'place.same'(S) {
    if (!S.has('grid')) return null;
    const same = S.home.filter((car) => car.grid > 0 && car.grid === car.pos);
    if (same.length < 3) return null;
    return {
      value: same.length, about: same.map((c) => c.code), link: S.link,
      text: say(`After ${LAPS(S.laps).en}, ${CARS(same.length).en} finished exactly where they had started.`, `După ${LAPS(S.laps).ro}, ${CARS(same.length).ro} au terminat exact pe locul de pe care porniseră.`),
      detail: each(names(same.map((c) => `${c.name} (${c.pos})`)), (t) => `${t}.`),
    };
  },

  'place.frozen'(S) {
    if (!S.has('grid')) return null;
    const first = S.placed.findIndex((car, i) => car.pos !== i + 1 || car.grid !== i + 1);
    const run = first < 0 ? S.placed.length : first;
    if (run < 2) return null;
    return {
      value: run, about: S.placed.slice(0, run).map((c) => c.code), link: S.link,
      text: say(`The first ${run} finished in the order of the grid.`, `Primele ${run} mașini au terminat în ordinea de pe grilă.`),
      detail: say(`${names(S.placed.slice(0, run).map((c) => c.name)).en}.`, `${names(S.placed.slice(0, run).map((c) => c.name)).ro}.`),
    };
  },

  'place.tour'(S) {
    if (!S.has('positions')) return null;
    const visited = (car) => new Set(car.laps.map((lap) => lap.pos).filter(known));
    const car = best(S.cars, (c) => visited(c).size);
    const all = car ? [...visited(car)].sort((a, b) => a - b) : [];
    if (all.length < 8) return null;
    return {
      value: all.length, about: [car.code], link: S.link,
      text: say(`${car.name} ended laps in ${PLACES(all.length).en}, anything from ${nth(all[0])} to ${nth(all.at(-1))}.`, `${car.name} a trecut linia pe ${PLACES(all.length).ro} diferite, de la ${all[0]} la ${all.at(-1)}.`),
      draw: { type: 'line', values: range(1, S.laps).map((n) => car.lap(n)?.pos ?? null), marks: [], note: say('place, lap by lap', 'locul, tur cu tur') },
    };
  },
};
