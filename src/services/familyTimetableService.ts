// Rozvrhy členů rodiny (záložka Škola). Každý člen má nejvýš jeden rozvrh, zakládá ho admin
// nebo člen sám. Všichni v rodině vidí všechny rozvrhy (i se suplováním), písemky jen vlastník.

import { collection, deleteDoc, doc, onSnapshot, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { FamilyTimetable, SchoolClassRef, UserProfile } from '../types';
import { resetActiveSchedule, setActiveSchedule, getActiveCacheId, RotationAnchor } from '../data/schoolTimetable';
import { buildTimetable, cacheIdFor, fetchClassTimetable, getCachedRaw, scheduleOptionsFor, usesBuiltInTimetable } from './classTimetableService';
import { familyNameOf } from './familyService';

const COLLECTION = 'family_timetables';

export function subscribeFamilyTimetables(familyId: string, cb: (list: FamilyTimetable[]) => void) {
  return onSnapshot(
    query(collection(db, COLLECTION), where('familyId', '==', familyId)),
    snap => cb(snap.docs.map(d => d.data() as FamilyTimetable)),
    err => { console.warn('Načtení rozvrhů rodiny selhalo:', err); cb([]); }
  );
}

export async function saveFamilyTimetable(
  familyId: string,
  owner: UserProfile,
  cls: SchoolClassRef,
  groups: string[],
  createdBy: string
): Promise<void> {
  const t: FamilyTimetable = {
    ownerUid: owner.uid,
    ownerName: familyNameOf(owner),
    familyId,
    classId: cls.id,
    className: cls.name,
    groups,
    createdBy,
    updatedAt: new Date().toISOString()
  };
  await setDoc(doc(db, COLLECTION, owner.uid), t);
}

export async function deleteFamilyTimetable(ownerUid: string): Promise<void> {
  await deleteDoc(doc(db, COLLECTION, ownerUid));
}

/** Admin s ručně opsaným rozvrhem 8.A ho má v rodině automaticky jako svůj rozvrh */
export async function ensureBuiltInTimetable(profile: UserProfile, existing: FamilyTimetable[]): Promise<void> {
  if (!profile.familyId || !usesBuiltInTimetable(profile)) return;
  if (existing.some(t => t.ownerUid === profile.uid)) return;
  const t: FamilyTimetable = {
    ownerUid: profile.uid,
    ownerName: familyNameOf(profile),
    familyId: profile.familyId,
    builtIn: true,
    className: '8.A',
    groups: [],
    createdBy: profile.uid,
    updatedAt: new Date().toISOString()
  };
  await setDoc(doc(db, COLLECTION, profile.uid), t);
}

const expectedCacheId = (t: FamilyTimetable) =>
  t.builtIn || !t.classId ? '' : cacheIdFor({ id: t.classId, name: t.className }, t.groups);

/** Je daný rozvrh právě aktivní (zobrazitelný)? */
export const isTimetableActive = (t: FamilyTimetable) => getActiveCacheId() === expectedCacheId(t);

/** Přepne aktivní rozvrh na rozvrh člena (stáhne rozvrh třídy, pokud v zařízení chybí) */
export async function activateFamilyTimetable(t: FamilyTimetable): Promise<void> {
  if (t.builtIn || !t.classId) {
    resetActiveSchedule();
    return;
  }
  let raw = getCachedRaw(t.classId);
  const stale = !raw || Date.now() - new Date(raw.fetchedAt).getTime() > 24 * 3600 * 1000;
  if (stale) {
    try {
      raw = await fetchClassTimetable(t.classId);
    } catch (err) {
      if (!raw) throw err; // bez sítě aspoň starší kopie
    }
  }
  setActiveSchedule(t.className, buildTimetable(raw!, t.className, t.groups), expectedCacheId(t), {
    ...scheduleOptionsFor(raw!),
    rotation: t.rotation || null,
    rotationTarget: { kind: 'family', ownerUid: t.ownerUid }
  });
}

/** Uloží, co má člen v daném týdnu u střídaných hodin T1/T2/T3 */
export async function saveFamilyRotation(ownerUid: string, rotation: RotationAnchor): Promise<void> {
  await updateDoc(doc(db, COLLECTION, ownerUid), { rotation, updatedAt: new Date().toISOString() });
}
