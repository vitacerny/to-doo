import React, { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { cs } from 'date-fns/locale';
import { CalendarPlus, Hand } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { FamilyNotice } from '../types';
import { FamilyCalendarDoc } from '../services/familyCalendarService';
import { noticeExpired, withCurrentEvent } from '../services/eventAccess';
import { confirmNoticeEvents } from '../services/sharedEventService';
import { markNoticesSeen, subscribeMyNotices } from '../services/familyNoticeService';

const whenText = (n: FamilyNotice) => {
  if (!n.date) return '';
  const day = format(new Date(n.date + 'T12:00:00'), 'EEEE d. M.', { locale: cs });
  const time = n.startTime ? `, ${n.startTime}${n.endTime ? '–' + n.endTime : ''}` : '';
  return `${day}${time}${n.recurring ? ' (opakuje se)' : ''}`;
};

const isTask = (n: FamilyNotice) => n.kind === 'task';
const taskActionText = (n: FamilyNotice) =>
  n.taskAction === 'claimed' ? `${n.fromName} si vzal(a) úkol`
  : n.taskAction === 'released' ? `${n.fromName} vrátil(a) úkol – je zase volný`
  : `${n.fromName} ti přidělil(a) úkol`;

/**
 * Upozornění při nejbližším otevření appky: akce, ke kterým tě někdo z rodiny označil,
 * a úkoly v projektech (někdo si vzal / vrátil úkol tvého projektu, nebo ti úkol přidělil).
 */
export const FamilyNotices: React.FC<{ familyCalendar: FamilyCalendarDoc[] | null; onOpenPlanner: () => void; onOpenProject: (projectId: string) => void }> = ({ familyCalendar, onOpenPlanner, onOpenProject }) => {
  const { userProfile } = useAuth();
  const [all, setNotices] = useState<FamilyNotice[]>([]);
  // Po skončení akce se okno už neukazuje (kontroluje se i v otevřené appce)
  const [now, setNow] = useState(() => new Date());
  const waiting = all.length > 0;
  useEffect(() => {
    if (!waiting) return;
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, [waiting]);
  const [handled, setHandled] = useState<Set<string>>(new Set()); // odkliknuté, než se to zapíše do databáze
  const notices = all
    .filter(n => !handled.has(n.id))
    .map(n => withCurrentEvent(n, familyCalendar || []))
    .filter(n => !noticeExpired(n, now));
  const uid = userProfile?.familyId ? userProfile.uid : null;

  useEffect(() => {
    if (!uid) { setNotices([]); return; }
    // Upozornění ke zpětné vazbě se ukazují v záložce Rodina (FeedbackUpdates), tady ne
    return subscribeMyNotices(uid, list => setNotices(list.filter(n => n.kind !== 'feedback')));
  }, [uid]);

  if (notices.length === 0) return null;

  const hasEvents = notices.some(n => !isTask(n));
  const firstTask = notices.find(isTask);
  const close = (open: boolean) => {
    const list = notices;
    setHandled(prev => new Set([...prev, ...list.map(n => n.id)]));
    // Akci člen potvrzením získá k úpravám; když se to nepovede (offline), okno se příště ukáže znovu
    list.forEach(async n => {
      try {
        if (uid && !isTask(n)) await confirmNoticeEvents(uid, n, format(new Date(), 'yyyy-MM-dd'));
        await markNoticesSeen([n.id]);
      } catch (err) {
        console.warn('Potvrzení upozornění selhalo:', err);
      }
    });
    if (!open) return;
    if (hasEvents) onOpenPlanner();
    else if (firstTask?.projectId) onOpenProject(firstTask.projectId);
  };

  return (
    <div className="fixed inset-0 z-[75] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-100 flex items-center justify-center shrink-0">
            {hasEvents ? <CalendarPlus className="w-5 h-5 text-indigo-600" /> : <Hand className="w-5 h-5 text-indigo-600" />}
          </div>
          <div className="text-base font-extrabold text-slate-900">
            {!hasEvents ? (notices.length === 1 ? 'Novinka u úkolu' : 'Novinky u úkolů')
              : notices.length === 1 ? 'Nová akce, která se tě týká' : 'Nové akce a úkoly, které se tě týkají'}
          </div>
        </div>
        <ul className="space-y-2 max-h-[50vh] overflow-y-auto">
          {notices.map(n => isTask(n) ? (
            <li key={n.id} className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="text-[11px] text-slate-500">{taskActionText(n)}</div>
              <div className="text-sm font-bold text-slate-900">{n.title}</div>
              {n.projectName && <div className="text-xs text-slate-600">Projekt: {n.projectName}</div>}
            </li>
          ) : (
            <li key={n.id} className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="text-sm font-bold text-slate-900">{n.title}</div>
              <div className="text-xs text-slate-600 first-letter:uppercase">{whenText(n)}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {n.changed ? 'Přidal(a) tě' : 'Zadal(a)'} {n.fromName}
              </div>
            </li>
          ))}
        </ul>
        {notices.some(n => n.eventId || n.seriesId) && (
          <p className="text-xs text-slate-500">Po potvrzení můžeš akci v kalendáři i upravit nebo zrušit.</p>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={() => close(false)} className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-50 cursor-pointer">
            Rozumím
          </button>
          <button type="button" onClick={() => close(true)} className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer">
            {hasEvents ? 'Ukázat v kalendáři' : 'Otevřít projekt'}
          </button>
        </div>
      </div>
    </div>
  );
};
