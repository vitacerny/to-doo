// Kdo smí upravovat akci v kalendáři a dokdy se ukazuje okno s upozorněním (čistá logika, bez databáze).
//
// Autor může akci měnit, když se ho týká, nebo dokud ji nikdo z označených nepotvrdil v okně upozornění.
// Označený může akci měnit, jakmile ji potvrdí (editors) – a dokud je u ní označený.
// Stejná pravidla hlídá i databáze (firestore.rules, calendar_events).

import type { CalendarEvent, FamilyCalendarEntry, FamilyNotice } from '../types';

type Access = Pick<CalendarEvent, 'userId' | 'participants' | 'editors'>;

/** Označení, kteří akci potvrdili a pořád se jich týká */
export const activeEditors = (ev: Access): string[] =>
  (ev.editors || []).filter(u => (ev.participants || []).includes(u));

export function canEditEvent(ev: Access, uid: string | undefined): boolean {
  if (!uid) return false;
  const editors = activeEditors(ev);
  if (ev.userId !== uid) return editors.includes(uid);
  return !ev.participants?.length || ev.participants.includes(uid) || editors.length === 0;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Upozornění s aktuálním názvem a termínem – akci mohl mezitím někdo přesunout nebo upravit */
export function withCurrentEvent(n: FamilyNotice, entries: FamilyCalendarEntry[]): FamilyNotice {
  if (n.seriesId) {
    const lastDate = entries.filter(e => e.recurringSeriesId === n.seriesId).map(e => e.date).sort().pop();
    return lastDate ? { ...n, lastDate } : n;
  }
  const e = n.eventId ? entries.find(x => x.eventId === n.eventId) : undefined;
  return e ? { ...n, title: e.title || n.title, date: e.date, startTime: e.startTime, endTime: e.endTime } : n;
}

/** Akce už skončila (u opakované poslední termín) – okno s upozorněním se už neukazuje */
export function noticeExpired(n: FamilyNotice, now = new Date()): boolean {
  if (n.kind && n.kind !== 'event') return false;
  if (!n.date) return false;
  if (n.recurring && !n.lastDate) return false; // starší upozornění na sérii: konec neznáme
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const last = n.lastDate || n.date;
  if (last !== today) return last < today;
  return !!n.endTime && (!n.startTime || n.endTime > n.startTime) && n.endTime <= `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}
