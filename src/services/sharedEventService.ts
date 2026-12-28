// Akce, kterou založil někdo jiný z rodiny: potvrzení v okně upozornění (tím člen získá úpravy),
// změna a smazání. Originál zůstává v calendar_events u autora; zároveň se mění i sdílená kopie
// ve family_calendar, aby změnu hned viděla celá rodina a nečekalo se, až autor otevře appku.

import { arrayUnion, collection, deleteField, doc, documentId, getDocsFromServer, query, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { CalendarEvent, FamilyNotice } from '../types';

const EVENTS = 'calendar_events';
const FAMILY = 'family_calendar';
const CHUNK = 15; // pravidla dovolí v jedné dávce jen 20 dotazů na jiné dokumenty

export type SharedEventPatch = Partial<Pick<CalendarEvent,
  'title' | 'description' | 'date' | 'startTime' | 'endTime' | 'color' | 'category' | 'visibility' | 'participants' | 'isDone'>>;

const requireOnline = () => {
  if (!navigator.onLine) throw new Error('Akci od jiného člena rodiny jde měnit jen s připojením k internetu.');
};

/**
 * „Rozumím“ / „Ukázat v kalendáři“: přihlášený od teď může akci (u série všechny budoucí termíny) upravovat.
 * Akce, která už neexistuje nebo se ho netýká, se přeskočí. Bez připojení skončí chybou.
 */
export async function confirmNoticeEvents(uid: string, n: FamilyNotice, today: string): Promise<void> {
  if (!n.eventId && !n.seriesId) return; // starší upozornění bez odkazu na akci
  const snap = await getDocsFromServer(query(
    collection(db, EVENTS),
    where('participants', 'array-contains', uid),
    n.seriesId ? where('recurringSeriesId', '==', n.seriesId) : where(documentId(), '==', n.eventId)
  ));
  const todo = snap.docs.filter(d => {
    const ev = d.data() as CalendarEvent;
    return (!n.seriesId || ev.date >= today) && !(ev.editors || []).includes(uid);
  });
  for (let i = 0; i < todo.length; i += 400) {
    const batch = writeBatch(db);
    todo.slice(i, i + 400).forEach(d => batch.update(d.ref, { editors: arrayUnion(uid) }));
    await batch.commit();
  }
  // Sdílená kopie ještě nemusí existovat (autor ji zapisuje s malým zpožděním) – pak ji doplní jeho appka
  for (let i = 0; i < todo.length; i += CHUNK) {
    await Promise.all(todo.slice(i, i + CHUNK).map(d =>
      updateDoc(doc(db, FAMILY, `${(d.data() as CalendarEvent).userId}_${d.id}`), { editors: arrayUnion(uid) })
        .catch(err => console.warn('Sdílená kopie akce se zatím neupravila:', err))));
  }
}

export async function updateSharedEvent(ev: CalendarEvent, patch: SharedEventPatch): Promise<void> {
  if (!ev.sharedSource) return;
  requireOnline();
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) data[k] = v === undefined ? deleteField() : v;
  const copy = { ...data };
  // Kopie drží stejný tvar, jaký zapisuje autor (toFamilyEntry): prázdný popis a „pro všechny“ v ní nejsou
  if ('description' in patch && !patch.description) copy.description = deleteField();
  if ('visibility' in patch && patch.visibility !== 'private') copy.visibility = deleteField();
  const batch = writeBatch(db);
  batch.update(doc(db, EVENTS, ev.sharedSource.eventId), { ...data, updatedAt: new Date().toISOString() });
  batch.update(doc(db, FAMILY, ev.sharedSource.docId), copy);
  await batch.commit();
}

export async function deleteSharedEvents(list: CalendarEvent[]): Promise<void> {
  requireOnline();
  const sources = list.flatMap(e => (e.sharedSource ? [e.sharedSource] : []));
  for (let i = 0; i < sources.length; i += CHUNK) {
    const batch = writeBatch(db);
    for (const s of sources.slice(i, i + CHUNK)) {
      batch.delete(doc(db, EVENTS, s.eventId));
      batch.delete(doc(db, FAMILY, s.docId));
    }
    await batch.commit();
  }
}
