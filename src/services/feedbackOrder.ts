// Řazení nevyřešené zpětné vazby a přesun přetažením (admin).
//
// Pořadí: chyby před nápady → priorita (1 = nejvyšší nahoře; bez priority = střední) → ruční pořadí,
// jinak od nejstarší. Ruční pořadí („order“) je číslo ve stejném měřítku jako čas odeslání (ms),
// takže položky bez ručního pořadí zůstávají seřazené podle data a přesunutá se vloží mezi sousedy.

import { FamilyFeedback, FeedbackPriority } from '../types';

const prio = (f: FamilyFeedback): FeedbackPriority => f.priority || 2;
export const feedbackSortKey = (f: FamilyFeedback) => f.order ?? Date.parse(f.createdAt);

export const compareOpenFeedback = (a: FamilyFeedback, b: FamilyFeedback) =>
  (a.kind === 'bug' ? 0 : 1) - (b.kind === 'bug' ? 0 : 1)
  || prio(a) - prio(b)
  || feedbackSortKey(a) - feedbackSortKey(b)
  || a.createdAt.localeCompare(b.createdAt);

/**
 * Přetažení položky na pozici insertIdx (0 … délka seznamu, počítáno v seřazeném seznamu před přesunem).
 * Vrátí, co je potřeba u položky změnit, aby po seřazení stála tam, kam ji admin pustil:
 *  - chyba puštěná mezi nápady skončí na konci chyb, nápad mezi chybami na začátku nápadů,
 *  - nesedí-li priorita k sousedům, změní se na nejbližší, která sedí,
 *  - pořadí v rámci stejné priority se nastaví mezi sousedy (datum odeslání pak nehraje roli).
 * null = beze změny.
 */
export function feedbackDropPatch(
  sorted: FamilyFeedback[],
  draggedId: string,
  insertIdx: number
): { priority?: FeedbackPriority; order?: number } | null {
  const from = sorted.findIndex(f => f.id === draggedId);
  if (from < 0) return null;
  const fb = sorted[from];
  const rest = sorted.filter(f => f.id !== draggedId);
  let idx = insertIdx > from ? insertIdx - 1 : insertIdx;
  idx = Math.max(0, Math.min(idx, rest.length));

  let prev: FamilyFeedback | undefined = rest[idx - 1];
  let next: FamilyFeedback | undefined = rest[idx];
  // Chyba nesmí mezi nápady a naopak
  if (fb.kind === 'bug' && prev && prev.kind !== 'bug') {
    const bugs = rest.filter(f => f.kind === 'bug');
    prev = bugs[bugs.length - 1];
    next = undefined;
  } else if (fb.kind === 'idea' && next && next.kind !== 'idea') {
    prev = undefined;
    next = rest.find(f => f.kind === 'idea');
  }
  if (prev && prev.kind !== fb.kind) prev = undefined;
  if (next && next.kind !== fb.kind) next = undefined;

  const lo = prev ? prio(prev) : 1;
  const hi = next ? prio(next) : 3;
  const own = prio(fb);
  const newP = (Math.min(Math.max(own, lo), hi)) as FeedbackPriority;

  const prevSame = prev && prio(prev) === newP ? prev : undefined;
  const nextSame = next && prio(next) === newP ? next : undefined;
  let order: number | undefined;
  if (prevSame && nextSame) order = (feedbackSortKey(prevSame) + feedbackSortKey(nextSame)) / 2;
  else if (prevSame) order = feedbackSortKey(prevSame) + 60000;
  else if (nextSame) order = feedbackSortKey(nextSame) - 60000;

  const patch: { priority?: FeedbackPriority; order?: number } = {};
  if (newP !== fb.priority) patch.priority = newP;
  if (order !== undefined && order !== feedbackSortKey(fb)) patch.order = order;
  return Object.keys(patch).length ? patch : null;
}
