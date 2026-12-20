import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { format } from 'date-fns';
import { cs } from 'date-fns/locale';
import { Library, Building2, Coffee, XCircle, Clock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { CalendarEvent } from '../types';
import { updateCalendarEvent } from '../services/firestoreService';
import { getLibraryHours, libraryConflict, loadLibraryHours, subscribeLibraryHours } from '../services/libraryHoursService';

const DAYS_BEFORE = 14; // na zavřenou knihovnu upozorní nejdřív 14 dní předem
export const OPEN_TUTORING_CANCEL_EVENT = 'todoo:open-tutoring-cancel';
/** Plánovač ohlásí zavření dialogu zrušení hodiny (okna knihovny pak pokračují) */
export const TUTORING_CANCEL_CLOSED_EVENT = 'todoo:tutoring-cancel-closed';
const SNOOZE_KEY = 'library_prompt_snooze_v2'; // záloha odložení v zařízení (profil se po obnovení stránky načítá později)
const readLocalSnooze = (): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem(SNOOZE_KEY) || '{}'); } catch { return {}; }
};

const isoOf = (d: Date) => format(d, 'yyyy-MM-dd');

/**
 * Doučování v knihovně, když má knihovna zavřeno (svátek, Vánoce, zavírací den) nebo v ten čas neotevřeno:
 * lektorovi (autorovi hodiny) vyskočí okno – zrušit (stejný dialog jako „Zrušit hodinu“),
 * přemístit do kanclu (jen firemní doučování) nebo jednorázově do kavárny.
 */
export const LibraryPrompts: React.FC<{ events: CalendarEvent[]; onOpenCancel: (eventId: string) => void }> = ({ events, onOpenCancel }) => {
  const { currentUser, userProfile, updateMyProfile } = useAuth();
  const uid = currentUser?.uid;
  const hours = useSyncExternalStore(subscribeLibraryHours, getLibraryHours);
  const [busy, setBusy] = useState(false);
  // „Rozhodnu se později“ = do zítřka, uložené v profilu (platí na všech zařízeních)
  const [snoozeLocal, setSnoozeLocal] = useState<Record<string, string>>(readLocalSnooze);
  // Po „Zrušit hodinu“ okna počkají, dokud se dialog zrušení v plánovači nezavře
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const resume = () => setPaused(false);
    window.addEventListener(TUTORING_CANCEL_CLOSED_EVENT, resume);
    return () => window.removeEventListener(TUTORING_CANCEL_CLOSED_EVENT, resume);
  }, []);
  const snooze = useMemo(() => ({ ...(userProfile?.librarySnooze || {}), ...snoozeLocal }), [userProfile?.librarySnooze, snoozeLocal]);
  const [officeAsk, setOfficeAsk] = useState(false);
  const [officeChecked, setOfficeChecked] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set()); // předané do dialogu zrušení (v této relaci se už neukážou)

  useEffect(() => {
    if (!uid) return;
    loadLibraryHours().catch(() => {});
    const t = setInterval(() => loadLibraryHours().catch(() => {}), 6 * 3600 * 1000);
    return () => clearInterval(t);
  }, [uid]);

  const today = isoOf(new Date());
  const limit = isoOf(new Date(Date.now() + DAYS_BEFORE * 86400000));
  const nowTime = format(new Date(), 'HH:mm');

  const pending = useMemo(() => {
    if (!uid) return [];
    return events
      .filter(e => e.userId === uid && !e.familyOwnerName && e.category === 'tutoring' && e.tutoring?.place === 'library')
      .filter(e => e.date >= today && e.date <= limit && !(e.date === today && (e.endTime || e.startTime || '23:59') <= nowTime))
      .filter(e => snooze[e.id] !== today && !hidden.has(e.id))
      .map(e => ({ ev: e, lib: libraryConflict(e.date, e.startTime, e.endTime, hours) }))
      .filter(x => x.lib)
      .sort((a, b) => (a.ev.date + (a.ev.startTime || '')).localeCompare(b.ev.date + (b.ev.startTime || '')));
  }, [events, uid, hours, today, limit, nowTime, snooze, hidden]);

  const current = pending[0];
  useEffect(() => { setOfficeAsk(false); setOfficeChecked(false); }, [current?.ev.id]);
  // bez načteného profilu nevíme, co je odložené
  if (!current || !uid || !userProfile || paused) return null;

  const { ev, lib } = current;
  const tut = ev.tutoring!;
  const isCompany = tut.type === 'company';
  const when = `${format(new Date(ev.date + 'T12:00:00'), 'EEEE d. M.', { locale: cs })}${ev.startTime ? `, ${ev.startTime}${ev.endTime ? '–' + ev.endTime : ''}` : ''}`;

  const moveTo = async (place: 'office' | 'cafe') => {
    setBusy(true);
    try {
      await updateCalendarEvent(ev.id, { tutoring: { ...tut, place } });
    } catch (err) {
      alert('Uložení se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };
  const later = () => {
    const next = { ...(userProfile?.librarySnooze || {}), [ev.id]: today };
    for (const [k, v] of Object.entries(next)) if (v < today) delete next[k];
    const local = { ...readLocalSnooze(), [ev.id]: today };
    for (const [k, v] of Object.entries(local)) if (v < today) delete local[k];
    try { localStorage.setItem(SNOOZE_KEY, JSON.stringify(local)); } catch { /* nic */ }
    setSnoozeLocal(local);
    updateMyProfile({ librarySnooze: next }).catch(err => console.warn('Odložení se nepodařilo uložit:', err));
  };

  const btn = 'w-full text-left px-4 py-3 rounded-2xl border transition cursor-pointer disabled:opacity-50 flex items-start gap-3';

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-rose-100 flex items-center justify-center shrink-0">
            <Library className="w-5 h-5 text-rose-600" />
          </div>
          <div>
            <div className="text-base font-extrabold text-slate-900">Doučování v knihovně nepůjde</div>
            <div className="text-xs font-semibold text-slate-500 capitalize">{when} · {ev.title}</div>
          </div>
        </div>

        <p className="text-sm text-slate-700">
          <strong>{lib!.message}</strong> Hodina v knihovně proto proběhnout nemůže. Co s ní?
        </p>

        {officeAsk ? (
          <div className="space-y-3">
            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-950">
              Než hodinu přesuneš do kanclu, <strong>ověř si, že je kancl v tuhle dobu opravdu volný</strong>.
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={officeChecked} onChange={e => setOfficeChecked(e.target.checked)} />
              <span className="text-sm font-bold text-slate-800">Ověřil jsem, že je kancl v tuto dobu volný</span>
            </label>
            <div className="flex gap-2">
              <button onClick={() => setOfficeAsk(false)} className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-50 cursor-pointer">Zpět</button>
              <button disabled={!officeChecked || busy} onClick={() => moveTo('office')} className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer disabled:opacity-50">Přesunout do kanclu</button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <button disabled={busy} onClick={() => { setHidden(prev => new Set(prev).add(ev.id)); setPaused(true); onOpenCancel(ev.id); }} className={`${btn} border-slate-200 hover:border-rose-300 hover:bg-rose-50`}>
              <XCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-bold text-slate-900">Zrušit hodinu</div>
                <div className="text-xs text-slate-600">Otevře se zrušení hodiny – nenahrazovat, nahradit později, nebo rovnou vybrat náhradní termín.</div>
              </div>
            </button>
            <button disabled={busy || !isCompany} onClick={() => setOfficeAsk(true)} className={`${btn} border-slate-200 hover:border-indigo-300 hover:bg-indigo-50 disabled:hover:bg-white disabled:hover:border-slate-200`}>
              <Building2 className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-bold text-slate-900">Přemístit do kanclu</div>
                <div className="text-xs text-slate-600">
                  {isCompany ? 'Stejný čas, jen v kanclu.' : 'Jen pro firemní doučování – soukromé v kanclu být nesmí.'}
                </div>
              </div>
            </button>
            <button disabled={busy} onClick={() => moveTo('cafe')} className={`${btn} border-slate-200 hover:border-amber-400 hover:bg-amber-50`}>
              <Coffee className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-bold text-slate-900">Přemístit do kavárny</div>
                <div className="text-xs text-slate-600">Jednorázová nouzovka jen pro tuhle hodinu, ostatní hodiny zůstanou v knihovně.</div>
              </div>
            </button>
            <button onClick={later} className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer flex items-center justify-center gap-1">
              <Clock className="w-3.5 h-3.5" /> Rozhodnu se později (připomenu zítra)
            </button>
          </div>
        )}
        {pending.length > 1 && (
          <div className="text-[11px] text-slate-400 text-center">Dalších hodin v zavřené knihovně: {pending.length - 1}</div>
        )}
      </div>
    </div>
  );
};
