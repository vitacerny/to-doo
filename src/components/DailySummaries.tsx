import React, { useEffect, useMemo, useState } from 'react';
import { format, addDays, subDays, isSameDay } from 'date-fns';
import { cs } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Sunrise, Sun, Sunset, BellRing, Hourglass, Info, Settings2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { subscribeDailySummaries } from '../services/firestoreService';
import { DailySummary, Family, SummaryItem, SummaryLevel, SummaryRequest, SummarySettings, SummaryType } from '../types';
import { subscribeFamily, hasSummaries, requestSummaries, cancelSummaryRequest, subscribeMySummaryRequest } from '../services/familyService';

// Souhrny dne: ranní (6:30, Po–So), hlavní (8:00, Po–So) a odpolední (po příjezdu domů, nejdřív 16:00, každý den).
// Ranní souhrn připravuje GitHub Action (scripts/daily-summary.mjs) a ukládá do kolekce daily_summaries.

const LEVELS: { level: SummaryLevel; dot: string; box: string }[] = [
  { level: 'red', dot: 'bg-rose-500', box: 'bg-rose-50 border-rose-200 text-rose-900' },
  { level: 'yellow', dot: 'bg-amber-400', box: 'bg-amber-50 border-amber-200 text-amber-900' },
  { level: 'green', dot: 'bg-emerald-500', box: 'bg-emerald-50 border-emerald-200 text-emerald-900' },
  { level: 'info', dot: 'bg-sky-500', box: 'bg-sky-50 border-sky-200 text-sky-900' },
];

const DOT: Record<SummaryLevel, string> = Object.fromEntries(LEVELS.map(l => [l.level, l.dot])) as Record<SummaryLevel, string>;

const SECTIONS: { type: DailySummary['type']; label: string; icon: React.ReactNode; info: string }[] = [
  { type: 'morning', label: 'Ranní souhrn', icon: <Sunrise className="w-4 h-4 text-amber-500" />, info: 'Připravuje se v 6:30 (kromě neděle).' },
  { type: 'main', label: 'Hlavní souhrn', icon: <Sun className="w-4 h-4 text-orange-500" />, info: 'Připravuje se v 8:00 (kromě neděle).' },
  { type: 'afternoon', label: 'Odpolední souhrn', icon: <Sunset className="w-4 h-4 text-indigo-500" />, info: 'Přijde, až dorazíš domů (nejdřív v 16:00), každý den.' },
];

// grouped = podle barev (ranní souhrn); jinak jeden seznam v uloženém (chronologickém) pořadí
const ItemList: React.FC<{ items: SummaryItem[]; grouped: boolean }> = ({ items, grouped }) => {
  if (items.length === 0) {
    return <p className="text-xs text-slate-400">Na tento den nic není.</p>;
  }
  if (!grouped) {
    return (
      <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
        {items.map((it, idx) => (
          <div key={idx} className={`flex items-start gap-2 text-xs px-2.5 py-2 ${it.kind === 'departure' ? 'bg-sky-50 font-semibold text-sky-900' : 'text-slate-800'}`}>
            <span className={`mt-1 w-2 h-2 rounded-full shrink-0 ${DOT[it.level] || 'bg-slate-300'}`} />
            {it.time && <span className="font-bold tabular-nums shrink-0 min-w-[2.75rem]">{it.time}</span>}
            <span className="min-w-0 break-words">{it.text}</span>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {LEVELS.map(({ level, dot, box }) => {
        const group = items.filter(i => i.level === level);
        if (group.length === 0) return null;
        return (
          <div key={level} className={`rounded-xl border p-2.5 space-y-1.5 ${box}`}>
            {group.map((it, idx) => (
              <div key={idx} className="flex items-start gap-2 text-xs">
                <span className={`mt-1 w-2 h-2 rounded-full shrink-0 ${dot}`} />
                {it.time && <span className="font-bold tabular-nums shrink-0">{it.time}</span>}
                <span className="min-w-0 break-words">{it.text}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
};

// Člen rodiny bez povolených souhrnů: jen tlačítko „Zapnout souhrny“ (žádost schvaluje admin)
const SummariesLocked: React.FC<{ family: Family | null }> = ({ family }) => {
  const { userProfile } = useAuth();
  const [request, setRequest] = useState<SummaryRequest | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!userProfile) return;
    return subscribeMySummaryRequest(userProfile.uid, setRequest);
  }, [userProfile]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); }
    catch (err) { alert('Nepodařilo se: ' + (err instanceof Error ? err.message : String(err))); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-md mx-auto w-full p-4 sm:p-6">
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm text-center space-y-4">
        {request ? (
          <>
            <Hourglass className="w-8 h-8 mx-auto text-amber-500" />
            <p className="text-sm text-slate-700">Žádost o zapnutí souhrnů čeká na schválení adminem rodiny.</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => cancelSummaryRequest(request.uid))}
              className="text-xs font-semibold text-slate-500 hover:text-rose-600 cursor-pointer disabled:opacity-50"
            >
              Zrušit žádost
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy || !userProfile || !family}
            onClick={() => userProfile && family && run(() => requestSummaries(userProfile, family.adminUid))}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 transition cursor-pointer disabled:opacity-50"
          >
            <BellRing className="w-4 h-4" />
            Zapnout souhrny
          </button>
        )}
      </div>
    </div>
  );
};

// Popis souhrnů pro členy rodiny (bez odjezdu a příjezdu domů – ty jsou jen u admina)
const MEMBER_INFO: Record<SummaryType, { defaultTime: string; text: string }> = {
  morning: { defaultTime: '06:30', text: 'Ráno ti připomene, co dnes hoří – hlavně písemky, na které se ještě musíš naučit. Chodí kromě neděle.' },
  main: { defaultTime: '08:00', text: 'Celý dnešní plán v časovém pořadí – písemky, zkoušení, domácí úkoly a ostatní události. Chodí kromě neděle.' },
  afternoon: { defaultTime: '16:00', text: 'Co nachystat na zítra – písemky, domácí úkoly a zítřejší události. Chodí každý den.' },
};

/** Člen se schválenými souhrny: každý souhrn zvlášť zapne a nastaví si čas */
const MemberSummarySettings: React.FC = () => {
  const { userProfile, updateMyProfile } = useAuth();
  const settings: SummarySettings = userProfile?.summarySettings || {};
  const [tip, setTip] = useState<SummaryType | null>(null);

  const save = (type: SummaryType, patch: Partial<{ enabled: boolean; time: string }>) => {
    const cur = settings[type] || { enabled: false, time: MEMBER_INFO[type].defaultTime };
    updateMyProfile({ summarySettings: { ...settings, [type]: { ...cur, ...patch } } })
      .catch(err => alert('Uložení se nepodařilo: ' + (err instanceof Error ? err.message : String(err))));
  };

  return (
    <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-2">
      <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
        <Settings2 className="w-4 h-4 text-indigo-600" /> Které souhrny chceš dostávat
      </h2>
      <div className="divide-y divide-slate-100">
        {SECTIONS.map(sec => {
          const st = settings[sec.type];
          const on = !!st?.enabled;
          return (
            <div key={sec.type} className="py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <div className="flex items-center gap-1.5 flex-1 min-w-[10rem]">
                {sec.icon}
                <span className="text-sm font-bold text-slate-800">{sec.label}</span>
                <span
                  className="relative inline-flex"
                  onMouseEnter={() => setTip(sec.type)}
                  onMouseLeave={() => setTip(t => (t === sec.type ? null : t))}
                  onClick={() => setTip(t => (t === sec.type ? null : sec.type))}
                >
                  <Info className="w-4 h-4 text-slate-400 hover:text-indigo-600 cursor-help" />
                  {tip === sec.type && (
                    <span className="absolute left-1/2 -translate-x-1/2 top-6 z-20 w-64 p-2.5 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-xl">
                      {MEMBER_INFO[sec.type].text}
                    </span>
                  )}
                </span>
              </div>
              {on && (
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  v
                  <input
                    type="time"
                    value={st?.time || MEMBER_INFO[sec.type].defaultTime}
                    onChange={e => e.target.value && save(sec.type, { time: e.target.value })}
                    className="px-2 py-1 border border-slate-300 rounded-lg text-sm"
                  />
                </label>
              )}
              <button
                type="button"
                onClick={() => save(sec.type, { enabled: !on })}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  on ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {on ? 'Zapnuto' : 'Zapnout'}
              </button>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-400">Souhrn se připraví zhruba do 15 minut po nastaveném čase a přijde i jako oznámení (když máš zapnutý zvoneček).</p>
    </div>
  );
};

export const DailySummaries: React.FC = () => {
  const { currentUser, userProfile } = useAuth();
  const [family, setFamily] = useState<Family | null>(null);
  const [familyLoaded, setFamilyLoaded] = useState(false);
  useEffect(() => {
    if (!userProfile?.familyId) { setFamily(null); setFamilyLoaded(true); return; }
    setFamilyLoaded(false);
    return subscribeFamily(userProfile.familyId, f => { setFamily(f); setFamilyLoaded(true); });
  }, [userProfile?.familyId]);
  const locked = userProfile?.familyRole === 'member' && familyLoaded && !hasSummaries(userProfile, family);

  const userId = currentUser?.uid || '';
  const [summaries, setSummaries] = useState<DailySummary[]>([]);
  const [day, setDay] = useState<Date>(new Date());

  useEffect(() => {
    if (!userId) return;
    return subscribeDailySummaries(userId, setSummaries);
  }, [userId]);

  const dateStr = format(day, 'yyyy-MM-dd');
  const byType = useMemo(() => {
    const map = new Map<DailySummary['type'], DailySummary>();
    summaries.filter(s => s.date === dateStr).forEach(s => map.set(s.type, s));
    return map;
  }, [summaries, dateStr]);

  const isToday = isSameDay(day, new Date());
  const isSunday = day.getDay() === 0;

  if (locked) return <SummariesLocked family={family} />;

  // Člen rodiny vidí jen souhrny, které si zapnul (s vlastním časem)
  const isMember = userProfile?.familyRole === 'member';
  const memberSettings = userProfile?.summarySettings || {};
  const sections = isMember
    ? SECTIONS.filter(sec => memberSettings[sec.type]?.enabled || byType.has(sec.type))
    : SECTIONS;

  return (
    <div className="max-w-3xl mx-auto w-full p-4 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200/80 shadow-sm">
        <button type="button" onClick={() => setDay(d => subDays(d, 1))} className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer" title="Předchozí den">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="text-center">
          <div className="text-sm font-extrabold text-slate-900 capitalize">
            {format(day, 'EEEE d. M. yyyy', { locale: cs })}
          </div>
          {!isToday && (
            <button type="button" onClick={() => setDay(new Date())} className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer">
              Dnes
            </button>
          )}
        </div>
        <button type="button" onClick={() => setDay(d => addDays(d, 1))} className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer" title="Další den">
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {isMember && <MemberSummarySettings />}

      {sections.map(sec => {
        const summary = byType.get(sec.type);
        return (
          <div key={sec.type} className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                {sec.icon} {sec.label}
              </h2>
              {summary && (
                <span className="text-[10px] text-slate-400">
                  připraveno {format(new Date(summary.createdAt), 'H:mm')}
                </span>
              )}
            </div>
            {summary ? (
              <ItemList items={summary.items} grouped={sec.type !== 'main'} />
            ) : (
              <p className="text-xs text-slate-400">
                {sec.type !== 'afternoon' && isSunday ? 'V neděli se tento souhrn nepřipravuje.'
                  : isMember ? `Připravuje se v ${memberSettings[sec.type]?.time || MEMBER_INFO[sec.type].defaultTime}.` : sec.info}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
};
