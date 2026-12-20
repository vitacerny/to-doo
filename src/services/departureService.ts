// Kdy jedu domů: podle poslední aktivity dne (škola, doučování, klavír) + cesty na autobus
// vybere první autobus, který stihnu.
//
// Čistě výpočetní modul (bez Reactu a prohlížeče) – používá ho aplikace i serverové skripty
// (GitHub Action si ho zabalí esbuildem stejně jako parser suplování).

import { CalendarEvent } from '../types';
import { PERIODS } from '../data/schoolTimetable';
import {
  getCachedSuplovani,
  getChangesForDate,
  getEffectiveDayLessons,
  SchoolSubstitutionChange
} from './suplovaniService';
import { noSchoolLabels } from '../data/schoolHolidays';

export type DeparturePlace = 'school' | 'library' | 'office' | 'piano';

/** Cesta z místa na autobus (minuty) */
export const WALK_TO_BUS_MIN: Record<DeparturePlace, number> = {
  school: 30,
  library: 10,
  office: 15,
  piano: 30
};

export const PLACE_LABEL: Record<DeparturePlace, string> = {
  school: 'škola',
  library: 'knihovna',
  office: 'kancl',
  piano: 'klavír'
};

/** Odjezdy autobusu domů: každou hodinu v :15, kromě 18:15 (předpoklad: 7:15–22:15). */
export const BUS_DEPARTURES: string[] = Array.from({ length: 16 }, (_, i) => i + 7)
  .filter(h => h !== 18)
  .map(h => `${String(h).padStart(2, '0')}:15`);

const PIANO_PATTERN = /klav[ií]r/i;

const toMin = (t: string): number => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
const fromMin = (m: number): string =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export interface DayActivity {
  place: DeparturePlace;
  label: string;
  start?: string;
  end: string;
}

export interface DepartureHome {
  date: string; // YYYY-MM-DD
  last: DayActivity; // poslední aktivita dne, ze které jdu na autobus
  readyAt: string; // kdy jsem na zastávce
  bus: string | null; // odjezd autobusu (null = žádný už nejede)
  activities: DayActivity[]; // všechny aktivity dne, ze kterých se počítalo
}

/** Místo události v kalendáři, pokud ho umíme určit (jinak null = nepočítá se). */
export function getEventPlace(ev: CalendarEvent): DeparturePlace | null {
  if (ev.category === 'unavailable') return null;
  if (PIANO_PATTERN.test(ev.title || '')) return 'piano';
  if (ev.category === 'tutoring' && ev.tutoring) {
    return ev.tutoring.place === 'office' ? 'office' : 'library';
  }
  return null;
}

/** Konec vyučování podle skutečného rozvrhu (se změnami), nebo null, když není škola. */
function getSchoolActivity(isoDate: string, changes: SchoolSubstitutionChange[]): DayActivity | null {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12);
  const dow = date.getDay();
  if (dow < 1 || dow > 5) return null;
  if (noSchoolLabels(isoDate).length) return null; // prázdniny / státní svátek

  const effective = getEffectiveDayLessons(date, changes);
  const periods = Object.entries(effective)
    .filter(([, l]) => l.status !== 'cancelled' && l.status !== 'moved-out')
    .map(([p]) => Number(p));
  if (periods.length === 0) return null;

  const first = PERIODS.find(p => p.period === Math.min(...periods));
  const last = PERIODS.find(p => p.period === Math.max(...periods));
  if (!last) return null;
  return { place: 'school', label: 'Škola', start: first?.startTime, end: last.endTime };
}

/**
 * Vypočítá odjezd domů pro daný den.
 * @param isoDate  YYYY-MM-DD
 * @param events   události kalendáře (stačí i všechny – vyfiltrují se podle data)
 * @param changes  změny v rozvrhu pro daný den (getChangesForDate); bez nich se bere běžný rozvrh
 * @returns null, když ten den není žádná aktivita mimo domov
 */
export function computeDepartureHome(
  isoDate: string,
  events: CalendarEvent[],
  changes: SchoolSubstitutionChange[] = []
): DepartureHome | null {
  const activities: DayActivity[] = [];

  const school = getSchoolActivity(isoDate, changes);
  if (school) activities.push(school);

  for (const ev of events) {
    if (ev.date !== isoDate || !ev.startTime) continue;
    const place = getEventPlace(ev);
    if (!place) continue;
    const end = ev.endTime || fromMin(toMin(ev.startTime) + 60);
    activities.push({ place, label: ev.title, start: ev.startTime, end });
  }

  if (activities.length === 0) return null;

  // Poslední aktivita = ta, ze které budu na zastávce nejpozději
  const withReady = activities.map(a => ({ a, ready: toMin(a.end) + WALK_TO_BUS_MIN[a.place] }));
  withReady.sort((x, y) => y.ready - x.ready);
  const { a: last, ready } = withReady[0];

  const bus = BUS_DEPARTURES.find(b => toMin(b) >= ready) || null;
  activities.sort((x, y) => toMin(x.end) - toMin(y.end));
  return { date: isoDate, last, readyAt: fromMin(ready), bus, activities };
}

/** Pro aplikaci: použije změny v rozvrhu z mezipaměti (načtené ze záložky Škola / plánovače). */
export function getDepartureHome(isoDate: string, events: CalendarEvent[]): DepartureHome | null {
  const cached = getCachedSuplovani();
  const [y, m, d] = isoDate.split('-').map(Number);
  const changes = cached ? getChangesForDate(`${d}.${m}.${y}`, cached.days) : [];
  return computeDepartureHome(isoDate, events, changes);
}
