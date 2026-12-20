// Server (souhrny dne): efektivní rozvrh libovolné třídy na daný den – stálý rozvrh třídy z Bakalářů
// se skupinami a střídáním T1/T2/T3, plus změny (suplování), pokud je škola zveřejňuje.
// Parser změn i rozvrh pracují s „aktivním“ rozvrhem, takže se na chvíli přepne a pak vrátí na 8.A.

import { RotationAnchor, activeScheduleHasChanges, getActivePeriods, resetActiveSchedule, setActiveSchedule } from '../data/schoolTimetable';
import { buildTimetable, cacheIdFor, fetchClassTimetable, scheduleOptionsFor, ClassTimetableRaw } from './classTimetableService';
import { EffectiveLesson, fetchMultiDaySuplovani, getChangesForDate, getEffectiveDayLessons, MultiDaySubstitutionResult } from './suplovaniService';

export interface ServerClassRef {
  classId: string;
  className: string;
  groups: string[];
  rotation?: RotationAnchor | null;
}

const rawCache = new Map<string, Promise<ClassTimetableRaw>>();
const changesCache = new Map<string, MultiDaySubstitutionResult>();

export type ServerLesson = EffectiveLesson & { startTime?: string };

/** Hodiny třídy na den (YYYY-MM-DD) se změnami a časem začátku podle školy; null = rozvrh se nepodařilo načíst */
export async function effectiveLessonsForClass(ref: ServerClassRef, isoDate: string): Promise<Record<number, ServerLesson> | null> {
  try {
    if (!rawCache.has(ref.classId)) rawCache.set(ref.classId, fetchClassTimetable(ref.classId));
    const raw = await rawCache.get(ref.classId)!;
    const cacheId = cacheIdFor({ id: ref.classId, name: ref.className }, ref.groups);
    setActiveSchedule(ref.className, buildTimetable(raw, ref.className, ref.groups), cacheId, {
      ...scheduleOptionsFor(raw),
      rotation: ref.rotation || null,
    });
    let changes: ReturnType<typeof getChangesForDate> = [];
    if (activeScheduleHasChanges()) {
      // změny se parsují pro aktivní třídu – stahují se zvlášť pro každou třídu
      if (!changesCache.has(ref.className)) changesCache.set(ref.className, await fetchMultiDaySuplovani());
      const data = changesCache.get(ref.className)!;
      const [y, m, d] = isoDate.split('-').map(Number);
      if (data.source === 'live') changes = getChangesForDate(`${d}.${m}.${y}`, data.days);
    }
    const [y, m, d] = isoDate.split('-').map(Number);
    const lessons: Record<number, ServerLesson> = getEffectiveDayLessons(new Date(y, m - 1, d, 12), changes);
    const periods = getActivePeriods();
    for (const [p, l] of Object.entries(lessons)) l.startTime = periods.find(x => x.period === Number(p))?.startTime;
    return lessons;
  } catch (err) {
    console.log(`Rozvrh třídy ${ref.className} se nepodařilo načíst:`, err instanceof Error ? err.message : err);
    return null;
  } finally {
    resetActiveSchedule();
  }
}
