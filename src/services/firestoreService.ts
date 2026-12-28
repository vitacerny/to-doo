import { 
  collection, 
  doc, 
  addDoc, 
  setDoc,
  updateDoc, 
  deleteDoc, 
  onSnapshot, 
  query, 
  where,
  or,
  arrayUnion,
  arrayRemove,
  deleteField
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { canEditEvent } from './eventAccess';
import { Project, Section, Task, ChristmasGift, CalendarEvent, PendingCompensation, SchoolLessonEvent, DailySummary } from '../types';

// Chyby synchronizace s databází – kromě konzole je ukáže i lišta v aplikaci (App.tsx),
// aby bylo na mobilu vidět, že se něco neuložilo (např. chybějící oprávnění ve Firestore).
export const SYNC_ERROR_EVENT = 'taskflow_sync_error';
const reportSyncError = (what: string, err: unknown) => {
  console.warn(what, err);
  const code = (err as { code?: string })?.code || (err instanceof Error ? err.message : String(err));
  window.dispatchEvent(new CustomEvent(SYNC_ERROR_EVENT, { detail: `${what} (${code})` }));
};

// PROJECTS
// Jen projekty, které uživatel založil nebo do kterých byl přidán jako člen (ne projekty ostatních účtů)
export const subscribeProjects = (userId: string, callback: (projects: Project[]) => void) => {
  const q = query(
    collection(db, 'projects'),
    or(where('ownerId', '==', userId), where('members', 'array-contains', userId))
  );
  return onSnapshot(q, (snapshot) => {
    const projects: Project[] = [];
    snapshot.forEach((doc) => {
      projects.push({ id: doc.id, ...doc.data() } as Project);
    });
    projects.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    callback(projects);
  }, (err) => {
    console.error("subscribeProjects error:", err);
  });
};

export const createProject = async (data: Omit<Project, 'id' | 'createdAt'>) => {
  const docRef = await addDoc(collection(db, 'projects'), {
    ...data,
    createdAt: new Date().toISOString()
  });

  // Create a default section
  await addDoc(collection(db, 'sections'), {
    projectId: docRef.id,
    name: 'Obecné',
    order: 0
  });

  return docRef.id;
};

export const deleteProject = async (projectId: string) => {
  await deleteDoc(doc(db, 'projects', projectId));
};

/** Uzavření projektu / vrácení mezi rozdělané (smí jen zakladatel – hlídají i pravidla) */
export const setProjectDone = async (projectId: string, done: boolean) => {
  await updateDoc(doc(db, 'projects', projectId), {
    done,
    doneAt: done ? new Date().toISOString() : deleteField()
  });
};

export const addProjectMember = async (projectId: string, userUid: string) => {
  const projectRef = doc(db, 'projects', projectId);
  await updateDoc(projectRef, {
    members: arrayUnion(userUid)
  });
};

export const removeProjectMember = async (projectId: string, userUid: string) => {
  const projectRef = doc(db, 'projects', projectId);
  await updateDoc(projectRef, {
    members: arrayRemove(userUid)
  });
};

// SECTIONS
export const subscribeSections = (projectId: string, callback: (sections: Section[]) => void) => {
  const q = query(
    collection(db, 'sections'), 
    where('projectId', '==', projectId)
  );
  return onSnapshot(q, (snapshot) => {
    const sections: Section[] = [];
    snapshot.forEach((doc) => {
      sections.push({ id: doc.id, ...doc.data() } as Section);
    });
    sections.sort((a, b) => (a.order || 0) - (b.order || 0));
    callback(sections);
  }, (err) => {
    console.error("subscribeSections error:", err);
  });
};

export const createSection = async (projectId: string, name: string, order: number) => {
  return await addDoc(collection(db, 'sections'), {
    projectId,
    name,
    order
  });
};

export const deleteSection = async (sectionId: string) => {
  await deleteDoc(doc(db, 'sections', sectionId));
};

// TASKS
export const subscribeTasks = (projectId: string, callback: (tasks: Task[]) => void) => {
  const q = query(
    collection(db, 'tasks'), 
    where('projectId', '==', projectId)
  );
  return onSnapshot(q, (snapshot) => {
    const tasks: Task[] = [];
    snapshot.forEach((doc) => {
      tasks.push({ id: doc.id, ...doc.data() } as Task);
    });
    tasks.sort((a, b) => (a.order || 0) - (b.order || 0));
    callback(tasks);
  }, (err) => {
    console.error("subscribeTasks error:", err);
  });
};

export const createTask = async (task: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>) => {
  const now = new Date().toISOString();
  return await addDoc(collection(db, 'tasks'), {
    ...task,
    ...(auth.currentUser ? { createdBy: auth.currentUser.uid } : {}),
    createdAt: now,
    updatedAt: now
  });
};

export const updateTask = async (taskId: string, data: Partial<Task>) => {
  const taskRef = doc(db, 'tasks', taskId);
  // undefined Firestore nepřijme (uložení by spadlo) – prázdné pole se z dokumentu smaže
  const clean = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v === undefined ? deleteField() : v]));
  await updateDoc(taskRef, {
    ...clean,
    updatedAt: new Date().toISOString()
  });
};

export const deleteTask = async (taskId: string) => {
  await deleteDoc(doc(db, 'tasks', taskId));
};

// CHRISTMAS GIFTS (Robust Storage with LocalStorage fallback & sync)
const getStorageKey = (userId: string) => `christmas_gifts_${userId}`;

const getLocalGifts = (userId: string): ChristmasGift[] => {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
};

const saveLocalGifts = (userId: string, gifts: ChristmasGift[]) => {
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(gifts));
  } catch (e) {
    console.error("Error saving local gifts:", e);
  }
};

// Dispatch custom event to update subscribers locally across UI
const notifyGiftChange = (userId: string) => {
  window.dispatchEvent(new CustomEvent(`gifts_changed_${userId}`));
};

export const subscribeChristmasGifts = (userId: string, callback: (gifts: ChristmasGift[]) => void) => {
  // First, immediately return local cached gifts
  let currentGifts = getLocalGifts(userId);
  callback(currentGifts);

  // Listen to local storage changes
  const handleLocalChange = () => {
    currentGifts = getLocalGifts(userId);
    callback(currentGifts);
  };
  window.addEventListener(`gifts_changed_${userId}`, handleLocalChange);
  window.addEventListener('storage', handleLocalChange);

  // Also try Firestore subcollection / collection if rules permit, seamlessly merging
  let unsubFirestore: (() => void) | null = null;
  try {
    const q = query(collection(db, 'christmas_gifts'), where('userId', '==', userId));
    unsubFirestore = onSnapshot(q, (snapshot) => {
      const remoteGifts: ChristmasGift[] = [];
      snapshot.forEach((doc) => {
        remoteGifts.push({ id: doc.id, ...doc.data() } as ChristmasGift);
      });
      if (remoteGifts.length > 0) {
        saveLocalGifts(userId, remoteGifts);
        callback(remoteGifts);
      }
    }, () => {
      // Permission denied or offline -> Fallback gracefully to LocalStorage without error!
      callback(getLocalGifts(userId));
    });
  } catch {
    callback(getLocalGifts(userId));
  }

  return () => {
    window.removeEventListener(`gifts_changed_${userId}`, handleLocalChange);
    window.removeEventListener('storage', handleLocalChange);
    if (unsubFirestore) unsubFirestore();
  };
};

export const createChristmasGift = async (gift: Omit<ChristmasGift, 'id' | 'createdAt'>) => {
  const now = new Date().toISOString();
  const giftId = 'gift_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);

  const newGift: ChristmasGift = {
    id: giftId,
    userId: gift.userId,
    recipient: gift.recipient,
    title: gift.title,
    status: gift.status,
    price: gift.price,
    link: gift.link,
    notes: gift.notes,
    ...(gift.occasionId !== undefined ? { occasionId: gift.occasionId, occasionYear: gift.occasionYear ?? 0 } : {}),
    createdAt: now
  };

  // 1. Save locally immediately (100% reliable)
  const localList = getLocalGifts(gift.userId);
  localList.unshift(newGift);
  saveLocalGifts(gift.userId, localList);
  notifyGiftChange(gift.userId);

  // 2. Best-effort background sync to Firestore
  try {
    const payload: Record<string, any> = {
      userId: gift.userId,
      recipient: gift.recipient,
      title: gift.title,
      status: gift.status,
      createdAt: now
    };
    if (gift.price !== undefined) payload.price = gift.price;
    if (gift.link !== undefined) payload.link = gift.link;
    if (gift.notes !== undefined) payload.notes = gift.notes;
    if (gift.occasionId !== undefined) { payload.occasionId = gift.occasionId; payload.occasionYear = gift.occasionYear ?? 0; }

    // stejné id jako v místní kopii – jinak by hned následná úprava dárku nenašla záznam v databázi
    await setDoc(doc(db, 'christmas_gifts', giftId), payload);
  } catch (err) {
    console.warn("Firestore sync not available, saved locally:", err);
  }

  return giftId;
};

export const updateChristmasGift = async (giftId: string, data: Partial<ChristmasGift>) => {
  // 1. Update locally first
  // Find which user owns this gift
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('christmas_gifts_')) {
      const userId = key.replace('christmas_gifts_', '');
      const gifts = getLocalGifts(userId);
      const index = gifts.findIndex(g => g.id === giftId);
      if (index !== -1) {
        gifts[index] = { ...gifts[index], ...data };
        saveLocalGifts(userId, gifts);
        notifyGiftChange(userId);
        break;
      }
    }
  }

  // 2. Best-effort Firestore update
  try {
    const giftRef = doc(db, 'christmas_gifts', giftId);
    const payload: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) payload[key] = value;
    }
    await updateDoc(giftRef, payload);
  } catch (err) {
    console.warn("Firestore update skipped, stored locally:", err);
  }
};

export const deleteChristmasGift = async (giftId: string) => {
  // 1. Delete locally
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('christmas_gifts_')) {
      const userId = key.replace('christmas_gifts_', '');
      const gifts = getLocalGifts(userId);
      const filtered = gifts.filter(g => g.id !== giftId);
      if (filtered.length !== gifts.length) {
        saveLocalGifts(userId, filtered);
        notifyGiftChange(userId);
        break;
      }
    }
  }

  // 2. Best-effort Firestore delete
  try {
    await deleteDoc(doc(db, 'christmas_gifts', giftId));
  } catch (err) {
    console.warn("Firestore delete skipped, deleted locally:", err);
  }
};

// ==========================================
// PENDING COMPENSATIONS (Chybějící hodiny k nahrazení)
// ==========================================
const getCompensationsStorageKey = (userId: string) => `pending_compensations_${userId}`;

export const getLocalPendingCompensations = (userId: string): PendingCompensation[] => {
  try {
    const raw = localStorage.getItem(getCompensationsStorageKey(userId));
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
};

export const saveLocalPendingCompensations = (userId: string, comps: PendingCompensation[]) => {
  try {
    localStorage.setItem(getCompensationsStorageKey(userId), JSON.stringify(comps));
    window.dispatchEvent(new CustomEvent(`pending_compensations_changed_${userId}`));
  } catch (e) {
    console.error("Error saving pending compensations:", e);
  }
};

// Synchronizace mezi zařízeními (kolekce pending_compensations). Záznamy se jen přidávají a mažou:
// pendingUpload = ještě nepotvrzeno databází, nepotvrzená mazání čekají v seznamu níže.
const COMP_COLLECTION = 'pending_compensations';
const getCompPendingDeletesKey = (userId: string) => `pending_compensations_deletes_${userId}`;
const getCompMigratedKey = (userId: string) => `pending_compensations_synced_v1_${userId}`;

const getCompPendingDeletes = (userId: string): Set<string> => {
  try {
    const raw = localStorage.getItem(getCompPendingDeletesKey(userId));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
};

const saveCompPendingDeletes = (userId: string, ids: Set<string>) => {
  try {
    localStorage.setItem(getCompPendingDeletesKey(userId), JSON.stringify(Array.from(ids)));
  } catch {
    // ignorovat
  }
};

const uploadCompensation = (comp: PendingCompensation) => {
  const payload: Record<string, any> = {};
  for (const [k, v] of Object.entries(comp)) {
    if (v !== undefined && k !== 'id' && k !== 'pendingUpload') payload[k] = v;
  }
  setDoc(doc(db, COMP_COLLECTION, comp.id), payload)
    .then(() => {
      const list = getLocalPendingCompensations(comp.userId);
      const idx = list.findIndex(c => c.id === comp.id);
      if (idx !== -1 && list[idx].pendingUpload) {
        const updated = { ...list[idx] };
        delete updated.pendingUpload;
        list[idx] = updated;
        saveLocalPendingCompensations(comp.userId, list);
      }
    })
    .catch(err => reportSyncError('Nahrání hodiny k nahrazení do Firestore selhalo:', err));
};

const deleteCompensationRemote = (userId: string, id: string) => {
  deleteDoc(doc(db, COMP_COLLECTION, id))
    .then(() => {
      const ids = getCompPendingDeletes(userId);
      if (ids.delete(id)) saveCompPendingDeletes(userId, ids);
    })
    .catch(err => reportSyncError('Smazání hodiny k nahrazení ve Firestore selhalo:', err));
};

export const subscribePendingCompensations = (userId: string, callback: (comps: PendingCompensation[]) => void) => {
  // Jednorázově: záznamy z doby před synchronizací označit k nahrání
  try {
    if (!localStorage.getItem(getCompMigratedKey(userId))) {
      const list = getLocalPendingCompensations(userId).map(c => ({ ...c, pendingUpload: true }));
      localStorage.setItem(getCompensationsStorageKey(userId), JSON.stringify(list));
      localStorage.setItem(getCompMigratedKey(userId), new Date().toISOString());
    }
  } catch {
    // ignorovat
  }

  callback(getLocalPendingCompensations(userId));
  const handler = () => callback(getLocalPendingCompensations(userId));
  window.addEventListener(`pending_compensations_changed_${userId}`, handler);
  window.addEventListener('storage', handler);

  let unsubFirestore: (() => void) | null = null;
  try {
    const q = query(collection(db, COMP_COLLECTION), where('userId', '==', userId));
    unsubFirestore = onSnapshot(q, (snapshot) => {
      if (snapshot.metadata.fromCache) return;
      const pendingDeletes = getCompPendingDeletes(userId);
      const merged: PendingCompensation[] = [];
      snapshot.forEach((d) => {
        if (pendingDeletes.has(d.id)) {
          deleteCompensationRemote(userId, d.id);
          return;
        }
        merged.push({ id: d.id, ...d.data() } as PendingCompensation);
      });
      for (const id of Array.from(pendingDeletes)) {
        if (!snapshot.docs.some(d => d.id === id)) pendingDeletes.delete(id);
      }
      saveCompPendingDeletes(userId, pendingDeletes);

      // Lokální záznamy, které v databázi nejsou: čekající na nahrání ponechat, ostatní byly smazány jinde
      const remoteIds = new Set(merged.map(c => c.id));
      for (const loc of getLocalPendingCompensations(userId)) {
        if (remoteIds.has(loc.id) || !loc.pendingUpload) continue;
        merged.push(loc);
        uploadCompensation(loc);
      }
      merged.sort((a, b) => (a.cancelledAt || '').localeCompare(b.cancelledAt || ''));
      saveLocalPendingCompensations(userId, merged);
    }, (err) => {
      reportSyncError('Synchronizace hodin k nahrazení s Firestore selhala:', err);
    });
  } catch {
    // offline – zůstávají lokální data
  }

  return () => {
    window.removeEventListener(`pending_compensations_changed_${userId}`, handler);
    window.removeEventListener('storage', handler);
    if (unsubFirestore) unsubFirestore();
  };
};

export const addPendingCompensation = (comp: Omit<PendingCompensation, 'id' | 'cancelledAt'>) => {
  const list = getLocalPendingCompensations(comp.userId);
  const newComp: PendingCompensation = {
    ...comp,
    id: 'comp_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    cancelledAt: new Date().toISOString(),
    pendingUpload: true
  };
  list.push(newComp);
  saveLocalPendingCompensations(comp.userId, list);
  uploadCompensation(newComp);
  return newComp;
};

export const removePendingCompensation = (userId: string, compId: string) => {
  const list = getLocalPendingCompensations(userId);
  const filtered = list.filter(c => c.id !== compId);
  saveLocalPendingCompensations(userId, filtered);
  const ids = getCompPendingDeletes(userId);
  ids.add(compId);
  saveCompPendingDeletes(userId, ids);
  deleteCompensationRemote(userId, compId);
};
const getCalendarStorageKey = (userId: string) => `calendar_events_${userId}`;

/**
 * Zkontroluje a aktualizuje stavy hodin doučování:
 * 1. Hodiny bez stavu dostanou stav 'unprepared'.
 * 2. Pokud již nadešel čas konce hodiny:
 *    - 'unprepared' nebo 'prepared' u firmy -> automaticky přepne na 'unrecorded' ("nezapsáno")
 *    - 'unprepared' nebo 'prepared' u soukromého -> automaticky přepne na 'unpaid' ("nezaplaceno")
 */
export const syncTutoringStatuses = (events: CalendarEvent[]): { events: CalendarEvent[]; changed: boolean } => {
  const now = new Date();
  let changed = false;

  const updatedEvents = events.map(ev => {
    if (ev.category !== 'tutoring' || !ev.tutoring) return ev;

    const tut = { ...ev.tutoring };
    let evChanged = false;

    // Pokud ještě nemá žádný stav, výchozí je 'unprepared'
    if (!tut.status) {
      tut.status = 'unprepared';
      evChanged = true;
    }

    // Zkontrolujeme, zda již skončil čas hodiny
    const [year, month, day] = ev.date.split('-').map(Number);
    let endH = 23, endM = 59;
    if (ev.endTime) {
      const parts = ev.endTime.split(':').map(Number);
      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        endH = parts[0];
        endM = parts[1];
      }
    } else if (ev.startTime) {
      const parts = ev.startTime.split(':').map(Number);
      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        endH = parts[0] + 1; // výchozí 60 min
        endM = parts[1];
      }
    }

    const eventEndDate = new Date(year, month - 1, day, endH, endM, 0);

    // Pokud už hodina skončila a je stále ve stavu před hodinou (unprepared / prepared)
    if (now > eventEndDate && (tut.status === 'unprepared' || tut.status === 'prepared')) {
      if (tut.type === 'company') {
        tut.status = 'unrecorded';
        evChanged = true;
      } else {
        tut.status = 'unpaid';
        evChanged = true;
      }
    }

    if (evChanged) {
      changed = true;
      return { ...ev, tutoring: tut };
    }
    return ev;
  });

  return { events: updatedEvents, changed };
};

const getLocalCalendarEvents = (userId: string): CalendarEvent[] => {
  try {
    const raw = localStorage.getItem(getCalendarStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const { events: syncd, changed } = syncTutoringStatuses(parsed);
    if (changed) {
      saveLocalCalendarEvents(userId, syncd);
    }
    return syncd;
  } catch {
    return [];
  }
};

const saveLocalCalendarEvents = (userId: string, events: CalendarEvent[]) => {
  try {
    localStorage.setItem(getCalendarStorageKey(userId), JSON.stringify(events));
  } catch (e) {
    console.error("Error saving local calendar events:", e);
  }
};

const notifyCalendarChange = (userId: string) => {
  window.dispatchEvent(new CustomEvent(`calendar_events_changed_${userId}`));
};

// ---------- Synchronizace mezi zařízeními: neodeslané zápisy a mazání ----------

// ID záznamů smazaných na tomto zařízení, jejichž smazání v databázi ještě neprošlo
const getPendingDeletesKey = (userId: string) => `calendar_pending_deletes_${userId}`;

const getPendingDeletes = (userId: string): Set<string> => {
  try {
    const raw = localStorage.getItem(getPendingDeletesKey(userId));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
};

const savePendingDeletes = (userId: string, ids: Set<string>) => {
  try {
    localStorage.setItem(getPendingDeletesKey(userId), JSON.stringify(Array.from(ids)));
  } catch {
    // ignorovat
  }
};

const addPendingDelete = (userId: string, id: string) => {
  const ids = getPendingDeletes(userId);
  ids.add(id);
  savePendingDeletes(userId, ids);
};

const removePendingDelete = (userId: string, id: string) => {
  const ids = getPendingDeletes(userId);
  if (ids.delete(id)) savePendingDeletes(userId, ids);
};

const retryDelete = (userId: string, id: string) => {
  deleteDoc(doc(db, 'calendar_events', id))
    .then(() => removePendingDelete(userId, id))
    .catch(err => console.warn('Opakované smazání ve Firestore selhalo:', err));
};

// Nahraje celý záznam do Firestore (bez lokálních pomocných polí); po úspěchu zruší příznak pendingUpload
const uploadEventToFirestore = (ev: CalendarEvent) => {
  const payload: Record<string, any> = {};
  for (const [k, v] of Object.entries(ev)) {
    // editors zapisují jen označení členové při potvrzení – zastaralá místní kopie je nesmí přepsat
    if (v !== undefined && k !== 'id' && k !== 'pendingUpload' && k !== 'editors') payload[k] = v;
  }
  setDoc(doc(db, 'calendar_events', ev.id), payload, { merge: true })
    .then(() => {
      const list = getLocalCalendarEvents(ev.userId);
      const idx = list.findIndex(e => e.id === ev.id);
      if (idx !== -1 && list[idx].pendingUpload) {
        const updated = { ...list[idx] };
        delete updated.pendingUpload;
        list[idx] = updated;
        saveLocalCalendarEvents(ev.userId, list);
      }
    })
    .catch(err => reportSyncError('Nahrání záznamu do Firestore selhalo:', err));
};

// fromServer = data právě potvrzená serverem (první callback je jen z paměti zařízení a může být zastaralý)
export const subscribeCalendarEvents = (userId: string, callback: (events: CalendarEvent[], fromServer?: boolean) => void) => {
  // 1. Return immediately cached data
  let currentEvents = getLocalCalendarEvents(userId);
  callback(currentEvents);

  const handleLocalChange = () => {
    currentEvents = getLocalCalendarEvents(userId);
    callback(currentEvents);
  };

  window.addEventListener(`calendar_events_changed_${userId}`, handleLocalChange);
  window.addEventListener('storage', handleLocalChange);

  // 2. Sync with Firestore if possible
  let unsubFirestore: (() => void) | null = null;
  try {
    const q = query(collection(db, 'calendar_events'), where('userId', '==', userId));
    unsubFirestore = onSnapshot(q, { includeMetadataChanges: false }, (snapshot) => {
      // Snapshot jen z lokální cache SDK (např. offline) nemusí odpovídat serveru –
      // podle něj nic nemažeme ani nepřepisujeme.
      if (snapshot.metadata.fromCache) return;

      const pendingDeletes = getPendingDeletes(userId);
      const remoteEvents: CalendarEvent[] = [];
      snapshot.forEach((d) => {
        // Smazáno na tomto zařízení, ale mazání v databázi zatím neprošlo -> nezobrazovat a zkusit znovu
        const remote = { id: d.id, ...d.data() } as CalendarEvent;
        if (pendingDeletes.has(d.id)) {
          if (canEditEvent(remote, userId)) {
            retryDelete(userId, d.id);
            return;
          }
          // Akci mezitím převzal označený člen – autor ji už smazat nemůže, vrátí se do kalendáře
          removePendingDelete(userId, d.id);
          pendingDeletes.delete(d.id);
        }
        remoteEvents.push(remote);
      });
      // Mazání, která už v databázi nejsou, můžeme zapomenout
      for (const id of pendingDeletes) {
        if (!snapshot.docs.some(d => d.id === id)) removePendingDelete(userId, id);
      }

      {
        // Merge remote with local so any freshly edited local attributes aren't regressed by stale Firestore reads
        const localList = getLocalCalendarEvents(userId);
        const localMap = new Map(localList.map(e => [e.id, e]));

        // Detect if there are duplicates for the same day and category
        const merged: CalendarEvent[] = [];
        const seenKeys = new Set<string>();

        // Vyhrává novější verze podle updatedAt (změna z jiného zařízení, např. mobilu,
        // nesmí být přepsána starou lokální kopií). Bez časové značky na obou stranách
        // ponecháme lokální verzi (chrání čerstvé lokální úpravy před zastaralým snapshotem).
        const stamp = (e: CalendarEvent) => e.updatedAt || '';
        for (const rem of remoteEvents) {
          const loc = localMap.get(rem.id);
          let finalEv: CalendarEvent = rem;
          if (loc) {
            if (stamp(rem) > stamp(loc) || !canEditEvent(rem, userId)) {
              finalEv = rem;
            } else {
              finalEv = { ...rem, ...loc, editors: rem.editors };
              // Lokální verze je novější -> zápis do Firestore se zřejmě nepovedl (offline), zkusíme ho znovu
              if (stamp(loc) > stamp(rem)) {
                uploadEventToFirestore(loc);
              }
            }
          }
          // Záznam už v databázi je -> nahrání proběhlo
          if (finalEv.pendingUpload) {
            finalEv = { ...finalEv };
            delete finalEv.pendingUpload;
          }
          
          const uniqueKey = `${finalEv.date}_${finalEv.title}_${finalEv.category}`;
          if (!seenKeys.has(uniqueKey)) {
            seenKeys.add(uniqueKey);
            merged.push(finalEv);
          }
        }

        // Lokální záznamy, které v databázi nejsou:
        // - čekají na nahrání (vytvořeny offline) -> ponechat a zkusit nahrát znovu
        // - jinak byly smazány na jiném zařízení -> odstranit i tady
        const remoteIds = new Set(remoteEvents.map(r => r.id));
        // (Dřívější jednorázová "migrace" nahrávala všechny lokální záznamy chybějící v databázi –
        //  tím vracela hodiny zrušené na jiném zařízení. Odstraněno: nahráváme jen pendingUpload.)
        for (const loc of localList) {
          if (remoteIds.has(loc.id) || !loc.pendingUpload) continue;
          const uniqueKey = `${loc.date}_${loc.title}_${loc.category}`;
          if (!seenKeys.has(uniqueKey)) {
            seenKeys.add(uniqueKey);
            merged.push(loc);
            uploadEventToFirestore(loc);
          }
        }

        const { events: syncd } = syncTutoringStatuses(merged);
        saveLocalCalendarEvents(userId, syncd);
        callback(syncd, true);
      }
    }, () => {
      callback(getLocalCalendarEvents(userId));
    });
  } catch {
    callback(getLocalCalendarEvents(userId));
  }

  return () => {
    window.removeEventListener(`calendar_events_changed_${userId}`, handleLocalChange);
    window.removeEventListener('storage', handleLocalChange);
    if (unsubFirestore) unsubFirestore();
  };
};

export const createCalendarEvent = async (event: Omit<CalendarEvent, 'id' | 'createdAt'>) => {
  const now = new Date().toISOString();
  const eventId = 'cal_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);

  const newEvent: CalendarEvent = {
    id: eventId,
    userId: event.userId,
    title: event.title,
    description: event.description,
    date: event.date,
    startTime: event.startTime,
    endTime: event.endTime,
    color: event.color || 'blue',
    category: event.category || 'event',
    tutoring: event.tutoring,
    recurringSeriesId: event.recurringSeriesId,
    ...(event.skipHolidays ? { skipHolidays: true } : {}),
    isDone: event.isDone || false,
    ...(event.visibility ? { visibility: event.visibility } : {}),
    ...(event.participants ? { participants: event.participants } : {}),
    createdAt: now,
    updatedAt: now,
    // dokud databáze záznam nepotvrdí, nesmí ho synchronizace považovat za smazaný jinde
    pendingUpload: true
  };

  // 1. Save locally
  const localList = getLocalCalendarEvents(event.userId);
  localList.push(newEvent);
  saveLocalCalendarEvents(event.userId, localList);
  notifyCalendarChange(event.userId);

  // 2. Best-effort Firestore sync (při neúspěchu se nahrání zopakuje při další synchronizaci)
  uploadEventToFirestore(newEvent);

  return eventId;
};

/** Vlastní akce, kterou převzal označený člen (autora se netýká) – autor ji už nemění ani nemaže */
const isHandedOver = (eventId: string): boolean => {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith('calendar_events_')) continue;
    const userId = key.replace('calendar_events_', '');
    const ev = getLocalCalendarEvents(userId).find(e => e.id === eventId);
    if (ev) return !canEditEvent(ev, userId);
  }
  return false;
};

export const updateCalendarEvent = async (eventId: string, incoming: Partial<CalendarEvent>) => {
  if (isHandedOver(eventId)) return;
  // Časová značka změny – podle ní se při synchronizaci mezi zařízeními pozná novější verze
  const data: Partial<CalendarEvent> = { ...incoming, updatedAt: new Date().toISOString() };

  // 1. Update locally
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('calendar_events_')) {
      const userId = key.replace('calendar_events_', '');
      const events = getLocalCalendarEvents(userId);
      const index = events.findIndex(e => e.id === eventId);
      if (index !== -1) {
        events[index] = { ...events[index], ...data };
        saveLocalCalendarEvents(userId, events);
        notifyCalendarChange(userId);
        break;
      }
    }
  }

  // 2. Best-effort Firestore update
  try {
    const docRef = doc(db, 'calendar_events', eventId);
    const payload: Record<string, any> = {};
    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined) payload[k] = v;
    }
    // Pokud je přítomno tutoring, zkontrolujeme, že se status uloží a nepřepíše
    if (data.tutoring) {
      payload.tutoring = data.tutoring;
    }
    await setDoc(docRef, payload, { merge: true });
  } catch (err) {
    console.warn("Firestore update skipped, stored locally:", err);
  }
};

export const deleteCalendarEvent = async (eventId: string) => {
  if (isHandedOver(eventId)) return;
  // 1. Delete locally
  let ownerId: string | null = null;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('calendar_events_')) {
      const userId = key.replace('calendar_events_', '');
      const events = getLocalCalendarEvents(userId);
      const filtered = events.filter(e => e.id !== eventId);
      if (filtered.length !== events.length) {
        ownerId = userId;
        // Zapamatujeme si mazání, dokud ho databáze nepotvrdí (jinak by se záznam při synchronizaci vrátil)
        addPendingDelete(userId, eventId);
        saveLocalCalendarEvents(userId, filtered);
        notifyCalendarChange(userId);
        break;
      }
    }
  }

  // 2. Best-effort Firestore delete (při neúspěchu se zopakuje při další synchronizaci)
  try {
    await deleteDoc(doc(db, 'calendar_events', eventId));
    if (ownerId) removePendingDelete(ownerId, eventId);
  } catch (err) {
    console.warn("Firestore delete skipped, deleted locally:", err);
  }
};

/**
 * Přeuspořádá střídavé předměty (např. M, ČJ) v celé budoucí sérii doučování po změně, smazání nebo přidání lekce.
 * Pokud je zadáno seriesId, přeuspořádá danou sérii.
 * Pokud seriesId není k dispozici, ale je zadán studentColor, najde a přeuspořádá všechny lekce daného studenta.
 */
export const rebalanceTutoringSeries = async (
  seriesIdOrParam: string | { seriesId?: string; studentColor?: string },
  userId: string
) => {
  const allEvents = getLocalCalendarEvents(userId);
  const seriesId = typeof seriesIdOrParam === 'string' ? seriesIdOrParam : seriesIdOrParam.seriesId;
  const studentColor = typeof seriesIdOrParam === 'object' ? seriesIdOrParam.studentColor : undefined;

  let relevantEvents: CalendarEvent[] = [];
  if (seriesId) {
    relevantEvents = allEvents.filter(e => e.recurringSeriesId === seriesId || (studentColor && e.tutoring?.studentColor?.trim().toLowerCase() === studentColor.trim().toLowerCase()));
  } else if (studentColor) {
    relevantEvents = allEvents.filter(e => e.category === 'tutoring' && e.tutoring?.studentColor?.trim().toLowerCase() === studentColor.trim().toLowerCase());
  }

  if (relevantEvents.length === 0) return;

  // Najdeme vzor střídání (např. ["M", "ČJ"]) z událostí, které mají sequencePattern definovaný
  const evWithPattern = relevantEvents.find(e => e.tutoring?.sequencePattern && e.tutoring.sequencePattern.length >= 2);
  const pattern = evWithPattern?.tutoring?.sequencePattern;
  
  // Pokud student nemá žádné nastavené střídání (např. má jen pevnou matematiku), není co přeuspořádávat
  if (!pattern || pattern.length < 2) return;

  const targetSeriesId = seriesId || evWithPattern?.recurringSeriesId;

  // Seřadíme chronologicky
  relevantEvents.sort((a, b) => {
    const cmpDate = a.date.localeCompare(b.date);
    if (cmpDate !== 0) return cmpDate;
    return (a.startTime || '').localeCompare(b.startTime || '');
  });

  // Určíme výchozí předmět:
  // Pokud existuje první lekce v sérii s daným indexem 0, nebo vezmeme předmět první lekce
  // Zjistíme, jestli první lekce má specifický počátek
  let patternIdx = 0;
  const firstEvent = relevantEvents[0];
  if (firstEvent.tutoring?.subject) {
    const startIdxInPattern = pattern.indexOf(firstEvent.tutoring.subject);
    if (startIdxInPattern !== -1) {
      patternIdx = startIdxInPattern;
    }
  }

  // Projdeme události a zajistíme striktní střídání vzoru
  for (let i = 0; i < relevantEvents.length; i++) {
    const ev = relevantEvents[i];
    const expectedSubject = pattern[patternIdx % pattern.length];
    const colorName = ev.tutoring?.studentColor || studentColor || 'červená';
    const newTitle = `Doučování ${expectedSubject} (${colorName})`;

    const needsSubjectUpdate = ev.tutoring && ev.tutoring.subject !== expectedSubject;
    const needsTitleUpdate = ev.title !== newTitle;
    const needsSeriesId = targetSeriesId && ev.recurringSeriesId !== targetSeriesId;

    if (needsSubjectUpdate || needsTitleUpdate || needsSeriesId) {
      const updatedTutoring = {
        ...ev.tutoring!,
        studentColor: colorName,
        subject: expectedSubject,
        sequenceIndex: i,
        sequencePattern: pattern,
        status: ev.tutoring?.status // Explicitně zachováme stav (např. 'recorded', 'paid' apod.)
      };
      await updateCalendarEvent(ev.id, {
        title: newTitle,
        recurringSeriesId: ev.recurringSeriesId || targetSeriesId,
        tutoring: updatedTutoring
      });
    }
    patternIdx++;
  }
};

/**
 * Zajistí přidání jednorázové středeční hodiny Matematiky pro studenta červená, pokud ještě v kalendáři chybí,
 * a správně zkalibruje střídání předmětů.
 */
export const ensureWednesdayLessonForRedStudent = async (_userId: string) => {
  // Deprecated: No-op to prevent creating or overriding Wednesday lessons with default 16:30
  return;
};

/**
 * Zajistí pondělní doučování studenta modrá (18:00 - 19:00, 60 minut, průběžné, kancl) pro každé pondělí
 * a upraví i existující minulé/budoucí pondělní lekce z 18:30 (nebo 30min) na 18:00 - 19:00.
 */
export const ensureMondayLessonsForBlueStudent = async (userId: string) => {
  const allEvents = getLocalCalendarEvents(userId);
  let updated = false;

  // 1. Zkontrolujeme existující pondělní doučování studenta modrá a upravíme na 18:00 - 19:00 (v kanclu, protože končí v 19:00)
  for (let i = 0; i < allEvents.length; i++) {
    const ev = allEvents[i];
    const isBlue = ev.tutoring?.studentColor?.toLowerCase().includes('modr') || ev.title.toLowerCase().includes('modr');
    // Náhradní hodiny mají vlastní čas – ty neměníme
    const isCompensation = (ev.description || '').startsWith('Náhradní hodina');
    if (ev.category === 'tutoring' && isBlue && !isCompensation) {
      const d = new Date(ev.date + 'T12:00:00');
      if (d.getDay() === 1) { // Pondělí
        if (ev.startTime !== '18:00' || ev.endTime !== '19:00' || ev.tutoring?.place !== 'office') {
          allEvents[i] = {
            ...ev,
            startTime: '18:00',
            endTime: '19:00',
            tutoring: {
              ...ev.tutoring!,
              place: 'office',
              goal: 'continuous'
            }
          };
          updated = true;
        }
      }
    }
  }

  // 2. (Odstraněno) Automatické vytváření pondělní série: na novém zařízení s prázdnou
  //    lokální pamětí vytvářelo duplicitní sérii, která se pak nahrála do databáze.

  if (updated) {
    saveLocalCalendarEvents(userId, allEvents);
    notifyCalendarChange(userId);
  }
};

/**
 * Označí existující doučování studenta (např. modrá) jako průběžná (goal = 'continuous').
 */
export const markTutoringAsContinuousForStudent = (userId: string, studentColorName: string) => {
  const allEvents = getLocalCalendarEvents(userId);
  let updated = false;

  for (let i = 0; i < allEvents.length; i++) {
    const ev = allEvents[i];
    const match = ev.tutoring?.studentColor?.toLowerCase().includes(studentColorName.toLowerCase()) ||
      ev.title.toLowerCase().includes(studentColorName.toLowerCase());
    
    if (match && ev.tutoring && ev.tutoring.goal !== 'continuous') {
      allEvents[i] = {
        ...ev,
        tutoring: {
          ...ev.tutoring,
          goal: 'continuous'
        }
      };
      updated = true;
    }
  }

  if (updated) {
    saveLocalCalendarEvents(userId, allEvents);
    notifyCalendarChange(userId);
  }
};

// SCHOOL LESSON EVENTS (Písemka, Zkoušení, Domácí úkol na konkrétní hodinu)
const getSchoolEventsKey = (userId: string) => `school_lesson_events_${userId}`;

export const getLocalSchoolEvents = (userId: string): SchoolLessonEvent[] => {
  try {
    const raw = localStorage.getItem(getSchoolEventsKey(userId));
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
};

export const saveLocalSchoolEvents = (userId: string, events: SchoolLessonEvent[]) => {
  try {
    localStorage.setItem(getSchoolEventsKey(userId), JSON.stringify(events));
  } catch (e) {
    console.error("Error saving local school events:", e);
  }
};

const notifySchoolEventsChange = (userId: string) => {
  window.dispatchEvent(new CustomEvent(`school_events_changed_${userId}`));
};

// ---------- Synchronizace písemek / DÚ s Firestore (kolekce school_events) ----------
// Dřív byly jen v localStorage; v databázi jsou kvůli ranním souhrnům (počítá je GitHub Action)
// a kvůli shodě mezi zařízeními. Princip stejný jako u kalendáře: novější updatedAt vyhrává,
// pendingUpload = ještě nepotvrzeno databází, smazání čeká v seznamu pending deletes.
const SCHOOL_COLLECTION = 'school_events';
const getSchoolPendingDeletesKey = (userId: string) => `school_pending_deletes_${userId}`;
const getSchoolMigratedKey = (userId: string) => `school_events_synced_v1_${userId}`;

const getSchoolPendingDeletes = (userId: string): Set<string> => {
  try {
    const raw = localStorage.getItem(getSchoolPendingDeletesKey(userId));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
};

const saveSchoolPendingDeletes = (userId: string, ids: Set<string>) => {
  try {
    localStorage.setItem(getSchoolPendingDeletesKey(userId), JSON.stringify(Array.from(ids)));
  } catch {
    // ignorovat
  }
};

const deleteSchoolEventRemote = (userId: string, id: string) => {
  deleteDoc(doc(db, SCHOOL_COLLECTION, id))
    .then(() => {
      const ids = getSchoolPendingDeletes(userId);
      if (ids.delete(id)) saveSchoolPendingDeletes(userId, ids);
    })
    .catch(err => console.warn('Smazání písemky ve Firestore selhalo:', err));
};

const uploadSchoolEvent = (ev: SchoolLessonEvent) => {
  const payload: Record<string, any> = {};
  for (const [k, v] of Object.entries(ev)) {
    if (v !== undefined && k !== 'id' && k !== 'pendingUpload') payload[k] = v;
  }
  setDoc(doc(db, SCHOOL_COLLECTION, ev.id), payload, { merge: true })
    .then(() => {
      const list = getLocalSchoolEvents(ev.userId);
      const idx = list.findIndex(e => e.id === ev.id);
      if (idx !== -1 && list[idx].pendingUpload) {
        const updated = { ...list[idx] };
        delete updated.pendingUpload;
        list[idx] = updated;
        saveLocalSchoolEvents(ev.userId, list);
      }
    })
    .catch(err => reportSyncError('Nahrání písemky do Firestore selhalo:', err));
};

export const subscribeSchoolEvents = (userId: string, callback: (events: SchoolLessonEvent[]) => void) => {
  // Jednorázově: záznamy vytvořené před zavedením synchronizace označit k nahrání
  try {
    if (!localStorage.getItem(getSchoolMigratedKey(userId))) {
      const list = getLocalSchoolEvents(userId).map(e => ({ ...e, pendingUpload: true }));
      saveLocalSchoolEvents(userId, list);
      localStorage.setItem(getSchoolMigratedKey(userId), new Date().toISOString());
    }
  } catch {
    // ignorovat
  }

  callback(getLocalSchoolEvents(userId));

  const handler = () => {
    callback(getLocalSchoolEvents(userId));
  };

  window.addEventListener(`school_events_changed_${userId}`, handler);
  window.addEventListener('storage', handler);

  let unsubFirestore: (() => void) | null = null;
  try {
    const q = query(collection(db, SCHOOL_COLLECTION), where('userId', '==', userId));
    unsubFirestore = onSnapshot(q, (snapshot) => {
      if (snapshot.metadata.fromCache) return;
      const pendingDeletes = getSchoolPendingDeletes(userId);
      const remote: SchoolLessonEvent[] = [];
      snapshot.forEach((d) => {
        if (pendingDeletes.has(d.id)) {
          deleteSchoolEventRemote(userId, d.id);
          return;
        }
        remote.push({ id: d.id, ...d.data() } as SchoolLessonEvent);
      });
      for (const id of Array.from(pendingDeletes)) {
        if (!snapshot.docs.some(d => d.id === id)) pendingDeletes.delete(id);
      }
      saveSchoolPendingDeletes(userId, pendingDeletes);

      const localList = getLocalSchoolEvents(userId);
      const localMap = new Map(localList.map(e => [e.id, e]));
      const stamp = (e: SchoolLessonEvent) => e.updatedAt || e.createdAt || '';
      const merged: SchoolLessonEvent[] = [];
      for (const rem of remote) {
        const loc = localMap.get(rem.id);
        let finalEv: SchoolLessonEvent = rem;
        if (loc && stamp(loc) > stamp(rem)) {
          finalEv = { ...rem, ...loc };
          uploadSchoolEvent(loc);
        }
        if (finalEv.pendingUpload) {
          finalEv = { ...finalEv };
          delete finalEv.pendingUpload;
        }
        merged.push(finalEv);
      }
      const remoteIds = new Set(remote.map(r => r.id));
      for (const loc of localList) {
        if (remoteIds.has(loc.id) || !loc.pendingUpload) continue; // jinak smazáno na jiném zařízení
        merged.push(loc);
        uploadSchoolEvent(loc);
      }
      saveLocalSchoolEvents(userId, merged);
      callback(merged);
    }, (err) => {
      reportSyncError('Synchronizace písemek s Firestore selhala:', err);
    });
  } catch {
    // offline / bez Firestore – zůstávají lokální data
  }

  return () => {
    window.removeEventListener(`school_events_changed_${userId}`, handler);
    window.removeEventListener('storage', handler);
    if (unsubFirestore) unsubFirestore();
  };
};

export const createSchoolEvent = async (data: Omit<SchoolLessonEvent, 'id' | 'createdAt'>, userId: string): Promise<string> => {
  const id = 'school_ev_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
  const now = new Date().toISOString();
  const newEv: SchoolLessonEvent = {
    ...data,
    id,
    createdAt: now,
    updatedAt: now,
    pendingUpload: true
  };

  const list = getLocalSchoolEvents(userId);
  list.push(newEv);
  saveLocalSchoolEvents(userId, list);
  notifySchoolEventsChange(userId);
  uploadSchoolEvent(newEv);
  return id;
};

export const updateSchoolEvent = async (id: string, updates: Partial<SchoolLessonEvent>, userId: string): Promise<void> => {
  const list = getLocalSchoolEvents(userId);
  const idx = list.findIndex(e => e.id === id);
  if (idx !== -1) {
    list[idx] = { ...list[idx], ...updates, updatedAt: new Date().toISOString() };
    saveLocalSchoolEvents(userId, list);
    notifySchoolEventsChange(userId);
    uploadSchoolEvent(list[idx]);
  }
};

export const deleteSchoolEvent = async (id: string, userId: string): Promise<void> => {
  const list = getLocalSchoolEvents(userId);
  saveLocalSchoolEvents(userId, list.filter(e => e.id !== id));
  notifySchoolEventsChange(userId);
  const ids = getSchoolPendingDeletes(userId);
  ids.add(id);
  saveSchoolPendingDeletes(userId, ids);
  deleteSchoolEventRemote(userId, id);
};

// ---------- Souhrny dne (připravuje GitHub Action, jen čtení) ----------
export const subscribeDailySummaries = (userId: string, callback: (items: DailySummary[]) => void) => {
  try {
    const q = query(collection(db, 'daily_summaries'), where('userId', '==', userId));
    return onSnapshot(q, (snapshot) => {
      const list: DailySummary[] = [];
      snapshot.forEach(d => list.push({ id: d.id, ...d.data() } as DailySummary));
      callback(list);
    }, (err) => {
      console.warn('Načtení souhrnů selhalo:', err);
      callback([]);
    });
  } catch {
    callback([]);
    return () => {};
  }
};

