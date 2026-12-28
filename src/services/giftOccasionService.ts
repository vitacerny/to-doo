// Příležitosti k dárkům (kolekce gift_occasions) – soukromé, vidí je jen vlastník.
import { collection, deleteDoc, doc, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { GiftOccasion } from '../types';

const COLLECTION = 'gift_occasions';
const cacheKey = (uid: string) => `gift_occasions_${uid}`;

const readCache = (uid: string): GiftOccasion[] | null => {
  try { return JSON.parse(localStorage.getItem(cacheKey(uid)) || 'null'); } catch { return null; }
};

export function subscribeGiftOccasions(uid: string, cb: (list: GiftOccasion[]) => void) {
  // Bez připojení se použije poslední známý stav – jinak by dárky vypadaly, že k ničemu nepatří
  const cached = readCache(uid);
  if (cached) cb(cached);
  return onSnapshot(query(collection(db, COLLECTION), where('userId', '==', uid)), snap => {
    if (snap.metadata.fromCache && snap.empty) { if (!cached) cb([]); return; }
    const list = snap.docs.map(d => ({ ...(d.data() as GiftOccasion), id: d.id }));
    try { localStorage.setItem(cacheKey(uid), JSON.stringify(list)); } catch { /* plná paměť nevadí */ }
    cb(list);
  }, err => { console.warn('Načtení příležitostí k dárkům selhalo:', err); cb(readCache(uid) || []); });
}

export const newOccasionId = () => doc(collection(db, COLLECTION)).id;

export function saveGiftOccasion(o: GiftOccasion): Promise<void> {
  const { id, ...data } = o;
  return setDoc(doc(db, COLLECTION, id), Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)));
}

export const deleteGiftOccasion = (id: string): Promise<void> => deleteDoc(doc(db, COLLECTION, id));
