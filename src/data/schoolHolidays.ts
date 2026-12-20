// Školní prázdniny (MŠMT, https://msmt.gov.cz/organizace-skolniho-roku) a státní svátky.
// Jarní prázdniny jsou podle okresu – rodina (admin) si týden vybere na začátku školního roku.
// MŠMT zatím zveřejnilo jen roky 2026/2027 a 2027/2028; další doplnit sem, až vyjdou.

export interface HolidayPeriod {
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD (včetně)
  name: string;
  kind: 'school' | 'state';
}

export interface SpringWeek {
  start: string;
  end: string;
  districts: string;
}

interface SchoolYearData {
  periods: HolidayPeriod[];
  springWeeks: SpringWeek[];
}

/** Co znamená „Praha 1 až 5“ a „Praha 6 až 10“ v rozpisu jarních prázdnin (poznámka MŠMT) */
export const PRAGUE_NOTES: Record<string, string> = {
  'Praha 1 až 5': 'Praha 1, 2, 3, 4, 5, 11, 12, 13, 16, Praha-Kunratice, Praha-Libuš, Praha-Lipence, Praha-Lochkov, Praha-Řeporyje, Praha-Slivenec, Praha-Šeberov, Praha-Újezd, Praha-Velká Chuchle, Praha-Zbraslav, Praha-Zličín',
  'Praha 6 až 10': 'Praha 6, 7, 8, 9, 10, 14, 15, 17, 18, 19, 20, 21, 22, Praha-Kolovraty, Praha-Běchovice, Praha-Benice, Praha-Březiněves, Praha-Čakovice, Praha-Ďáblice, Praha-Dolní Chabry, Praha-Dolní Měcholupy, Praha-Dolní Počernice, Praha-Dubeč, Praha-Klánovice, Praha-Koloděje, Praha-Královice, Praha-Křeslice, Praha-Lysolaje, Praha-Nebušice, Praha-Nedvězí, Praha-Petrovice, Praha-Přední Kopanina, Praha-Satalice, Praha-Suchdol, Praha-Štěrboholy, Praha-Troja, Praha-Vinoř',
};

const school = (start: string, end: string, name: string): HolidayPeriod => ({ start, end, name, kind: 'school' });

const SCHOOL_YEARS: Record<string, SchoolYearData> = {
  '2026/2027': {
    periods: [
      school('2026-10-29', '2026-10-30', 'Podzimní prázdniny'),
      school('2026-12-23', '2027-01-03', 'Vánoční prázdniny'),
      school('2027-01-29', '2027-01-29', 'Pololetní prázdniny'),
      school('2027-03-25', '2027-03-25', 'Velikonoční prázdniny'),
      school('2027-07-01', '2027-08-31', 'Letní prázdniny'),
    ],
    springWeeks: [
      { start: '2027-02-01', end: '2027-02-07', districts: 'Česká Lípa, Jablonec nad Nisou, Liberec, Semily, Havlíčkův Brod, Jihlava, Pelhřimov, Třebíč, Žďár nad Sázavou, Kladno, Kolín, Kutná Hora, Písek, Náchod, Bruntál' },
      { start: '2027-02-08', end: '2027-02-14', districts: 'Mladá Boleslav, Příbram, Tábor, Prachatice, Strakonice, Ústí nad Labem, Chomutov, Most, Jičín, Rychnov nad Kněžnou, Olomouc, Šumperk, Opava, Jeseník' },
      { start: '2027-02-15', end: '2027-02-21', districts: 'Benešov, Beroun, Rokycany, České Budějovice, Český Krumlov, Klatovy, Trutnov, Pardubice, Chrudim, Svitavy, Ústí nad Orlicí, Ostrava-město, Prostějov' },
      { start: '2027-02-22', end: '2027-02-28', districts: 'Praha 1 až 5, Blansko, Brno-město, Brno-venkov, Břeclav, Hodonín, Vyškov, Znojmo, Domažlice, Tachov, Louny, Karviná' },
      { start: '2027-03-01', end: '2027-03-07', districts: 'Praha 6 až 10, Cheb, Karlovy Vary, Sokolov, Nymburk, Jindřichův Hradec, Litoměřice, Děčín, Přerov, Frýdek-Místek' },
      { start: '2027-03-08', end: '2027-03-14', districts: 'Kroměříž, Uherské Hradiště, Vsetín, Zlín, Praha-východ, Praha-západ, Mělník, Rakovník, Plzeň-město, Plzeň-sever, Plzeň-jih, Hradec Králové, Teplice, Nový Jičín' },
    ],
  },
  '2027/2028': {
    periods: [
      school('2027-10-27', '2027-10-27', 'Podzimní prázdniny'),
      school('2027-10-29', '2027-10-29', 'Podzimní prázdniny'),
      school('2027-12-23', '2028-01-02', 'Vánoční prázdniny'),
      school('2028-02-04', '2028-02-04', 'Pololetní prázdniny'),
      school('2028-04-13', '2028-04-13', 'Velikonoční prázdniny'),
      school('2028-07-01', '2028-09-03', 'Letní prázdniny'),
    ],
    springWeeks: [
      { start: '2028-02-07', end: '2028-02-13', districts: 'Kroměříž, Uherské Hradiště, Vsetín, Zlín, Praha-východ, Praha-západ, Mělník, Rakovník, Plzeň-město, Plzeň-sever, Plzeň-jih, Hradec Králové, Teplice, Nový Jičín' },
      { start: '2028-02-14', end: '2028-02-20', districts: 'Česká Lípa, Jablonec nad Nisou, Liberec, Semily, Havlíčkův Brod, Jihlava, Pelhřimov, Třebíč, Žďár nad Sázavou, Kladno, Kolín, Kutná Hora, Písek, Náchod, Bruntál' },
      { start: '2028-02-21', end: '2028-02-27', districts: 'Mladá Boleslav, Příbram, Tábor, Prachatice, Strakonice, Ústí nad Labem, Chomutov, Most, Jičín, Rychnov nad Kněžnou, Olomouc, Šumperk, Opava, Jeseník' },
      { start: '2028-02-28', end: '2028-03-05', districts: 'Benešov, Beroun, Rokycany, České Budějovice, Český Krumlov, Klatovy, Trutnov, Pardubice, Chrudim, Svitavy, Ústí nad Orlicí, Ostrava-město, Prostějov' },
      { start: '2028-03-06', end: '2028-03-12', districts: 'Praha 1 až 5, Blansko, Brno-město, Brno-venkov, Břeclav, Hodonín, Vyškov, Znojmo, Domažlice, Tachov, Louny, Karviná' },
      { start: '2028-03-13', end: '2028-03-19', districts: 'Praha 6 až 10, Cheb, Karlovy Vary, Sokolov, Nymburk, Jindřichův Hradec, Litoměřice, Děčín, Přerov, Frýdek-Místek' },
    ],
  },
};

// ---------- Pomocné funkce s daty ----------

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => new Date(s + 'T12:00:00');
const addDaysIso = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const todayIso = () => iso(new Date());

/** Velikonoční neděle (gregoriánský výpočet) */
function easterSunday(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12);
}

/** Státní svátky (a ostatní svátky, kdy se nepracuje) v daném roce */
function stateHolidays(year: number): HolidayPeriod[] {
  const easter = easterSunday(year);
  const friday = new Date(easter); friday.setDate(easter.getDate() - 2);
  const monday = new Date(easter); monday.setDate(easter.getDate() + 1);
  const day = (md: string, name: string): HolidayPeriod => ({ start: `${year}-${md}`, end: `${year}-${md}`, name, kind: 'state' });
  return [
    day('01-01', 'Den obnovy samostatného českého státu, Nový rok'),
    { start: iso(friday), end: iso(friday), name: 'Velký pátek', kind: 'state' },
    { start: iso(monday), end: iso(monday), name: 'Velikonoční pondělí', kind: 'state' },
    day('05-01', 'Svátek práce'),
    day('05-08', 'Den vítězství'),
    day('07-05', 'Den slovanských věrozvěstů Cyrila a Metoděje'),
    day('07-06', 'Den upálení mistra Jana Husa'),
    day('09-28', 'Den české státnosti'),
    day('10-28', 'Den vzniku samostatného československého státu'),
    day('11-17', 'Den boje za svobodu a demokracii'),
    day('12-24', 'Štědrý den'),
    day('12-25', '1. svátek vánoční'),
    day('12-26', '2. svátek vánoční'),
  ];
}

/** Název státního svátku v daný den (nebo null) */
export function stateHolidayName(date: string): string | null {
  return stateHolidays(Number(date.slice(0, 4))).find(h => h.start === date)?.name || null;
}

/** Školní rok, do kterého datum patří ('2026/2027' od září 2026 do srpna 2027) */
/** Poslední den vánočních prázdnin, které začínají v prosinci daného roku (neznámý rok: první neděle od 2. 1.) */
export function christmasBreakEnd(decYear: number): string {
  const p = SCHOOL_YEARS[`${decYear}/${decYear + 1}`]?.periods.find(x => x.name === 'Vánoční prázdniny');
  if (p) return p.end;
  let d = `${decYear + 1}-01-02`;
  while (parse(d).getDay() !== 0) d = addDaysIso(d, 1);
  return d;
}

export const schoolYearOf = (date: string) => {
  const [y, m] = date.split('-').map(Number);
  return m >= 9 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
};

/** Týdny jarních prázdnin k výběru pro daný školní rok (prázdné = MŠMT je zatím nezveřejnilo) */
export const springWeeksFor = (schoolYear: string): SpringWeek[] => SCHOOL_YEARS[schoolYear]?.springWeeks || [];

/** Zvolené jarní prázdniny: klíč školního roku ('2026-2027') -> začátek zvoleného týdne */
export type SpringChoices = Record<string, string>;

/** Klíč školního roku pro uložení ve Firestore (lomítko v názvu pole nejde) */
export const springKey = (schoolYear: string) => schoolYear.replace('/', '-');

/** Všechna období volna (prázdniny + státní svátky) včetně zvolených jarních prázdnin */
export function allHolidayPeriods(spring: SpringChoices): HolidayPeriod[] {
  const list: HolidayPeriod[] = [];
  const years = new Set<number>();
  for (const [sy, data] of Object.entries(SCHOOL_YEARS)) {
    list.push(...data.periods);
    const chosen = data.springWeeks.find(w => w.start === spring[springKey(sy)]);
    if (chosen) list.push(school(chosen.start, chosen.end, 'Jarní prázdniny'));
    const first = Number(sy.slice(0, 4));
    years.add(first); years.add(first + 1);
  }
  for (const y of years) list.push(...stateHolidays(y));
  return list.sort((a, b) => a.start.localeCompare(b.start));
}

/** Souvislý blok volna (sousední prázdniny a svátky spojené i přes víkend) – na něj se appka ptá */
export interface HolidayBlock {
  id: string; // 'h' + začátek
  start: string;
  end: string;
  name: string;
}

const isWeekend = (s: string) => { const d = parse(s).getDay(); return d === 0 || d === 6; };

export function holidayBlocks(spring: SpringChoices): HolidayBlock[] {
  const blocks: { start: string; end: string; periods: HolidayPeriod[] }[] = [];
  for (const p of allHolidayPeriods(spring)) {
    const last = blocks[blocks.length - 1];
    if (last) {
      // mezera mezi koncem bloku a začátkem dalšího volna jen přes víkend -> jeden blok
      let gap = addDaysIso(last.end, 1);
      while (gap < p.start && isWeekend(gap)) gap = addDaysIso(gap, 1);
      if (gap >= p.start) {
        if (p.end > last.end) last.end = p.end;
        last.periods.push(p);
        continue;
      }
    }
    blocks.push({ start: p.start, end: p.end, periods: [p] });
  }
  return blocks.map(b => {
    const schoolNames = [...new Set(b.periods.filter(p => p.kind === 'school').map(p => p.name))];
    const stateNames = [...new Set(b.periods.filter(p => p.kind === 'state').map(p => p.name))];
    return { id: 'h' + b.start, start: b.start, end: b.end, name: schoolNames.length ? schoolNames.join(' a ') : stateNames.join(', ') };
  });
}

/** Blok volna, do kterého datum spadá */
export const blockOf = (date: string, blocks: HolidayBlock[]) => blocks.find(b => date >= b.start && date <= b.end);

/** Popisky volna pro jeden den (svátek a/nebo prázdniny) – pro zobrazení v kalendáři a rozvrhu */
export function dayHolidayLabels(date: string, periods: HolidayPeriod[]): { label: string; kind: 'school' | 'state' }[] {
  return periods
    .filter(p => date >= p.start && date <= p.end)
    .sort((a, b) => (a.kind === 'state' ? 0 : 1) - (b.kind === 'state' ? 0 : 1))
    .map(p => ({ label: p.name, kind: p.kind }));
}

/** Čitelné rozpětí dat: '23. 12. – 3. 1. 2027' */
export function rangeText(start: string, end: string) {
  const s = parse(start), e = parse(end);
  if (start === end) return `${s.getDate()}. ${s.getMonth() + 1}. ${s.getFullYear()}`;
  return `${s.getDate()}. ${s.getMonth() + 1}. – ${e.getDate()}. ${e.getMonth() + 1}. ${e.getFullYear()}`;
}

// ---------- Aktuálně platné jarní prázdniny (nastavuje App podle rodiny / profilu) ----------

let currentSpring: SpringChoices = {};
let snapshot = { spring: currentSpring, periods: allHolidayPeriods(currentSpring), blocks: holidayBlocks(currentSpring) };
const listeners = new Set<() => void>();

export function setSpringChoices(spring: SpringChoices) {
  if (JSON.stringify(spring) === JSON.stringify(currentSpring)) return;
  currentSpring = { ...spring };
  snapshot = { spring: currentSpring, periods: allHolidayPeriods(currentSpring), blocks: holidayBlocks(currentSpring) };
  listeners.forEach(l => l());
}

export const subscribeHolidays = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
export const getHolidaySnapshot = () => snapshot;

/** Je v daný pracovní den volno (prázdniny nebo státní svátek)? Vrátí popisky, jinak prázdné pole. */
export function noSchoolLabels(date: string): { label: string; kind: 'school' | 'state' }[] {
  return isWeekend(date) ? [] : dayHolidayLabels(date, snapshot.periods);
}
