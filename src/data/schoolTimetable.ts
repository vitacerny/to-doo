// Rozvrh hodin uživatele (8.A) – sdílený mezi komponentou rozvrhu a zpracováním změn z Bakalářů

export interface LessonPeriod {
  period: number;
  startTime: string;
  endTime: string;
}

export const PERIODS: LessonPeriod[] = [
  { period: 0, startTime: '07:15', endTime: '08:00' },
  { period: 1, startTime: '08:10', endTime: '08:55' },
  { period: 2, startTime: '09:05', endTime: '09:50' },
  { period: 3, startTime: '10:10', endTime: '10:55' },
  { period: 4, startTime: '11:05', endTime: '11:50' },
  { period: 5, startTime: '12:00', endTime: '12:45' },
  { period: 6, startTime: '12:55', endTime: '13:40' },
  { period: 7, startTime: '13:45', endTime: '14:30' },
  { period: 8, startTime: '14:35', endTime: '15:20' },
  { period: 9, startTime: '15:25', endTime: '16:10' }
];

export interface TimetableLesson {
  subject: string;
  teacher: string;
  room: string;
  group?: string;
  weekType?: 'even' | 'odd' | 'both'; // 'even' = S (sudý), 'odd' = L (lichý)
  // „Půlené“ hodiny T1/T2/T3 v Bakalářích: předměty se střídají po týdnech (index 0 = T1)
  rotation?: { index: number; count: number };
  note?: string;
}

export type DayTimetable = Record<number, TimetableLesson[]>; // period -> lessons

// Kompletní rozvrh dle Bakalářů uživatele
export const SCHOOL_TIMETABLE: Record<number, DayTimetable> = {
  // Pondělí (1)
  1: {
    1: [{ subject: 'SMA', teacher: 'Bici', room: 'U8A', group: '8.A SMAG' }],
    2: [{ subject: 'SMA', teacher: 'Bici', room: 'U8A', group: '8.A SMAG' }],
    3: [{ subject: 'CJ', teacher: 'Bouc', room: 'U8A', group: '8.A' }],
    4: [{ subject: 'MA', teacher: 'Bici', room: 'U8A', group: '8.A' }],
    6: [{ subject: 'TV', teacher: 'Kuci', room: 'TĚV', group: '8.A Chl' }],
    7: [{ subject: 'MADT', teacher: 'Rojk', room: 'U4D', group: '8.A MDT2' }],
    8: [{ subject: 'DE', teacher: 'Toma', room: 'U8A', group: '8.A' }],
    9: [{ subject: 'ZSV', teacher: 'Pori', room: 'U8A', group: '8.A' }]
  },
  // Úterý (2)
  2: {
    1: [{ subject: 'MAC', teacher: 'Kade', room: 'U4C', group: '8.A MACE' }],
    2: [{ subject: 'MAC', teacher: 'Kade', room: 'U4C', group: '8.A MACE' }],
    3: [{ subject: 'AJ', teacher: 'Fejt', room: 'J1', group: '8.A HV' }],
    4: [{ subject: 'FJ', teacher: 'Tomm', room: 'U8A', group: '8.A A/F' }],
    5: [{ subject: 'CJ', teacher: 'Bouc', room: 'U8A', group: '8.A' }],
    6: [
      { subject: 'ZSV', teacher: 'Pori', room: 'U8A', group: '8.A', weekType: 'even' }, // S = sudý týden
      { subject: 'DE', teacher: 'Toma', room: 'U8A', group: '8.A', weekType: 'odd' }    // L = lichý týden
    ],
    8: [{ subject: 'MA', teacher: 'Bici', room: 'U8A', group: '8.A' }]
  },
  // Středa (3)
  3: {
    1: [{ subject: 'AJ', teacher: 'Fejt', room: 'U8A', group: '8.A HV' }],
    2: [{ subject: 'FJ', teacher: 'Tomm', room: 'U8A', group: '8.A A/F' }],
    3: [
      { subject: 'FY', teacher: 'Novk', room: 'U8A', group: '8.A', weekType: 'even' }, // S = sudý týden
      { subject: 'CH', teacher: 'Kuce', room: 'PCH', group: '8.A', weekType: 'odd' }   // L = lichý týden
    ],
    4: [{ subject: 'TV', teacher: 'Kuci', room: 'TĚV', group: '8.A Chl' }],
    5: [{ subject: 'SIN', teacher: 'Fere', room: 'UVT1', group: '8.A SINI' }],
    6: [{ subject: 'SIN', teacher: 'Fere', room: 'UVT1', group: '8.A SINI' }]
  },
  // Čtvrtek (4)
  4: {
    3: [{ subject: 'CJ', teacher: 'Bouc', room: 'U8A', group: '8.A SCM1' }],
    4: [{ subject: 'AJ', teacher: 'Fejt', room: 'U8A', group: '8.A HV' }],
    5: [{ subject: 'CH', teacher: 'Kuce', room: 'PCH', group: '8.A' }],
    6: [{ subject: 'MA', teacher: 'Bici', room: 'U8A', group: '8.A SCM1' }],
    8: [{ subject: 'FY', teacher: 'Novk', room: 'U8A', group: '8.A' }],
    9: [{ subject: 'BI', teacher: 'Pazn', room: 'U8A', group: '8.A' }]
  },
  // Pátek (5)
  5: {
    1: [{ subject: 'SBI', teacher: 'Kuce', room: 'PBI', group: '8.A SBIH' }],
    2: [{ subject: 'SBI', teacher: 'Kuce', room: 'PBI', group: '8.A SBIH' }],
    3: [{ subject: 'FJ', teacher: 'Tomm', room: 'U8A', group: '8.A A/F' }],
    4: [{ subject: 'CJ', teacher: 'Bouc', room: 'U8A', group: '8.A' }],
    5: [{ subject: 'MA', teacher: 'Bici', room: 'U8A', group: '8.A' }],
    6: [{ subject: 'AJ', teacher: 'Fejt', room: 'U8A', group: '8.A HV' }]
  }
};

// Výpočet ISO čísla týdne (48 = sudý, 49 = lichý atd.)
export const getISOWeekNumber = (date: Date): number => {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
};

// ---------------------------------------------------------------------------
// Aktivní rozvrh přihlášeného uživatele
// Původní účet používá ručně opsaný rozvrh 8.A výše (SCHOOL_TIMETABLE). Nové osobní účty
// si zvolí třídu a skupiny a jejich rozvrh se stáhne z Bakalářů (classTimetableService).
// Serverové skripty pracují s výchozím rozvrhem 8.A.
// ---------------------------------------------------------------------------

export type WeekTimetable = Record<number, DayTimetable>; // den (1 = Po) -> hodiny

let activeClassName = '8.A';
let activeTimetable: WeekTimetable = SCHOOL_TIMETABLE;
let activeCacheId = ''; // '' = výchozí 8.A (kvůli zpětné kompatibilitě mezipaměti suplování)
let userGroupTokens = new Set<string>();
let userSubjects = new Set<string>();

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function recomputeDerived(): void {
  const all = Object.values(activeTimetable).flatMap(day => Object.values(day).flat());
  const prefix = new RegExp(`^\\s*${escapeRegex(activeClassName)}\\s*`, 'i');
  // Tokeny skupin studenta ('8.A SMAG' -> 'SMAG'), prostý název třídy (celá třída) se nezahrnuje
  userGroupTokens = new Set(all.map(l => (l.group || '').replace(prefix, '').trim()).filter(Boolean));
  // Všechny předměty, které student v rozvrhu má
  userSubjects = new Set(all.map(l => l.subject));
}
recomputeDerived();

export const TIMETABLE_CHANGED_EVENT = 'timetable_changed';

// ---------- Střídání hodin po týdnech (T1/T2/T3) ----------
/** Který díl střídání (index, 0 = T1) má student v týdnu začínajícím weekStart (pondělí, yyyy-MM-dd) */
export interface RotationAnchor { weekStart: string; index: number }
/** Kam se volba ukládá: profil (osobní účet) nebo sdílený rozvrh člena rodiny */
export type RotationTarget = { kind: 'profile' } | { kind: 'family'; ownerUid: string };

let activeRotation: RotationAnchor | null = null;
let activeRotationTarget: RotationTarget | null = null;

const mondayNoon = (d: Date) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Pondělí týdne (yyyy-MM-dd) */
export const weekStartOf = (date: Date) => ymd(mondayNoon(date));

/** Index dílu střídání v týdnu daného data (undefined = student ještě neřekl, co má) */
export function rotationIndexFor(date: Date, count: number, anchor: RotationAnchor | null = activeRotation): number | undefined {
  if (!anchor || count < 1) return undefined;
  const [y, m, d] = anchor.weekStart.split('-').map(Number);
  const weeks = Math.round((mondayNoon(date).getTime() - mondayNoon(new Date(y, m - 1, d)).getTime()) / (7 * 86400000));
  return (((anchor.index + weeks) % count) + count) % count;
}

export interface RotationOption { index: number; label: string; subjects: string[] }
export interface RotationInfo { count: number; when: string; options: RotationOption[] }

const DAY_SHORT_CS = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];

/** Střídání v rozvrhu: kdy (např. „Čt 2. h“) a co je v jednotlivých týdnech (T1 – FY …) */
export function rotationInfoOf(tt: WeekTimetable): RotationInfo | null {
  let count = 0;
  const subjects = new Map<number, string[]>();
  const when: string[] = [];
  for (const [day, periods] of Object.entries(tt)) {
    for (const [period, lessons] of Object.entries(periods)) {
      const rot = lessons.filter(l => l.rotation);
      if (rot.length === 0) continue;
      when.push(`${DAY_SHORT_CS[Number(day)]} ${period}. h`);
      for (const l of rot) {
        count = Math.max(count, l.rotation!.count);
        const list = subjects.get(l.rotation!.index) || [];
        if (!list.includes(l.subject)) list.push(l.subject);
        subjects.set(l.rotation!.index, list);
      }
    }
  }
  if (count === 0) return null;
  const options: RotationOption[] = [];
  for (let i = 0; i < count; i++) {
    const subs = subjects.get(i) || [];
    options.push({ index: i, subjects: subs, label: `T${i + 1}${subs.length ? ' – ' + subs.join(', ') : ''}` });
  }
  return { count, when: [...new Set(when)].join(' · '), options };
}

export const getActiveRotation = () => activeRotation;
export const getActiveRotationTarget = () => activeRotationTarget;
export const getActiveRotationInfo = () => rotationInfoOf(activeTimetable);

/** Okamžitě použije novou volbu (uložení řeší volající) */
export function setActiveRotation(anchor: RotationAnchor | null): void {
  activeRotation = anchor;
  try {
    window.dispatchEvent(new Event(TIMETABLE_CHANGED_EVENT));
  } catch {
    // mimo prohlížeč
  }
}

// Časy hodin aktivní školy (GHB = PERIODS) a jestli škola zveřejňuje změny v rozvrhu (suplování)
let activePeriods: LessonPeriod[] = PERIODS;
let activeHasChanges = true;

export interface ScheduleOptions {
  periods?: LessonPeriod[]; // jiná škola = jiné časy hodin
  hasChanges?: boolean; // false = škola nezveřejňuje změny (ZŠ Lučice)
  rotation?: RotationAnchor | null; // co má student tento týden u hodin T1/T2/T3
  rotationTarget?: RotationTarget | null;
}

/** Přepne aktivní rozvrh (cacheId odliší mezipaměť suplování; '' = výchozí 8.A) */
export function setActiveSchedule(className: string, timetable: WeekTimetable, cacheId: string, opts: ScheduleOptions = {}): void {
  const periods = opts.periods || PERIODS;
  const hasChanges = opts.hasChanges !== false;
  const rotation = opts.rotation || null;
  const rotationTarget = opts.rotationTarget || null;
  if (className === activeClassName && timetable === activeTimetable && cacheId === activeCacheId
    && periods === activePeriods && hasChanges === activeHasChanges
    && JSON.stringify(rotation) === JSON.stringify(activeRotation)
    && JSON.stringify(rotationTarget) === JSON.stringify(activeRotationTarget)) return;
  activeRotation = rotation;
  activeRotationTarget = rotationTarget;
  activeClassName = className;
  activeTimetable = timetable;
  activeCacheId = cacheId;
  activePeriods = periods;
  activeHasChanges = hasChanges;
  recomputeDerived();
  try {
    window.dispatchEvent(new Event(TIMETABLE_CHANGED_EVENT));
  } catch {
    // mimo prohlížeč
  }
}

/** Vrátí výchozí rozvrh 8.A (původní účet) */
export function resetActiveSchedule(): void {
  setActiveSchedule('8.A', SCHOOL_TIMETABLE, '');
}

export const getActiveClassName = () => activeClassName;
export const getActiveTimetable = () => activeTimetable;
export const getActiveCacheId = () => activeCacheId;
export const getActivePeriods = () => activePeriods;
export const activeScheduleHasChanges = () => activeHasChanges;
export const getUserGroupTokens = () => userGroupTokens;
export const getUserSubjects = () => userSubjects;

// Vrátí hodinu platnou v daný den a týden (sudý/lichý) pro danou vyučovací hodinu
export const getActiveLesson = (date: Date, period: number): TimetableLesson | undefined => {
  const dayOfWeek = date.getDay(); // 0 = Ne, 1 = Po, ...
  const isEvenWeek = getISOWeekNumber(date) % 2 === 0;
  const lessons = activeTimetable[dayOfWeek]?.[period] || [];
  return lessons.find(l => {
    // T1/T2/T3: hodina podle týdne (dokud student neřekl, co má, bere se T1)
    if (l.rotation) return (rotationIndexFor(date, l.rotation.count) ?? 0) === l.rotation.index;
    if (!l.weekType || l.weekType === 'both') return true;
    if (isEvenWeek && l.weekType === 'even') return true;
    if (!isEvenWeek && l.weekType === 'odd') return true;
    return false;
  });
};
