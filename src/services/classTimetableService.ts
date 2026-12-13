// Rozvrh libovolné třídy z veřejného rozvrhu Bakalářů (ghb.bakalari.cz/Timetable/Public).
// Původní účet má ručně opsaný rozvrh 8.A (src/data/schoolTimetable.ts); nové osobní účty si
// zvolí třídu a skupiny a rozvrh se jim sestaví odsud.

import { UserProfile, SchoolClassRef } from '../types';
import {
  PERIODS,
  WeekTimetable,
  TimetableLesson,
  setActiveSchedule,
  resetActiveSchedule
} from '../data/schoolTimetable';

const BAKALARI = 'https://ghb.bakalari.cz/Timetable/Public';

/** Jedna hodina z rozvrhu třídy (všechny skupiny) */
export interface ClassAtom {
  day: number; // 1 = Po ... 5 = Pá
  period: number; // 0 - 9
  subject: string;
  teacher: string;
  room: string;
  group: string; // zkratka skupiny ('' = celá třída)
  groupFull: string;
  weekType?: 'even' | 'odd';
}

export interface ClassTimetableRaw {
  classId: string;
  atoms: ClassAtom[];
  fetchedAt: string;
}

export interface ClassGroupOption {
  group: string;
  label: string; // celý název skupiny
  subjects: string[];
}

async function fetchFirstHtml(urls: string[], check: (html: string) => boolean): Promise<string> {
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { Accept: 'text/html' } });
      if (!res.ok) continue;
      const html = await res.text();
      if (html && check(html)) return html;
    } catch {
      // zkusit další adresu
    }
  }
  throw new Error('Rozvrh z Bakalářů se nepodařilo načíst. Zkuste to prosím znovu.');
}

const proxied = (target: string) => [
  `https://corsproxy.io/?url=${encodeURIComponent(target)}`,
  `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(target)}`
];

/** Seznam tříd školy (id Bakalářů + název, např. { id: '13', name: '8.A' }) */
export async function fetchClassList(): Promise<SchoolClassRef[]> {
  const html = await fetchFirstHtml(
    ['/api-rozvrh', '/api/rozvrh', BAKALARI, ...proxied(BAKALARI)],
    h => h.includes('id="selectedClass"')
  );
  const select = html.match(/<select[^>]*id="selectedClass"[^>]*>([\s\S]*?)<\/select>/i)?.[1] || '';
  const classes: SchoolClassRef[] = [];
  const optRegex = /<option[^>]*value="([^"]+)"[^>]*>\s*([^<]*?)\s*<\/option>/gi;
  let m;
  while ((m = optRegex.exec(select)) !== null) {
    if (m[1].trim() && m[2].trim()) classes.push({ id: m[1].trim(), name: m[2].trim() });
  }
  if (classes.length === 0) throw new Error('V Bakalářích se nepodařilo najít seznam tříd.');
  return classes;
}

/** Vytáhne objekt `const timetableData = {...}` ze stránky rozvrhu */
function extractTimetableJson(html: string): any {
  const marker = 'const timetableData = ';
  const start = html.indexOf(marker);
  if (start < 0) return null;
  let i = start + marker.length;
  const from = i;
  let depth = 0;
  let inStr = false;
  for (; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) { i++; break; }
    }
  }
  try {
    return JSON.parse(html.slice(from, i));
  } catch {
    return null;
  }
}

const periodFromBegin = (begin: string): number | undefined => {
  const hhmm = (begin || '').slice(0, 5).replace(/^0/, '');
  return PERIODS.find(p => p.startTime.replace(/^0/, '') === hhmm)?.period;
};

/** Stálý rozvrh třídy ze stránky Bakalářů (všechny skupiny) */
export async function fetchClassTimetable(classId: string): Promise<ClassTimetableRaw> {
  const target = `${BAKALARI}/Permanent/Class/${encodeURIComponent(classId)}`;
  const html = await fetchFirstHtml(
    [`/api-rozvrh/Permanent/Class/${encodeURIComponent(classId)}`, `/api/rozvrh?class=${encodeURIComponent(classId)}`, target, ...proxied(target)],
    h => h.includes('const timetableData')
  );
  const data = extractTimetableJson(html);
  if (!data || !Array.isArray(data.Days)) throw new Error('Rozvrh třídy se nepodařilo přečíst.');

  const atoms: ClassAtom[] = [];
  data.Days.forEach((day: any, dayIdx: number) => {
    for (const hour of day.Hours || []) {
      for (const a of hour.Atoms || []) {
        if (!a?.SubjectAbbrev) continue;
        const period = periodFromBegin(a.Begin || hour.Begin);
        if (period === undefined) continue;
        const cycles: string[] = a.CycleAbbreviations || [];
        atoms.push({
          day: dayIdx + 1,
          period,
          subject: a.SubjectAbbrev,
          teacher: a.Teacher || '',
          room: a.Room || '',
          group: (a.GroupsNames || '').trim(),
          groupFull: (a.GroupsFullNames || a.GroupsNames || '').trim(),
          weekType: cycles.includes('S') ? 'even' : cycles.includes('L') ? 'odd' : undefined
        });
      }
    }
  });
  if (atoms.length === 0) throw new Error('Rozvrh třídy je prázdný.');
  const raw = { classId, atoms, fetchedAt: new Date().toISOString() };
  saveRaw(raw);
  return raw;
}

/** Skupiny třídy, ze kterých si student vybírá (semináře, jazyky, TV …) */
export function getGroupOptions(raw: ClassTimetableRaw): ClassGroupOption[] {
  const map = new Map<string, ClassGroupOption>();
  for (const a of raw.atoms) {
    if (!a.group) continue;
    const opt = map.get(a.group) || { group: a.group, label: a.groupFull || a.group, subjects: [] };
    if (!opt.subjects.includes(a.subject)) opt.subjects.push(a.subject);
    map.set(a.group, opt);
  }
  return [...map.values()].sort((x, y) => x.subjects[0].localeCompare(y.subjects[0]) || x.group.localeCompare(y.group));
}

/**
 * Otázka na skupiny: skupiny, které se učí ve stejnou hodinu, jsou alternativy
 * (např. „S1, nebo S2?“, „který seminář v bloku G?“). Skupina, která alternativu nemá,
 * je otázka ano/ne.
 */
export interface GroupQuestion {
  key: string;
  when: string; // např. „Po 1., 2. h · St 5. h“
  options: ClassGroupOption[];
  single: boolean; // jen jedna skupina -> zaškrtávátko
}

const DAY_SHORT = ['', 'Po', 'Út', 'St', 'Čt', 'Pá'];

export function getGroupQuestions(raw: ClassTimetableRaw): GroupQuestion[] {
  const optionsByGroup = new Map(getGroupOptions(raw).map(o => [o.group, o]));
  // slot (den, hodina, týden) -> skupiny, které v něm mají hodinu
  const slots = new Map<string, { day: number; period: number; groups: Set<string> }>();
  for (const a of raw.atoms) {
    if (!a.group) continue;
    const key = `${a.day}-${a.period}-${a.weekType || ''}`;
    const slot = slots.get(key) || { day: a.day, period: a.period, groups: new Set<string>() };
    slot.groups.add(a.group);
    slots.set(key, slot);
  }
  // stejné sady skupin spojíme (např. dvouhodinový seminář)
  const sets = new Map<string, { groups: string[]; when: { day: number; period: number }[] }>();
  for (const slot of slots.values()) {
    const groups = [...slot.groups].sort();
    const key = groups.join('|');
    const entry = sets.get(key) || { groups, when: [] };
    entry.when.push({ day: slot.day, period: slot.period });
    sets.set(key, entry);
  }
  // sada, která je podmnožinou jiné, je zbytečná (odpověď už je v té větší)
  const all = [...sets.values()];
  const kept = all.filter(s => !all.some(o => o !== s && o.groups.length > s.groups.length && s.groups.every(g => o.groups.includes(g))));

  return kept
    .map(s => {
      const when = [...s.when].sort((x, y) => x.day - y.day || x.period - y.period);
      const byDay = new Map<number, number[]>();
      for (const w of when) {
        const list = byDay.get(w.day) || [];
        if (!list.includes(w.period)) list.push(w.period);
        byDay.set(w.day, list);
      }
      return {
        key: s.groups.join('|'),
        when: [...byDay.entries()].map(([d, ps]) => `${DAY_SHORT[d]} ${ps.map(p => `${p}.`).join(', ')} h`).join(' · '),
        options: s.groups.map(g => optionsByGroup.get(g)!).filter(Boolean),
        single: s.groups.length === 1,
        sortKey: when[0].day * 100 + when[0].period
      };
    })
    .sort((a, b) => a.sortKey - b.sortKey)
    .map(({ sortKey: _s, ...q }) => q);
}

/** Rozvrh studenta: hodiny celé třídy + jeho skupiny */
export function buildTimetable(raw: ClassTimetableRaw, className: string, groups: string[]): WeekTimetable {
  const chosen = new Set(groups);
  const tt: WeekTimetable = {};
  for (const a of raw.atoms) {
    if (a.group && !chosen.has(a.group)) continue;
    const lesson: TimetableLesson = {
      subject: a.subject,
      teacher: a.teacher,
      room: a.room,
      group: a.group ? `${className} ${a.group}` : className
    };
    if (a.weekType) lesson.weekType = a.weekType;
    ((tt[a.day] ||= {})[a.period] ||= []).push(lesson);
  }
  return tt;
}

// ---------- Mezipaměť rozvrhu třídy ----------
const rawKey = (classId: string) => `class_timetable_v1_${classId}`;

function saveRaw(raw: ClassTimetableRaw): void {
  try {
    localStorage.setItem(rawKey(raw.classId), JSON.stringify(raw));
  } catch {
    // localStorage nemusí být dostupné
  }
}

export function getCachedRaw(classId: string): ClassTimetableRaw | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(rawKey(classId)) || 'null');
    return parsed && Array.isArray(parsed.atoms) ? parsed : null;
  } catch {
    return null;
  }
}

/** Původní účet: osobní a bez uložené volby třídy -> ručně opsaný rozvrh 8.A */
export const usesBuiltInTimetable = (p: UserProfile | null) =>
  !!p && p.accountType !== 'family' && p.schoolClass === undefined;

/** Nový osobní účet, který ještě nezvolil třídu */
export const needsClassChoice = (p: UserProfile | null) =>
  !!p && p.accountType !== 'family' && p.schoolClass === null;

export const cacheIdFor = (cls: SchoolClassRef, groups: string[]) => `${cls.id}_${[...groups].sort().join('+')}`;

/**
 * Nastaví aktivní rozvrh podle profilu. Vrátí false, pokud rozvrh zvolené třídy
 * ještě není v zařízení – pak ho zavolající stáhne (ensureClassTimetable).
 */
export function applyProfileSchedule(p: UserProfile | null): boolean {
  if (!p || usesBuiltInTimetable(p) || !p.schoolClass) {
    resetActiveSchedule();
    return true;
  }
  const raw = getCachedRaw(p.schoolClass.id);
  if (!raw) return false;
  const groups = p.schoolGroups || [];
  setActiveSchedule(p.schoolClass.name, buildTimetable(raw, p.schoolClass.name, groups), cacheIdFor(p.schoolClass, groups));
  return true;
}

/** Stáhne rozvrh zvolené třídy (pokud chybí nebo je starší než den) a aktivuje ho */
export async function ensureClassTimetable(p: UserProfile | null): Promise<void> {
  if (!p?.schoolClass || usesBuiltInTimetable(p)) return;
  const cached = getCachedRaw(p.schoolClass.id);
  const fresh = cached && Date.now() - new Date(cached.fetchedAt).getTime() < 24 * 3600 * 1000;
  if (!fresh) await fetchClassTimetable(p.schoolClass.id);
  applyProfileSchedule(p);
}
