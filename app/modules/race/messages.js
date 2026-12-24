// Race control writes in capitals and in its own language. Here its usual sentences become short
// ones, in English and Romanian; a sentence that is not known stays as it was written.

const REASONS = [
  [/TRACK LIMIT/, { en: 'track limits', ro: 'limitele pistei' }],
  [/^CAUSING A COLLISION/, { en: 'causing a collision', ro: 'a provocat un contact' }],
  [/^IMPEDING/, { en: 'impeding another car', ro: 'a încurcat alt pilot' }],
  [/^LEAVING THE TRACK .*ADVANTAGE/, { en: 'gained an advantage off the track', ro: 'a câștigat un avantaj în afara pistei' }],
  [/^FORCING ANOTHER (DRIVER|CAR) OFF/, { en: 'forced another car off the track', ro: 'a scos alt pilot de pe pistă' }],
  [/^(YELLOW FLAG INFRINGEMENT|FAILING TO SLOW UNDER YELLOW|OVERTAKING UNDER YELLOW)/, { en: 'yellow flag rules', ro: 'n-a respectat steagul galben' }],
  [/^RED FLAG INFRINGEMENT/, { en: 'red flag rules', ro: 'n-a respectat steagul roșu' }],
  [/^SAFETY CAR .*INFRINGEMENT/, { en: 'safety car rules', ro: 'abatere în spatele safety carului' }],
  [/^(VIRTUAL SAFETY CAR|VSC) INFRINGEMENT/, { en: 'virtual safety car rules', ro: 'abatere sub safety car virtual' }],
  [/^SPEEDING IN THE PIT LANE/, { en: 'speeding in the pit lane', ro: 'viteză prea mare la boxe' }],
  [/^PIT LANE INFRINGEMENT/, { en: 'pit lane rules', ro: 'abatere la boxe' }],
  [/^(UNSAFE RELEASE|RELEASING IN UNSAFE)/, { en: 'unsafe release from the pits', ro: 'plecare periculoasă de la boxe' }],
  [/^UNSAFE CONDITION/, { en: 'car in an unsafe condition', ro: 'mașină în stare periculoasă' }],
  [/^FALSE START/, { en: 'false start', ro: 'start greșit' }],
  [/^STARTING PROCEDURE INFRINGEMENT/, { en: 'start procedure', ro: 'procedura de start' }],
  [/MAXIMUM DELTA TIME/, { en: 'too slow on a lap back', ro: 'prea lent pe turul de revenire' }],
  [/PRACTICE START INFRINGEMENT/, { en: 'practice start in the wrong place', ro: 'start de probă în loc nepermis' }],
  [/ESCAPE ROAD INSTRUCTIONS/, { en: 'did not rejoin as instructed', ro: 'n-a revenit pe pistă cum se cere' }],
  [/CROSSING THE LINE AT PIT/, { en: 'crossed the pit lane line', ro: 'a călcat linia de la boxe' }],
  [/^LEAVING PIT EXIT ON RED/, { en: 'left the pits on a red light', ro: 'a ieșit de la boxe pe roșu' }],
  [/^FAILING TO FOLLOW RACE DIRECTOR/, { en: 'did not follow the race director', ro: 'n-a urmat indicațiile directorului de cursă' }],
  [/^FAILING TO SERVE TIME PENALTY/, { en: 'penalty not served correctly', ro: 'penalizare executată greșit' }],
  [/^REJOINING UNSAFELY/, { en: 'unsafe return to the track', ro: 'revenire periculoasă pe pistă' }],
  [/^MOVING UNDER BRAKING/, { en: 'moving under braking', ro: 'schimbare de linie la frânare' }],
  [/^MORE THAN ONE CHANGE OF DIRECTION/, { en: 'more than one change of line', ro: 'a schimbat linia de mai multe ori' }],
  [/^DRIVING ERRATICALLY/, { en: 'erratic driving', ro: 'pilotaj imprevizibil' }],
  [/^DRIVING UNNECESSARILY SLOWLY/, { en: 'driving too slowly', ro: 'a mers inutil de lent' }],
  [/^DANGEROUS DRIVING/, { en: 'dangerous driving', ro: 'pilotaj periculos' }],
  [/^IGNORING BLUE FLAGS/, { en: 'ignored blue flags', ro: 'a ignorat steagurile albastre' }],
  [/^DOUBLE YELLOW/, { en: 'double yellow flag', ro: 'dublu steag galben' }],
];

function reasonOf(text) {
  if (!text) return { en: '', ro: '' };
  const clean = text.replace(/ \([\d:]+\)$/, '').trim();
  const known = REASONS.find(([test]) => test.test(clean));
  // An unknown reason stays readable: small letters, in the language of the source.
  return known ? { en: `: ${known[1].en}`, ro: `: ${known[1].ro}` } : { en: `: ${clean.toLowerCase()}`, ro: `: ${clean.toLowerCase()}` };
}

/** "CARS 31 (OCO), 30 (LAW) AND 4 (NOR)" -> OCO, LAW and NOR */
function carsOf(text) {
  const codes = [...text.matchAll(/\d+ \(([A-Z]{3})\)/g)].map((match) => match[1]);
  const join = (and) => (codes.length > 1 ? `${codes.slice(0, -1).join(', ')} ${and} ${codes.at(-1)}` : codes[0] ?? '');
  return { en: join('and'), ro: join('și') };
}

const SEEN = [
  [/^NOTED$/, { en: 'noted', ro: 'incident notat' }],
  [/^UNDER INVESTIGATION$/, { en: 'under investigation', ro: 'în investigație' }],
  [/^(REVIEWED )?NO FURTHER (INVESTIGATION|ACTION)$/, { en: 'no further action', ro: 'fără urmări' }],
  [/^WILL BE INVESTIGATED AFTER/, { en: 'will be looked at afterwards', ro: 'se analizează la final' }],
];

const CARS = String.raw`CARS? (\d+ \([A-Z]{3}\)(?:(?:,| AND|, AND) \d+ \([A-Z]{3}\))*)`;
const turnText = (n) => (n ? { en: `, turn ${n}`, ro: `, virajul ${n}` } : { en: '', ro: '' });
const both = (en, ro) => ({ en, ro });

const RULES = [
  [new RegExp(`^(?:(?:S?Q\\d|PIT LANE) )?(?:TURN (\\d+) )?INCIDENT INVOLVING ${CARS} (NOTED|UNDER INVESTIGATION|(?:REVIEWED )?NO FURTHER (?:INVESTIGATION|ACTION)|WILL BE INVESTIGATED AFTER THE \\w+)(?: \\(\\d+\\))?(?: - (.+))?$`), ([, turn, cars, seen, why]) => {
    const [who, at, reason, state] = [carsOf(cars), turnText(turn), reasonOf(why), SEEN.find(([test]) => test.test(seen))[1]];
    return both(`${who.en}${at.en}, ${state.en}${reason.en}`, `${who.ro}${at.ro}, ${state.ro}${reason.ro}`);
  }],
  [new RegExp(`^PENALTY SERVED - (?:(\\d+) SECOND )?.*?${CARS}(?: \\(\\d+\\))?(?: - (.+))?$`), ([, s, cars]) => {
    const who = carsOf(cars).en;
    return s ? both(`${who} served the ${s} s penalty`, `${who} a executat penalizarea de ${s} s`) : both(`${who} served the penalty`, `${who} a executat penalizarea`);
  }],
  [new RegExp(`^(\\d+) SECOND TIME PENALTY FOR ${CARS}(?: \\(\\d+\\))?(?: - (.+))?$`), ([, s, cars, why]) => {
    const [who, reason] = [carsOf(cars), reasonOf(why)];
    return both(`${s} s penalty for ${who.en}${reason.en}`, `Penalizare de ${s} s pentru ${who.ro}${reason.ro}`);
  }],
  [new RegExp(`^(DRIVE THROUGH|\\d+ SECOND STOP.+?GO) PENALTY FOR ${CARS}(?: \\(\\d+\\))?(?: - (.+))?$`), ([, kind, cars, why]) => {
    const [who, reason, drive] = [carsOf(cars), reasonOf(why), kind === 'DRIVE THROUGH'];
    return both(`${drive ? 'Drive-through' : 'Stop-and-go'} penalty for ${who.en}${reason.en}`, `Penalizare ${drive ? 'drive-through' : 'stop-and-go'} pentru ${who.ro}${reason.ro}`);
  }],
  [new RegExp(`^${CARS} (?:TIME ([\\d:.]+)|LAP(?: \\d+)?) DELETED - (.+?)(?: AT TURN (\\d+))?(?: LAP (\\d+))?(?: [\\d:]+)?(?: \\(.+\\))?$`), ([, cars, time, why, turn]) => {
    const [who, reason, at] = [carsOf(cars).en, reasonOf(why), turnText(turn)];
    return both(`${who} loses the lap${time ? ` of ${time}` : ''}${reason.en}${at.en}`, `${who}: tur anulat${time ? ` (${time})` : ''}${reason.ro}${at.ro}`);
  }],
  [new RegExp(`^${CARS} (?:TIME ([\\d:.]+)|LAP(?: \\d+)?) (?:WILL BE )?REINSTATED`), ([, cars, time]) => {
    const who = carsOf(cars).en;
    return both(`${who} gets the lap${time ? ` of ${time}` : ''} back`, `${who} își primește turul înapoi${time ? ` (${time})` : ''}`);
  }],
  [new RegExp(`^BLACK AND WHITE FLAG FOR ${CARS}(?: - (.+))?$`), ([, cars, why]) => {
    const [who, reason] = [carsOf(cars), reasonOf(why)];
    return both(`Black and white flag for ${who.en}${reason.en}`, `Steag alb-negru pentru ${who.ro}${reason.ro}`);
  }],
  [new RegExp(`^WAVED BLUE FLAG FOR ${CARS}`), ([, cars]) => both(`Blue flag for ${carsOf(cars).en}`, `Steag albastru pentru ${carsOf(cars).ro}`)],
  [/^DOUBLE YELLOW IN TRACK SECTOR (\d+)/, ([, n]) => both(`Double yellow flag, marshal post ${n}`, `Dublu steag galben, postul ${n}`)],
  [/^YELLOW IN TRACK SECTOR (\d+)/, ([, n]) => both(`Yellow flag, marshal post ${n}`, `Steag galben, postul ${n}`)],
  [/^CLEAR IN TRACK SECTOR (\d+)/, ([, n]) => both(`Track clear, marshal post ${n}`, `Pistă liberă, postul ${n}`)],
  [/^YELLOW IN PIT LANE/, () => both('Yellow flag in the pit lane', 'Steag galben la boxe')],
  [/^TRACK SURFACE SLIPPERY IN TRACK SECTOR (\d+)/, ([, n]) => both(`Slippery track, marshal post ${n}`, `Pistă alunecoasă, postul ${n}`)],
  [/^TRACK CLEAR/, () => both('Track clear', 'Pistă liberă')],
  [/^GREEN LIGHT - PIT EXIT OPEN|^PIT EXIT OPEN/, () => both('Pit exit open', 'Ieșirea de la boxe e deschisă')],
  [/^PIT EXIT CLOSED/, () => both('Pit exit closed', 'Ieșirea de la boxe e închisă')],
  [/^PIT LANE ENTRY (OPEN|CLOSED)/, ([, how]) => (how === 'OPEN' ? both('Pit entry open', 'Intrarea la boxe e deschisă') : both('Pit entry closed', 'Intrarea la boxe e închisă'))],
  [/^RED FLAG/, () => both('Red flag', 'Steag roșu')],
  [/^CHEQUERED FLAG/, () => both('Chequered flag', 'Steagul în carouri')],
  [/^FIRST CAR TO TAKE THE FLAG - CAR \d+ \(([A-Z]{3})\)/, ([, who]) => both(`${who} is the first to see the flag`, `${who} vede primul steagul`)],
  [/^SAFETY CAR DEPLOYED/, () => both('Safety car on track', 'Intră safety carul')],
  [/^SAFETY CAR IN THIS LAP/, () => both('Safety car comes in this lap', 'Safety carul iese la finalul turului')],
  [/^(VIRTUAL SAFETY CAR|VSC) DEPLOYED/, () => both('Virtual safety car', 'Safety car virtual')],
  [/^(VIRTUAL SAFETY CAR|VSC) ENDING/, () => both('Virtual safety car is ending', 'Safety carul virtual se încheie')],
  [/^ALL CARS THROUGH THE PIT LANE/, () => both('Everybody follows the safety car through the pit lane', 'Toți trec prin boxe în spatele safety carului')],
  [/^MEDICAL CAR DEPLOYED/, () => both('Medical car on track', 'Intră mașina medicală')],
  [/^RECOVERY VEHICLE ON TRACK AT TURN (\d+)/, ([, n]) => both(`Recovery vehicle on track, turn ${n}`, `Utilaj pe pistă, virajul ${n}`)],
  [/^MARSHALS ON TRACK AT TURN (\d+)/, ([, n]) => both(`Marshals on track, turn ${n}`, `Oficiali pe pistă, virajul ${n}`)],
  [/^SESSION STARTED/, () => both('Start', 'Start')],
  [/^SESSION FINISHED/, () => both('End', 'Final')],
  [/^SESSION ABORTED/, () => both('Stopped', 'Întreruptă')],
  [/^(?:SESSION|RACE|SPRINT|S?Q\d) WILL (START|RESUME) AT ([\d:]+)/, ([, how, when]) => (how === 'START' ? both(`Starts at ${when}`, `Începe la ${when}`) : both(`Goes on at ${when}`, `Se reia la ${when}`))],
  [/^(?:(S?Q\d)|SESSION|RACE|SPRINT) WILL NOT BE RESUMED/, ([, part]) => both(`${part ?? 'It'} will not be resumed`, `${part ? `${part} nu` : 'Nu'} se mai reia`)],
  [/^RACE START/, () => both('Start of the race', 'Startul cursei')],
  [/^DELAYED START/, () => both('The start is delayed', 'Startul se amână')],
  [/^ABORTED START/, () => both('The start is aborted', 'Startul e anulat')],
  [/^CAR \d+ \(([A-Z]{3})\) OFF TRACK AND CONTINUED AT TURN (\d+)/, ([, who, n]) => both(`${who} off the track at turn ${n}, goes on`, `${who} iese de pe pistă la virajul ${n} și continuă`)],
  [/^CAR \d+ \(([A-Z]{3})\) MISSED THE APEX OF TURN (\d+)/, ([, who, n]) => both(`${who} misses turn ${n}`, `${who} ratează virajul ${n}`)],
  [/^START OF (S?Q\d) WILL BE DELAYED/, ([, part]) => both(`${part} starts later`, `${part} începe mai târziu`)],
  [/^STANDING START/, () => both('Standing start', 'Start de pe loc')],
  [/^ROLLING START/, () => both('Rolling start', 'Start lansat')],
  [/^EXTRA FORMATION LAP/, () => both('One more formation lap', 'Încă un tur de formare')],
  [/^DRS (ENABLED|DISABLED)(?: IN ZONE (\d))?/, ([, how, zone]) => {
    const on = how === 'ENABLED';
    return both(`DRS ${on ? 'on' : 'off'}${zone ? `, zone ${zone}` : ''}`, `DRS ${on ? 'permis' : 'oprit'}${zone ? `, zona ${zone}` : ''}`);
  }],
  [/^OVERTAKE (ENABLED|DISABLED)/, ([, how]) => (how === 'ENABLED' ? both('Overtake mode on', 'Modul de depășire e permis') : both('Overtake mode off', 'Modul de depășire e oprit'))],
  [/^RISK OF RAIN .* IS (\d+) ?%/, ([, n]) => both(`Risk of rain ${n}%`, `Risc de ploaie ${n}%`)],
  [/^LOW GRIP CONDITIONS/, () => both('Low grip', 'Aderență scăzută')],
  [/^NORMAL GRIP CONDITIONS/, () => both('Normal grip again', 'Aderență din nou normală')],
  [/^WET TRACK/, () => both('Wet track', 'Pistă udă')],
];

/** A sentence in the language of the reader, or null when it is not a known one. */
export function sayMessage(text, lang) {
  const plain = String(text || '').replace(/^FIA STEWARDS: /, '').trim();
  for (const [test, words] of RULES) {
    const match = test.exec(plain);
    if (match) return words(match)[lang === 'ro' ? 'ro' : 'en'];
  }
  return null;
}

/** What a fan wants to see first: no blue flags, no single yellow posts, no housekeeping. */
export const isMain = ({ kind, text }) => kind === 'sc' || kind === 'penalty' || kind === 'investigation'
  || /^(RED|CHEQUERED|BLACK)\b/.test(text) || /^RACE START|WILL RESUME|NOT BE RESUMED/.test(text);

// Why a car stopped, as Jolpica writes it (English); an unknown cause stays as it came.
const CAUSES = {
  Engine: 'motor', Accident: 'accident', Collision: 'coliziune', 'Collision damage': 'avarii după coliziune', Gearbox: 'cutie de viteze',
  Transmission: 'transmisie', Clutch: 'ambreiaj', Brakes: 'frâne', Hydraulics: 'hidraulică', Suspension: 'suspensie', Electrical: 'electrice',
  Electronics: 'electronică', 'Power Unit': 'motor', 'Power loss': 'pierdere de putere', Turbo: 'turbină', Overheating: 'supraîncălzire',
  'Spun off': 'ieșire în decor', Wheel: 'roată', Tyre: 'cauciuc', Puncture: 'pană', 'Fuel pressure': 'presiunea benzinei', 'Fuel system': 'alimentare',
  'Fuel pump': 'pompa de benzină', 'Fuel leak': 'scurgere de benzină', 'Out of fuel': 'fără benzină', 'Oil leak': 'scurgere de ulei',
  'Oil pressure': 'presiunea uleiului', 'Water leak': 'scurgere de apă', 'Water pressure': 'presiunea apei', Steering: 'direcție', Throttle: 'accelerație',
  Exhaust: 'evacuare', Differential: 'diferențial', Driveshaft: 'planetară', Vibrations: 'vibrații', Damage: 'avarii', Debris: 'resturi pe pistă',
  Mechanical: 'mecanic', Technical: 'tehnic', Undertray: 'podea', 'Front wing': 'aripa față', 'Rear wing': 'aripa spate', Withdrew: 'retras',
  Retired: 'abandon', Illness: 'boală', Battery: 'baterie', ERS: 'ERS', Handling: 'comportament greu', Chassis: 'șasiu', Fire: 'foc', Injury: 'accidentare',
};
export const sayCause = (cause, lang) => (cause && lang === 'ro' ? CAUSES[cause] ?? cause : cause ? cause.toLowerCase().replace(/\bers\b/, 'ERS') : null);
