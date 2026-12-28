// Rodinný kalendář. Každý člen do kolekce family_calendar zrcadlí ze svého kalendáře to,
// co má rodina vidět:
//   - události s viditelností „pro všechny“ (i starší bez nastavení) celé,
//   - doučování vždy, ale jen jako obsazený čas a místo (bez žáka, předmětu a poznámek),
//   - události „jen pro mě“ vůbec (kromě označených členů, kterých se týkají – ti je vidí).
// Ostatní členové čtou jen tuto kolekci, k vlastnímu kalendáři ostatních se nedostanou.

import { collection, doc, onSnapshot, query, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { CalendarEvent, FamilyCalendarEntry, UserProfile } from '../types';
import { familyNameOf } from './familyService';

const COLLECTION = 'family_calendar';
const KEEP_PAST_DAYS = 60; // starší události se do rodiny nezrcadlí

export interface FamilyCalendarDoc extends FamilyCalendarEntry {
  id: string;
}

export function subscribeFamilyCalendar(familyId: string, cb: (docs: FamilyCalendarDoc[]) => void) {
  return onSnapshot(
    query(collection(db, COLLECTION), where('familyId', '==', familyId)),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...(d.data() as FamilyCalendarEntry) }))),
    err => { console.warn('Načtení rodinného kalendáře selhalo:', err); }
  );
}

const isTutoring = (ev: CalendarEvent) => ev.category === 'tutoring' || !!ev.tutoring;

/** Co z události uvidí rodina (null = nic) */
export function toFamilyEntry(ev: CalendarEvent, profile: UserProfile): FamilyCalendarEntry | null {
  if (!profile.familyId) return null;
  const base = {
    familyId: profile.familyId,
    ownerUid: profile.uid,
    ownerName: familyNameOf(profile),
    eventId: ev.id,
    date: ev.date,
    ...(ev.startTime ? { startTime: ev.startTime } : {}),
    ...(ev.endTime ? { endTime: ev.endTime } : {})
  };
  if (isTutoring(ev)) {
    return { ...base, kind: 'busy', ...(ev.tutoring?.place ? { place: ev.tutoring.place } : {}) };
  }
  // „Jen pro mě“: rodina nevidí nic – kromě označených členů, kterých se akce týká
  const others = (ev.participants || []).filter(u => u !== profile.uid);
  if (ev.visibility === 'private' && others.length === 0) return null;
  return {
    ...base,
    kind: 'event',
    ...(ev.participants?.length ? { participants: ev.participants } : {}),
    ...(ev.editors?.length ? { editors: ev.editors } : {}),
    ...(others.length && ev.recurringSeriesId ? { recurringSeriesId: ev.recurringSeriesId } : {}),
    ...(ev.visibility === 'private' ? { visibility: 'private' as const } : {}),
    title: ev.title,
    ...(ev.description ? { description: ev.description } : {}),
    color: ev.color,
    category: ev.category,
    isDone: !!ev.isDone
  };
}

const stable = (e: FamilyCalendarEntry) =>
  JSON.stringify(Object.keys(e).sort().map(k => [k, (e as any)[k]]));

/**
 * Srovná sdílené kopie přihlášeného s jeho kalendářem (přidá, upraví, smaže).
 * existing = aktuální obsah family_calendar pro rodinu (z subscribeFamilyCalendar).
 */
export async function syncFamilyCalendar(
  events: CalendarEvent[],
  profile: UserProfile,
  existing: FamilyCalendarDoc[]
): Promise<number> {
  if (!profile.familyId) return 0;
  const cutoff = new Date(Date.now() - KEEP_PAST_DAYS * 86400000).toISOString().slice(0, 10);

  const desired = new Map<string, FamilyCalendarEntry>();
  for (const ev of events) {
    if (ev.userId !== profile.uid || ev.date < cutoff) continue;
    const entry = toFamilyEntry(ev, profile);
    if (entry) desired.set(`${profile.uid}_${ev.id}`, entry);
  }
  const mine = new Map(existing.filter(d => d.ownerUid === profile.uid).map(d => {
    const { id, ...rest } = d;
    return [id, rest as FamilyCalendarEntry];
  }));

  const ops: { id: string; entry: FamilyCalendarEntry | null }[] = [];
  for (const [id, entry] of desired) {
    const cur = mine.get(id);
    if (!cur || stable(cur) !== stable(entry)) ops.push({ id, entry });
  }
  for (const id of mine.keys()) {
    if (!desired.has(id)) ops.push({ id, entry: null });
  }

  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) {
      const ref = doc(db, COLLECTION, op.id);
      if (op.entry) batch.set(ref, op.entry);
      else batch.delete(ref);
    }
    await batch.commit();
  }
  return ops.length;
}

const PLACE_LABEL: Record<string, string> = { library: 'Knihovna', office: 'Kancl' };

/** Sdílená kopie jiného člena -> událost do kalendáře (upravovat ji smí jen označený, který ji potvrdil) */
export function familyDocToEvent(d: FamilyCalendarDoc): CalendarEvent {
  const busy = d.kind === 'busy';
  return {
    id: `fam_${d.id}`,
    userId: d.ownerUid,
    title: busy
      ? `Doučování · ${d.ownerName}${d.place ? ` · ${PLACE_LABEL[d.place] || d.place}` : ''}`
      : `${d.title || ''} · ${d.ownerName}`,
    description: busy ? undefined : d.description,
    date: d.date,
    startTime: d.startTime,
    endTime: d.endTime,
    color: busy ? 'slate' : (d.color || 'slate'),
    category: busy ? 'event' : (d.category || 'event'),
    isDone: busy ? false : d.isDone,
    createdAt: '',
    ...(d.participants ? { participants: d.participants } : {}),
    ...(d.editors ? { editors: d.editors } : {}),
    ...(d.recurringSeriesId ? { recurringSeriesId: d.recurringSeriesId } : {}),
    ...(d.visibility ? { visibility: d.visibility } : {}),
    ...(busy ? {} : { sharedSource: { docId: d.id, eventId: d.eventId, title: d.title || '' } }),
    familyOwnerName: d.ownerName
  };
}
