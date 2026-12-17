// Rodiny: admin (kdo založil rodinný účet) vytváří účty členů. Člen se přihlašuje kódem rodiny,
// jménem a heslem. Firebase umí jen e-mail + heslo, proto se z kódu a jména sestaví interní
// e-mail (člen ho nikdy nevidí). Heslo člena si admin ukládá, aby ho mohl připomenout.

import { initializeApp, deleteApp, getApp } from 'firebase/app';
import {
  initializeAuth,
  inMemoryPersistence,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  deleteUser,
  updateProfile,
  signOut
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  collection,
  query,
  where,
  onSnapshot,
  updateDoc,
  arrayUnion,
  arrayRemove,
  deleteDoc,
  addDoc,
  getDocs,
  Firestore
} from 'firebase/firestore';
import { db } from '../firebase';
import { Family, FamilyFeedback, FamilyMemberSecret, FeedbackKind, SummaryRequest, UserProfile } from '../types';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // bez 0/O, 1/I
const MEMBER_EMAIL_DOMAIN = 'rodina.to-doo.app';

export const normalizeFamilyCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, '');

/** Přihlašovací jméno -> bezpečná část e-mailu ('Anička' -> 'anicka') */
export const usernameSlug = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Interní e-mail člena rodiny pro Firebase Auth */
export const memberEmail = (familyCode: string, username: string) =>
  `${usernameSlug(username)}.${normalizeFamilyCode(familyCode).toLowerCase()}@${MEMBER_EMAIL_DOMAIN}`;

function randomCode(len = 6): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, b => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

/** Založí rodinu pro admina (rodinný účet bez rodiny). Vrátí kód rodiny. */
export async function createFamilyForAdmin(admin: UserProfile): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    const ref = doc(db, 'families', code);
    if ((await getDoc(ref)).exists()) continue;
    const family: Family = {
      id: code,
      name: `Rodina ${admin.displayName}`,
      adminUid: admin.uid,
      createdAt: new Date().toISOString()
    };
    await setDoc(ref, family);
    await setDoc(doc(db, 'users', admin.uid), { familyId: code, familyRole: 'admin' }, { merge: true });
    return code;
  }
  throw new Error('Nepodařilo se vygenerovat kód rodiny, zkuste to znovu.');
}

/** Jméno, pod kterým člověka vidí rodina (vlastní „jméno v rodině“, jinak jméno účtu) */
export const familyNameOf = (p?: Pick<UserProfile, 'displayName' | 'familyDisplayName'> | null) =>
  (p?.familyDisplayName || '').trim() || p?.displayName || '';

/** Přepíše jméno i ve sdílené kopii rozvrhu (kalendář se přepíše sám při další synchronizaci) */
export async function syncFamilyNameToTimetable(uid: string, name: string): Promise<void> {
  const ref = doc(db, 'family_timetables', uid);
  const snap = await getDoc(ref).catch(() => null);
  if (snap?.exists()) await updateDoc(ref, { ownerName: name });
}

export function subscribeFamily(familyId: string, cb: (f: Family | null) => void) {
  return onSnapshot(
    doc(db, 'families', familyId),
    snap => cb(snap.exists() ? ({ id: snap.id, ...snap.data() } as Family) : null),
    err => { console.warn('Načtení rodiny selhalo:', err); cb(null); }
  );
}

/** Profily všech členů rodiny (admin i členové) */
export function subscribeFamilyProfiles(familyId: string, cb: (users: UserProfile[]) => void) {
  return onSnapshot(
    query(collection(db, 'users'), where('familyId', '==', familyId)),
    snap => cb(snap.docs.map(d => d.data() as UserProfile)),
    err => { console.warn('Načtení členů rodiny selhalo:', err); cb([]); }
  );
}

/** Přihlašovací údaje členů – jen pro admina */
export function subscribeMemberSecrets(familyId: string, cb: (list: FamilyMemberSecret[]) => void) {
  return onSnapshot(
    collection(db, 'families', familyId, 'members'),
    snap => cb(snap.docs.map(d => d.data() as FamilyMemberSecret)),
    err => { console.warn('Načtení údajů členů selhalo:', err); cb([]); }
  );
}

/** Admin zapne / vypne členovi záložku Dárky */
export async function setMemberGifts(familyId: string, uid: string, enabled: boolean): Promise<void> {
  await updateDoc(doc(db, 'families', familyId), {
    giftsMembers: enabled ? arrayUnion(uid) : arrayRemove(uid)
  });
}

// ---------- Souhrny dne pro členy (výchozí vypnuto, zapíná admin) ----------

/** Má člověk zapnuté souhrny? Mimo rodinu a admin vždy, člen jen se schválením. */
export const hasSummaries = (p: UserProfile | null, family: Family | null) =>
  !!p && (p.familyRole !== 'member' || !!family?.summariesMembers?.includes(p.uid));

/** Admin zapne / vypne členovi souhrny (zapnutím se zároveň vyřídí jeho žádost) */
export async function setMemberSummaries(familyId: string, uid: string, enabled: boolean): Promise<void> {
  await updateDoc(doc(db, 'families', familyId), {
    summariesMembers: enabled ? arrayUnion(uid) : arrayRemove(uid)
  });
  await deleteDoc(doc(db, 'summary_requests', uid)).catch(() => {});
}

/** Člen požádá admina o zapnutí souhrnů */
export async function requestSummaries(p: UserProfile, adminUid: string): Promise<void> {
  if (!p.familyId) return;
  const req: SummaryRequest = {
    uid: p.uid,
    familyId: p.familyId,
    adminUid,
    displayName: familyNameOf(p),
    createdAt: new Date().toISOString()
  };
  await setDoc(doc(db, 'summary_requests', p.uid), req);
}

export async function cancelSummaryRequest(uid: string): Promise<void> {
  await deleteDoc(doc(db, 'summary_requests', uid));
}

/** Vlastní žádost člena (null = žádná) */
export function subscribeMySummaryRequest(uid: string, cb: (r: SummaryRequest | null) => void) {
  return onSnapshot(
    doc(db, 'summary_requests', uid),
    snap => cb(snap.exists() ? (snap.data() as SummaryRequest) : null),
    err => { console.warn('Načtení žádosti o souhrny selhalo:', err); cb(null); }
  );
}

/** Žádosti členů rodiny – pro admina */
export function subscribeSummaryRequests(adminUid: string, cb: (list: SummaryRequest[]) => void) {
  return onSnapshot(
    query(collection(db, 'summary_requests'), where('adminUid', '==', adminUid)),
    snap => cb(snap.docs.map(d => d.data() as SummaryRequest)),
    err => { console.warn('Načtení žádostí o souhrny selhalo:', err); cb([]); }
  );
}

export async function renameFamily(familyId: string, name: string): Promise<void> {
  await setDoc(doc(db, 'families', familyId), { name }, { merge: true });
}

/**
 * Admin vytvoří účet člena. Použije se oddělená instance Firebase, aby admin zůstal přihlášený.
 */
export async function createFamilyMember(
  familyId: string,
  username: string,
  displayName: string,
  password: string,
  giftsEnabled = false
): Promise<void> {
  const slug = usernameSlug(username);
  if (!slug) throw new Error('Přihlašovací jméno musí obsahovat aspoň jedno písmeno nebo číslo.');
  if (password.length < 6) throw new Error('Heslo musí mít aspoň 6 znaků.');

  const secondary = initializeApp(getApp().options, `family-member-${Date.now()}`);
  try {
    const secAuth = initializeAuth(secondary, { persistence: inMemoryPersistence });
    let cred;
    try {
      cred = await createUserWithEmailAndPassword(secAuth, memberEmail(familyId, username), password);
    } catch (err: any) {
      if (err?.code === 'auth/email-already-in-use') {
        throw new Error(`V rodině už je člen s přihlašovacím jménem „${slug}“.`);
      }
      throw err;
    }
    const uid = cred.user.uid;
    await updateProfile(cred.user, { displayName });

    // 1) admin si uloží přihlašovací údaje (podle nich pravidla poznají, že účet do rodiny patří)
    const secret: FamilyMemberSecret = {
      uid,
      username: slug,
      displayName,
      password,
      createdAt: new Date().toISOString()
    };
    await setDoc(doc(db, 'families', familyId, 'members', uid), secret);

    // 2) profil člena zapíše jeho vlastní (dočasně přihlášená) relace
    const profile: UserProfile = {
      uid,
      email: memberEmail(familyId, username),
      displayName,
      accountType: 'family',
      familyId,
      familyRole: 'member',
      username: slug
    };
    await setDoc(doc(getFirestore(secondary), 'users', uid), profile);
    await signOut(secAuth);
    if (giftsEnabled) await setMemberGifts(familyId, uid, true);
  } finally {
    await deleteApp(secondary).catch(() => {});
  }
}

/**
 * Admin smaže člena: přihlásí se (v oddělené instanci) k jeho účtu uloženým heslem, smaže jeho data
 * (kalendář, školu, dárky, oznámení, rozvrh v rodině, profil) i samotný účet, pak ho odebere z rodiny.
 */
export async function deleteFamilyMember(familyId: string, adminUid: string, secret: FamilyMemberSecret): Promise<void> {
  const uid = secret.uid;
  const secondary = initializeApp(getApp().options, `family-delete-${Date.now()}`);
  try {
    const secAuth = initializeAuth(secondary, { persistence: inMemoryPersistence });
    let cred;
    try {
      cred = await signInWithEmailAndPassword(secAuth, memberEmail(familyId, secret.username), secret.password);
    } catch (err: any) {
      // účet už neexistuje -> jen uklidíme rodinu; existuje, ale nesedí heslo -> nemazat napůl
      const profileExists = (await getDoc(doc(db, 'users', uid)).catch(() => null))?.exists();
      if ((err?.code === 'auth/user-not-found' || err?.code === 'auth/invalid-credential') && !profileExists) {
        console.warn('Účet člena už neexistuje:', err?.code);
        cred = null;
      } else if (err?.code === 'auth/invalid-credential' || err?.code === 'auth/wrong-password') {
        throw new Error('K účtu člena se nepodařilo přihlásit (uložené heslo nesedí). Člen nebyl smazán.');
      } else {
        throw err;
      }
    }
    if (cred) {
      const sdb: Firestore = getFirestore(secondary);
      const wipe = async (col: string, field: string, extra?: [string, string]) => {
        const q = extra
          ? query(collection(sdb, col), where(field, '==', uid), where(extra[0], '==', extra[1]))
          : query(collection(sdb, col), where(field, '==', uid));
        const snap = await getDocs(q);
        await Promise.all(snap.docs.map(d => deleteDoc(d.ref)));
      };
      for (const col of ['calendar_events', 'school_events', 'pending_compensations', 'christmas_gifts', 'push_subscriptions']) {
        await wipe(col, 'userId').catch(err => console.warn(`Mazání ${col} selhalo:`, err));
      }
      await wipe('family_calendar', 'ownerUid', ['familyId', familyId]).catch(err => console.warn('Mazání family_calendar selhalo:', err));
      await wipe('family_notices', 'toUid').catch(err => console.warn('Mazání family_notices selhalo:', err));
      await deleteDoc(doc(sdb, 'summary_requests', uid)).catch(() => {});
      await deleteDoc(doc(sdb, 'family_timetables', uid)).catch(() => {});
      try {
        await deleteDoc(doc(sdb, 'users', uid));
      } catch {
        // starší pravidla mazání profilu nepovolují – aspoň ho odpojíme od rodiny
        await setDoc(doc(sdb, 'users', uid), { uid, familyId: null, familyRole: null, deleted: true }, { merge: true });
      }
      await deleteUser(cred.user);
    }
  } finally {
    await deleteApp(secondary).catch(() => {});
  }

  // Úklid na straně admina
  await deleteDoc(doc(db, 'family_timetables', uid)).catch(() => {});
  const fb = await getDocs(query(collection(db, 'family_feedback'), where('adminUid', '==', adminUid), where('fromUid', '==', uid))).catch(() => null);
  if (fb) await Promise.all(fb.docs.map(d => deleteDoc(d.ref)));
  await deleteDoc(doc(db, 'summary_requests', uid)).catch(() => {});
  await updateDoc(doc(db, 'families', familyId), { giftsMembers: arrayRemove(uid), summariesMembers: arrayRemove(uid) }).catch(() => {});
  await deleteDoc(doc(db, 'families', familyId, 'members', uid));
}

// ---------- Zpětná vazba od členů (kolekce family_feedback) ----------
// Člen pošle nápad nebo chybu svému adminovi; admin ji vidí dole v záložce Rodina.

export function sendFeedback(p: UserProfile, adminUid: string, kind: FeedbackKind, text: string): Promise<unknown> {
  if (!p.familyId) return Promise.resolve();
  const fb: Omit<FamilyFeedback, 'id'> = {
    familyId: p.familyId,
    adminUid,
    fromUid: p.uid,
    fromName: familyNameOf(p),
    kind,
    text: text.trim(),
    createdAt: new Date().toISOString(),
    done: false
  };
  return addDoc(collection(db, 'family_feedback'), fb);
}

export function subscribeFeedbackForAdmin(adminUid: string, cb: (list: FamilyFeedback[]) => void) {
  return onSnapshot(
    query(collection(db, 'family_feedback'), where('adminUid', '==', adminUid)),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<FamilyFeedback, 'id'>) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
    err => { console.warn('Načtení zpětné vazby selhalo:', err); cb([]); }
  );
}

export function setFeedbackDone(id: string, done: boolean): Promise<void> {
  return updateDoc(doc(db, 'family_feedback', id), { done });
}

export function deleteFeedback(id: string): Promise<void> {
  return deleteDoc(doc(db, 'family_feedback', id));
}
