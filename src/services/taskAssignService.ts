// Řešitelé úkolů v projektech: „Vezmu si to“, vrácení úkolu, přidělení a upozornění rodině.

import { collection, deleteField, doc, runTransaction, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { FamilyNotice, Project, Task, TaskNoticeAction, UserProfile } from '../types';
import { familyNameOf } from './familyService';

/** Kdo úkol dělá (starší úkoly mají jen assigneeId) */
export const taskAssignees = (t: Pick<Task, 'assigneeId' | 'assigneeIds'>): string[] =>
  t.assigneeIds ?? (t.assigneeId ? [t.assigneeId] : []);

/** Je úkol volný pro dalšího řešitele? */
export const canClaim = (t: Task, uid: string) => {
  const list = taskAssignees(t);
  return t.status !== 'done' && !list.includes(uid) && (list.length === 0 || !!t.multiAssign);
};

/** Pole k zápisu do úkolu pro daný seznam řešitelů */
export const assigneeFields = (ids: string[]) => ({
  assigneeIds: ids,
  assigneeId: ids[0] ?? deleteField(),
});

/**
 * Upozornění členům rodiny k úkolu (push pošle serverový běh, v appce se ukáže při otevření).
 * Posílá se jen lidem ze stejné rodiny – jinak by pravidla zápis odmítla.
 */
export async function sendTaskNotices(
  from: UserProfile,
  toUids: string[],
  usersList: UserProfile[],
  info: { title: string; project: Project; action: TaskNoticeAction }
): Promise<void> {
  if (!from.familyId) return;
  const family = new Set(usersList.filter(u => u.familyId === from.familyId).map(u => u.uid));
  const targets = [...new Set(toUids)].filter(u => u && u !== from.uid && family.has(u));
  if (targets.length === 0) return;
  const batch = writeBatch(db);
  const now = new Date().toISOString();
  for (const toUid of targets) {
    const notice: Omit<FamilyNotice, 'id'> = {
      familyId: from.familyId,
      toUid,
      fromUid: from.uid,
      fromName: familyNameOf(from),
      kind: 'task',
      title: info.title,
      projectId: info.project.id,
      projectName: info.project.name,
      taskAction: info.action,
      createdAt: now,
      seen: false,
      pushed: false,
    };
    batch.set(doc(collection(db, 'family_notices')), notice);
  }
  await batch.commit();
}

/**
 * „Vezmu si to“: přidá přihlášeného mezi řešitele. V transakci, aby si úkol pro jednoho
 * nevzali dva lidé naráz. Autorovi projektu pošle upozornění.
 */
export async function claimTask(task: Task, me: UserProfile, project: Project, usersList: UserProfile[]): Promise<void> {
  await runTransaction(db, async tx => {
    const ref = doc(db, 'tasks', task.id);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Úkol mezitím někdo smazal.');
    const cur = { id: snap.id, ...snap.data() } as Task;
    const list = taskAssignees(cur);
    if (list.includes(me.uid)) return;
    if (list.length > 0 && !cur.multiAssign) {
      const who = usersList.find(u => u.uid === list[0]);
      throw new Error(`Úkol si mezitím vzal(a) ${who?.displayName || 'někdo jiný'}.`);
    }
    tx.update(ref, { ...assigneeFields([...list, me.uid]), updatedAt: new Date().toISOString() });
  });
  await sendTaskNotices(me, [project.ownerId], usersList, { title: task.title, project, action: 'claimed' })
    .catch(err => console.warn('Upozornění k úkolu se nepodařilo poslat:', err));
}

/** Vrácení úkolu: přihlášený už ho nedělá. Autorovi projektu pošle upozornění. */
export async function releaseTask(task: Task, me: UserProfile, project: Project, usersList: UserProfile[]): Promise<void> {
  await runTransaction(db, async tx => {
    const ref = doc(db, 'tasks', task.id);
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const list = taskAssignees(snap.data() as Task).filter(u => u !== me.uid);
    tx.update(ref, { ...assigneeFields(list), updatedAt: new Date().toISOString() });
  });
  await sendTaskNotices(me, [project.ownerId], usersList, { title: task.title, project, action: 'released' })
    .catch(err => console.warn('Upozornění k úkolu se nepodařilo poslat:', err));
}
