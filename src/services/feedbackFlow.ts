// Odpovědi admina na zpětnou vazbu člena (otázka / vysvětlení), vyřešení s poznámkou
// a reakce člena (už v pořádku / nic se nezměnilo / jiný problém).
// Člen i admin dostanou push přes family_notices (kind 'feedback', posílá scripts/family-notices.mjs).

import { addDoc, collection, deleteField, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { FamilyFeedback, FamilyNotice, FeedbackMemberNotice, FeedbackMessage, UserProfile } from '../types';
import { familyNameOf, notifyFeedbackAdmin } from './familyService';

const FB = 'family_feedback';
const DAY = 24 * 3600 * 1000;

const nowIso = () => new Date().toISOString();
const append = (fb: FamilyFeedback, m: Omit<FeedbackMessage, 'at'>): FeedbackMessage[] => [...(fb.thread || []), { ...m, at: nowIso() }];

/** Zpětná vazba od člena (ne admina samotného) */
export const isFromMember = (fb: FamilyFeedback) => fb.fromUid !== fb.adminUid;

/** Do kdy se má členovi ukazovat vysvětlení / vyřešení (ms); bez prvního zobrazení = zatím neomezeně */
export function noticeVisibleUntil(n: FeedbackMemberNotice): number {
  if (!n.firstSeenAt) return Infinity;
  const week = Date.parse(n.at) + 7 * DAY;
  const seen = Date.parse(n.firstSeenAt);
  return seen <= week ? week : seen + DAY;
}

export const noticeActive = (fb: FamilyFeedback, now = Date.now()) =>
  !!fb.memberNotice && noticeVisibleUntil(fb.memberNotice) > now;

async function notifyMember(admin: UserProfile, fb: FamilyFeedback, feedbackType: NonNullable<FamilyNotice['feedbackType']>, text: string) {
  if (!isFromMember(fb)) return;
  const notice: Omit<FamilyNotice, 'id'> = {
    familyId: fb.familyId,
    toUid: fb.fromUid,
    fromUid: admin.uid,
    fromName: familyNameOf(admin),
    kind: 'feedback',
    feedbackType,
    feedbackId: fb.id,
    title: text.trim().slice(0, 300),
    createdAt: nowIso(),
    seen: false,
    pushed: false,
  };
  await addDoc(collection(db, 'family_notices'), notice).catch(err => console.warn('Upozornění členovi se nepodařilo:', err));
}

// ---------- Admin ----------

export async function askQuestion(admin: UserProfile, fb: FamilyFeedback, text: string) {
  await updateDoc(doc(db, FB, fb.id), { thread: append(fb, { by: 'admin', type: 'question', text: text.trim() }), awaitingAnswer: true });
  await notifyMember(admin, fb, 'question', text);
}

/** Vysvětlení, proč se to dělat nebude – zpětná vazba se uzavře jako zamítnutá */
export async function rejectWithExplanation(admin: UserProfile, fb: FamilyFeedback, text: string) {
  const at = nowIso();
  await updateDoc(doc(db, FB, fb.id), {
    thread: append(fb, { by: 'admin', type: 'explanation', text: text.trim() }),
    done: true,
    doneAt: at,
    rejected: true,
    awaitingAnswer: false,
    reopenedByMember: deleteField(),
    ...(isFromMember(fb) ? { memberNotice: { type: 'explanation', at } } : {}),
  });
  await notifyMember(admin, fb, 'explanation', text);
}

/** Označit jako vyřešené (s nepovinnou poznámkou, co se změnilo); členovi se ukáže okno a tlačítka */
export async function resolveFeedback(admin: UserProfile, fb: FamilyFeedback, note: string) {
  const at = nowIso();
  const n = note.trim();
  await updateDoc(doc(db, FB, fb.id), {
    done: true,
    doneAt: at,
    rejected: deleteField(),
    awaitingAnswer: false,
    resolutionNote: n ? n : deleteField(),
    reopenedByMember: deleteField(),
    memberReaction: deleteField(),
    reactionAt: deleteField(),
    ...(isFromMember(fb) ? { memberNotice: { type: 'resolved', at } } : {}),
  });
  await notifyMember(admin, fb, 'resolved', n || fb.text);
}

/** Vrátit mezi nevyřešené (zruší i vysvětlení / vyřešení u člena) */
export function reopenFeedback(fb: FamilyFeedback) {
  return updateDoc(doc(db, FB, fb.id), { done: false, doneAt: deleteField(), rejected: deleteField(), memberNotice: deleteField() });
}

// ---------- Člen ----------

export function subscribeMyFeedback(uid: string, cb: (list: FamilyFeedback[]) => void) {
  return onSnapshot(
    query(collection(db, FB), where('fromUid', '==', uid)),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<FamilyFeedback, 'id'>) }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
    err => { console.warn('Načtení vlastní zpětné vazby selhalo:', err); cb([]); }
  );
}

export async function answerQuestion(fb: FamilyFeedback, text: string) {
  await updateDoc(doc(db, FB, fb.id), { thread: append(fb, { by: 'member', type: 'answer', text: text.trim() }), awaitingAnswer: false });
  await notifyFeedbackAdmin(fb, 'answer', text);
}

/** První zobrazení v appce (od něj se počítá 24 h, když člen appku týden neotevřel) */
export function markNoticeSeen(fb: FamilyFeedback) {
  return updateDoc(doc(db, FB, fb.id), { 'memberNotice.firstSeenAt': nowIso() });
}

export function markPopupShown(fb: FamilyFeedback) {
  return updateDoc(doc(db, FB, fb.id), { 'memberNotice.popupShown': true });
}

export async function reactToResolution(fb: FamilyFeedback, reaction: 'fixed' | 'unchanged' | 'other') {
  const base = { memberReaction: reaction, reactionAt: nowIso(), memberNotice: deleteField() };
  if (reaction !== 'unchanged') {
    await updateDoc(doc(db, FB, fb.id), base);
    return;
  }
  // Nic se nezměnilo: zpátky mezi nevyřešené s nejvyšší prioritou
  await updateDoc(doc(db, FB, fb.id), { ...base, done: false, doneAt: deleteField(), priority: 1, reopenedByMember: true });
  await notifyFeedbackAdmin(fb, 'unchanged', fb.text);
}
