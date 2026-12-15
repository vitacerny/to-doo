// Rozvrh libovolné třídy z veřejného rozvrhu Bakalářů (ghb.bakalari.cz/Timetable/Public).
// Původní účet má ručně opsaný rozvrh 8.A (src/data/schoolTimetable.ts); nové osobní účty si
// zvolí třídu a skupiny a rozvrh se jim sestaví odsud.

import { UserProfile, SchoolClassRef } from '../types';
import {
  PERIODS,
  WeekTimetable,
  TimetableLesson,
  LessonPeriod,
  ScheduleOptions,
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
  periods?: LessonPeriod[]; // vlastní časy hodin (jiná škola než GHB)
}

// ---------- ZŠ Lučice (www.zsmslucice.cz) ----------
// Rozvrh je obyčejná HTML stránka: jedna tabulka na den (PO … PÁ), v hlavičce časy hodin,
// v řádcích třídy 1. – 5. Změny v rozvrhu škola nezveřejňuje.
// Id třídy v appce: 'zsl-<ročník>'.

export type SchoolKey = 'ghb' | 'lucice';
export const LUCICE_URL = 'https://www.zsmslucice.cz/zakladni-skola/rozvrh-hodin/';
export const isLuciceClass = (classId?: string | null) => !!classId && classId.startsWith('zsl-');
export const LUCICE_CLASSES: SchoolClassRef[] = [1, 2, 3, 4, 5].map(n => ({ id: `zsl-${n}`, name: `${n}. tř. Lučice` }));

/** Nastavení aktivního rozvrhu podle školy (časy hodin, suplování) */
export const scheduleOptionsFor = (raw: ClassTimetableRaw): ScheduleOptions =>
  isLuciceClass(raw.classId) ? { periods: raw.periods, hasChanges: false } : {};

const decodeCell = (html: string) => html
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&ndash;|&mdash;/g, '–')
  .replace(/&amp;/g, '&')
  .replace(/&[a-z]+;/gi, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const LUCICE_DAYS: Record<string, number> = { 'PO': 1, 'ÚT': 2, 'UT': 2, 'ST': 3, 'ČT': 4, 'CT': 4, 'PÁ': 5, 'PA': 5 };

const toHHMM = (h: string, m: string) => `${h.padStart(2, '0')}:${m}`;

/** Přečte rozvrh všech tříd ze stránky ZŠ Lučice */
export function parseLuciceTimetable(html: string): { periods: LessonPeriod[]; byGrade: Map<number, ClassAtom[]> } {
  const periods = new Map<number, LessonPeriod>();
  const byGrade = new Map<number, ClassAtom[]>();
  for (const table of html.match(/<table[\s\S]*?<\/table>/gi) || []) {
    const rows = (table.match(/<tr[\s\S]*?<\/tr>/gi) || []).map(tr =>
      [...tr.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)].map(c => ({
        span: Number(/colspan="?(\d+)/i.exec(c[1])?.[1] || 1),
        text: decodeCell(c[2])
      })));
    if (rows.length < 2) continue;
    const day = LUCICE_DAYS[rows[0][0]?.text.toUpperCase() || ''];
    if (!day) continue;

    // Hlavička: sloupce tabulky -> číslo hodiny (sloučená buňka = jedna hodina s více sloupci,
    // např. odpolední blok, kde se střídá sudý a lichý týden)
    const colPeriod: number[] = [];
    rows[0].slice(1).forEach((cell, idx) => {
      const period = idx + 1;
      const t = /(\d{1,2})[.:](\d{2})\s*[-–]\s*(\d{1,2})[.:](\d{2})/.exec(cell.text);
      if (t && !periods.has(period)) periods.set(period, { period, startTime: toHHMM(t[1], t[2]), endTime: toHHMM(t[3], t[4]) });
      for (let k = 0; k < cell.span; k++) colPeriod.push(period);
    });

    for (const row of rows.slice(1)) {
      const grade = Number(/^(\d)\./.exec(row[0]?.text || '')?.[1]);
      if (!grade) continue;
      const atoms = byGrade.get(grade) || [];
      let col = 0;
      for (const cell of row.slice(1)) {
        const period = colPeriod[col];
        col += cell.span;
        if (!period || !cell.text) continue;
        const even = /\bsud[ýy]/i.test(cell.text);
        const odd = /\blich[ýy]/i.test(cell.text);
        const subject = cell.text.replace(/(^|\s)(sud[ýy]|lich[ýy])(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim();
        if (!subject) continue;
        atoms.push({
          day,
          period,
          subject,
          teacher: '',
          room: '',
          group: '',
          groupFull: '',
          ...(even ? { weekType: 'even' as const } : odd ? { weekType: 'odd' as const } : {})
        });
      }
      byGrade.set(grade, atoms);
    }
  }
  return { periods: [...periods.values()].sort((a, b) => a.period - b.period), byGrade };
}

async function fetchLuciceTimetable(classId: string): Promise<ClassTimetableRaw> {
  const grade = Number(classId.replace('zsl-', ''));
  const html = await fetchFirstHtml(
    ['/api-lucice', '/api/lucice', LUCICE_URL, ...proxied(LUCICE_URL)],
    h => /<table/i.test(h) && /\bP[OÁ]\b|ÚT/.test(h)
  );
  const { periods, byGrade } = parseLuciceTimetable(html);
  const atoms = byGrade.get(grade) || [];
  if (atoms.length === 0) throw new Error(`Rozvrh ${grade}. třídy ZŠ Lučice se nepodařilo přečíst.`);
  const raw: ClassTimetableRaw = { classId, atoms, periods, fetchedAt: new Date().toISOString() };
  saveRaw(raw);
  return raw;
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
  if (isLuciceClass(classId)) return fetchLuciceTimetable(classId);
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

/** „Půlené“ hodiny T1/T2/T3: nejsou to skupiny, předměty se střídají po týdnech */
export const isRotationGroup = (g: string) => /^T\d+$/i.test((g || '').trim());

/** Má rozvrh třídy hodiny střídané po týdnech (T1/T2/T3)? */
export const hasRotation = (raw: ClassTimetableRaw) => raw.atoms.some(a => isRotationGroup(a.group));

/** Skupiny třídy, ze kterých si student vybírá (semináře, jazyky, TV …) */
export function getGroupOptions(raw: ClassTimetableRaw): ClassGroupOption[] {
  const map = new Map<string, ClassGroupOption>();
  for (const a of raw.atoms) {
    if (!a.group || isRotationGroup(a.group)) continue;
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
    if (!a.group || isRotationGroup(a.group)) continue;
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
  // počet dílů střídání v každé hodině (T1–T3 = 3)
  const rotCount = new Map<string, number>();
  for (const a of raw.atoms) {
    if (!isRotationGroup(a.group)) continue;
    const k = `${a.day}-${a.period}`;
    rotCount.set(k, Math.max(rotCount.get(k) || 0, Number(a.group.trim().slice(1)) || 1));
  }
  for (const a of raw.atoms) {
    const rotating = isRotationGroup(a.group);
    if (a.group && !rotating && !chosen.has(a.group)) continue;
    const lesson: TimetableLesson = {
      subject: a.subject,
      teacher: a.teacher,
      room: a.room,
      group: a.group ? `${className} ${a.group}` : className
    };
    if (a.weekType) lesson.weekType = a.weekType;
    if (rotating) {
      lesson.rotation = { index: (Number(a.group.trim().slice(1)) || 1) - 1, count: rotCount.get(`${a.day}-${a.period}`) || 1 };
    }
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
  setActiveSchedule(p.schoolClass.name, buildTimetable(raw, p.schoolClass.name, groups), cacheIdFor(p.schoolClass, groups), {
    ...scheduleOptionsFor(raw),
    rotation: p.schoolRotation || null,
    rotationTarget: { kind: 'profile' }
  });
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
