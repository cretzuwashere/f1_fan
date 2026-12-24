export default {
  lead: {
    en: 'A {now} car typically loses {x} at full throttle. A year earlier: {y}.',
    ro: 'O mașină din {now} pierde de obicei {x} cu accelerația la podea. Cu un an înainte: {y}.',
  },
  leadTime: {
    en: 'A {now} car typically spends {x} of a lap losing speed at full throttle. A year earlier: {y}.',
    ro: 'O mașină din {now} pierde viteză cu accelerația la podea timp de {x} pe tur. Cu un an înainte: {y}.',
  },
  tooFew: {
    en: 'Not enough clean laps yet to set {now} against {before}.',
    ro: 'Încă nu sunt destule tururi curate ca să comparăm {now} cu {before}.',
  },
  basis: {
    en: 'Median of the circuits with dry laps in both years ({n}), from the ten fastest qualifying laps at each.',
    ro: 'Mediana circuitelor cu tururi pe uscat în ambii ani ({n}), din primele zece tururi de calificare la fiecare.',
  },
  honest: {
    en: 'Public data has no battery channel. This measures speed falling at full throttle; fast corners and climbs cause it too, which is why {before} is shown next to it.',
    ro: 'Datele publice nu au un canal pentru baterie. Aici se măsoară viteza care scade cu accelerația la podea; o provoacă și virajele rapide sau urcările, de aceea apare alături și {before}.',
  },
  season: { en: 'Season {now}', ro: 'Sezonul {now}' },
  measure: { en: 'Measure', ro: 'Măsura' },
  loss: { en: 'Biggest drop, km/h', ro: 'Cea mai mare scădere, km/h' },
  time: { en: 'Time per lap, s', ro: 'Timp pe tur, s' },
  order: { en: 'Order', ro: 'Ordinea' },
  bySize: { en: 'By size', ro: 'După mărime' },
  byDate: { en: 'By calendar', ro: 'După calendar' },
  circuit: { en: 'Circuit', ro: 'Circuit' },
  wet: { en: 'rain in {years}', ro: 'ploaie în {years}' },
  noData: { en: 'no data', ro: 'fără date' },
  empty: { en: 'There are no sessions to compare yet.', ro: 'Încă nu există sesiuni de comparat.' },

  median: { en: 'Median of the ten fastest laps', ro: 'Mediana primelor zece tururi' },
  rain: { en: 'Rain in {years}: the comparison says little here.', ro: 'A plouat în {years}: aici comparația spune puțin.' },
  map: {
    en: 'Map of {name}: where the cars slow down at full throttle, in both years',
    ro: 'Harta circuitului {name}: unde încetinesc mașinile cu accelerația la podea, în ambii ani',
  },
  mapHelp: { en: 'The stronger the colour, the more cars slow down there. Point at the track.', ro: 'Cu cât culoarea e mai tare, cu atât mai multe mașini încetinesc acolo. Arată un loc pe pistă.' },
  here: { en: 'Km {km}: {list} slow down.', ro: 'Km {km}: încetinesc {list}.' },
  count: { en: '{n} of {all} cars in {year}', ro: '{n} din {all} mașini în {year}' },
  noLaps: { en: 'No {year} laps from this circuit in the data.', ro: 'Nu există tururi din {year} de pe acest circuit.' },

  drivers: { en: 'Drivers in {now}', ro: 'Piloții în {now}' },
  driver: { en: 'Driver', ro: 'Pilot' },
  duel: { en: 'Duel', ro: 'Duel' },
  openDuel: { en: 'Open the duel here: pole {before} v pole {now}', ro: 'Deschide duelul aici: pole {before} – pole {now}' },
  driverDuel: { en: 'Duel: {name}, {before} v {now}', ro: 'Duel: {name}, {before} – {now}' },
  unclean: { en: 'telemetry gaps or yellow flag', ro: 'telemetrie lipsă sau steag galben' },
  failed: { en: 'The laps from this circuit could not be loaded.', ro: 'Tururile de pe acest circuit nu s-au putut încărca.' },
};
