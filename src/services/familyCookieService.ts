// Cukroví: společný seznam celé rodiny (kolekce family_cookies, pole familyId).
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { CookieStatus, FamilyCookie } from '../types';
import { seasonForNew } from '../data/cookieSeason';

export function subscribeFamilyCookies(familyId: string, cb: (list: FamilyCookie[]) => void) {
  return onSnapshot(
    query(collection(db, 'family_cookies'), where('familyId', '==', familyId)),
    snap => cb(
      snap.docs
        .map(d => ({ id: d.id, ...d.data() } as FamilyCookie))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    ),
    err => { console.warn('Načtení cukroví selhalo:', err); cb([]); }
  );
}

export async function createFamilyCookie(data: {
  familyId: string; title: string; status: CookieStatus; notes?: string; createdBy: string; createdByName: string;
}): Promise<void> {
  const now = new Date().toISOString();
  await addDoc(collection(db, 'family_cookies'), {
    familyId: data.familyId,
    title: data.title,
    status: data.status,
    notes: data.notes || '',
    createdBy: data.createdBy,
    createdByName: data.createdByName,
    createdAt: now,
    updatedAt: now,
    season: seasonForNew(),
  });
}

export async function updateFamilyCookie(id: string, data: Partial<Pick<FamilyCookie, 'title' | 'status' | 'notes'>>): Promise<void> {
  await updateDoc(doc(db, 'family_cookies', id), { ...data, updatedAt: new Date().toISOString() });
}

export async function deleteFamilyCookie(id: string): Promise<void> {
  await deleteDoc(doc(db, 'family_cookies', id));
}
