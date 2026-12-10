import React, { useEffect, useMemo, useState } from 'react';
import { format, addDays, subDays, isSameDay } from 'date-fns';
import { cs } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Sunrise, Sun, Sunset, Bus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { subscribeDailySummaries } from '../services/firestoreService';
import { CalendarEvent, DailySummary, SummaryItem, SummaryLevel } from '../types';
import { getDepartureHome, PLACE_LABEL, WALK_TO_BUS_MIN } from '../services/departureService';

// Souhrny dne: ranní (6:30, Po–So), hlavní (8:00, Po–So) a odpolední (zatím nedefinovaný).
// Ranní souhrn připravuje GitHub Action (scripts/daily-summary.mjs) a ukládá do kolekce daily_summaries.

const LEVELS: { level: SummaryLevel; dot: string; box: string }[] = [
  { level: 'red', dot: 'bg-rose-500', box: 'bg-rose-50 border-rose-200 text-rose-900' },
  { level: 'yellow', dot: 'bg-amber-400', box: 'bg-amber-50 border-amber-200 text-amber-900' },
  { level: 'green', dot: 'bg-emerald-500', box: 'bg-emerald-50 border-emerald-200 text-emerald-900' },
];

const SECTIONS: { type: DailySummary['type']; label: string; icon: React.ReactNode; info: string }[] = [
  { type: 'morning', label: 'Ranní souhrn', icon: <Sunrise className="w-4 h-4 text-amber-500" />, info: 'Připravuje se v 6:30 (kromě neděle).' },
  { type: 'main', label: 'Hlavní souhrn', icon: <Sun className="w-4 h-4 text-orange-500" />, info: 'Připravuje se v 8:00 (kromě neděle).' },
  { type: 'afternoon', label: 'Odpolední souhrn', icon: <Sunset className="w-4 h-4 text-indigo-500" />, info: 'Zatím není nastavený.' },
];

const ItemList: React.FC<{ items: SummaryItem[] }> = ({ items }) => {
  if (items.length === 0) {
    return <p className="text-xs text-slate-400">Na tento den nic není.</p>;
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

export const DailySummaries: React.FC<{ events: CalendarEvent[] }> = ({ events }) => {
  const { currentUser } = useAuth();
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

  // Odjezd domů (počítá se v aplikaci z kalendáře a změn v rozvrhu v mezipaměti)
  const departure = useMemo(() => getDepartureHome(dateStr, events), [dateStr, events]);

  const isToday = isSameDay(day, new Date());
  const isSunday = day.getDay() === 0;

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

      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-2">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
          <Bus className="w-4 h-4 text-sky-600" /> Odjezd domů
          {departure && (
            <span className="ml-auto text-base tabular-nums text-sky-700">{departure.bus || 'žádný spoj'}</span>
          )}
        </h2>
        {departure ? (
          <>
            <p className="text-xs text-slate-600">
              Poslední: <b>{departure.last.label}</b> do {departure.last.end} ({PLACE_LABEL[departure.last.place]}, cesta {WALK_TO_BUS_MIN[departure.last.place]} min) → na zastávce {departure.readyAt}
            </p>
            <ul className="text-[11px] text-slate-400 space-y-0.5">
              {departure.activities.map((a, i) => (
                <li key={i} className="break-words">{a.start ? `${a.start}–` : ''}{a.end} · {a.label} ({PLACE_LABEL[a.place]})</li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-xs text-slate-400">Tento den nikam nejedeš.</p>
        )}
      </div>

      {SECTIONS.map(sec => {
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
              <ItemList items={summary.items} />
            ) : (
              <p className="text-xs text-slate-400">
                {sec.type !== 'afternoon' && isSunday ? 'V neděli se tento souhrn nepřipravuje.' : sec.info}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
};
