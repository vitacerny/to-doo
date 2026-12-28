// Upozornění pro členy rodiny, které někdo označil u akce v kalendáři.
// Ukážou se v appce při nejbližším otevření; push pošle serverový běh (scripts/family-notices.mjs).

import { collection, doc, onSnapshot, query, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { FamilyNotice, UserProfile } from '../types';
import { familyNameOf } from './familyService';

const COLLECTION = 'family_notices';

export interface NoticeEvent {
  title: string;
  date: string;
  startTime?: string;
  endTime?: string;
  recurring?: boolean;
  changed?: boolean;
  lastDate?: string; // u opakované akce poslední termín
  eventId?: string;
  seriesId?: string;
}

/** Pošle upozornění označeným členům (autor sám sobě nic neposílá) */
export async function sendEventNotices(from: UserProfile, toUids: string[], ev: NoticeEvent): Promise<void> {
  const targets = [...new Set(toUids)].filter(u => u && u !== from.uid);
  if (!from.familyId || targets.length === 0) return;
  const batch = writeBatch(db);
  const now = new Date().toISOString();
  for (const toUid of targets) {
    const ref = doc(collection(db, COLLECTION));
    const notice: Omit<FamilyNotice, 'id'> = {
      familyId: from.familyId,
      toUid,
      fromUid: from.uid,
      fromName: familyNameOf(from),
      title: ev.title,
      date: ev.date,
      ...(ev.startTime ? { startTime: ev.startTime } : {}),
      ...(ev.endTime ? { endTime: ev.endTime } : {}),
      ...(ev.recurring ? { recurring: true } : {}),
      ...(ev.changed ? { changed: true } : {}),
      ...(ev.lastDate ? { lastDate: ev.lastDate } : {}),
      ...(ev.eventId ? { eventId: ev.eventId } : {}),
      ...(ev.seriesId ? { seriesId: ev.seriesId } : {}),
      createdAt: now,
      seen: false,
      pushed: false
    };
    batch.set(ref, notice);
  }
  await batch.commit();
}

export function subscribeMyNotices(uid: string, cb: (list: FamilyNotice[]) => void) {
  return onSnapshot(
    query(collection(db, COLLECTION), where('toUid', '==', uid), where('seen', '==', false)),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<FamilyNotice, 'id'>) }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
    err => { console.warn('Načtení upozornění selhalo:', err); cb([]); }
  );
}

export async function markNoticesSeen(ids: string[]): Promise<void> {
  await Promise.all(ids.map(id => updateDoc(doc(db, COLLECTION, id), { seen: true })));
}
