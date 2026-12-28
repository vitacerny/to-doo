import React, { useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { cs } from 'date-fns/locale';
import { Palmtree, GraduationCap, Repeat, CalendarDays } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { CalendarEvent, Family, TutoringHolidayMode } from '../types';
import {
  todayIso, schoolYearOf, springKey, springWeeksFor, blockOf, rangeText, PRAGUE_NOTES, HolidayBlock
} from '../data/schoolHolidays';
import { useHolidays } from '../data/useHolidays';
import { canEditEvent } from '../services/eventAccess';
import { setFamilySpringBreak } from '../services/familyService';
import { deleteCalendarEvent, rebalanceTutoringSeries, updateCalendarEvent } from '../services/firestoreService';

const DAYS_BEFORE = 14; // na prázdniny se appka ptá nejdřív 14 dní předem

const addDaysIso = (s: string, n: number) => format(new Date(new Date(s + 'T12:00:00').getTime() + n * 86400000), 'yyyy-MM-dd');
const whenText = (e: CalendarEvent) =>
  `${format(new Date(e.date + 'T12:00:00'), 'EEEEEE d. M.', { locale: cs })}${e.startTime ? ` ${e.startTime}${e.endTime ? '–' + e.endTime : ''}` : ''}`;
const countText = (n: number, one: string, few: string, many: string) => `${n} ${n === 1 ? one : n < 5 ? few : many}`;

/** Smaže termíny a u doučování přerovná střídání předmětů v dotčených sériích */
async function removeEvents(list: CalendarEvent[], uid: string) {
  const rebalance = new Map<string, { seriesId?: string; studentColor?: string }>();
  for (const e of list) {
    await deleteCalendarEvent(e.id);
    if (e.category === 'tutoring') {
      rebalance.set(`${e.recurringSeriesId}|${e.tutoring?.studentColor}`, { seriesId: e.recurringSeriesId, studentColor: e.tutoring?.studentColor });
    }
  }
  for (const p of rebalance.values()) await rebalanceTutoringSeries(p, uid);
}

type Prompt =
  | { kind: 'spring' }
  | { kind: 'mode' }
  | { kind: 'tutoring'; block: HolidayBlock; lessons: CalendarEvent[] }
  | { kind: 'series'; block: HolidayBlock; seriesId: string; occurrences: CalendarEvent[]; all: CalendarEvent[] };

/**
 * Prázdniny a státní svátky:
 *  - admin rodiny (nebo účet bez rodiny) vybere týden jarních prázdnin,
 *  - kdo má doučování, jednou zvolí, jak to s ním má o prázdninách (nikdy / někdy / co nejčastěji),
 *  - nejdřív 14 dní před prázdninami se zeptá na doučování (při „někdy“) a na opakované akce,
 *  - termíny označené „o prázdninách nikdy“ (a doučování při „nikdy“) zruší sama.
 */
export const HolidayPrompts: React.FC<{ events: CalendarEvent[]; family: Family | null }> = ({ events, family }) => {
  const { currentUser, userProfile, updateMyProfile } = useAuth();
  const { blocks } = useHolidays();
  const uid = currentUser?.uid;
  const today = todayIso();
  const mode = userProfile?.tutoringHolidayMode;
  const decisions = userProfile?.holidayDecisions || {};
  const [busy, setBusy] = useState(false);
  const [springLater, setSpringLater] = useState(false);
  const [picking, setPicking] = useState<Set<string> | null>(null); // doučování „vybrat jednotlivě“: id hodin, které zůstanou
  const [doneLocal, setDoneLocal] = useState<Set<string>>(new Set()); // rozhodnuté v této relaci (než se uloží profil)

  const own = useMemo(() => events.filter(e => e.userId === uid && !e.familyOwnerName && canEditEvent(e, uid)), [events, uid]);
  const inHoliday = (e: CalendarEvent) => e.date >= today && !!blockOf(e.date, blocks);

  // „O prázdninách nikdy“: termíny sérií o prázdninách se zruší samy (i když se později doplní jarní prázdniny)
  const cleaned = useRef(new Set<string>());
  useEffect(() => {
    if (!uid) return;
    const victims = own.filter(e => e.recurringSeriesId && inHoliday(e) && !cleaned.current.has(e.id)
      && (e.category === 'tutoring' ? mode === 'never' : !!e.skipHolidays));
    if (victims.length === 0) return;
    victims.forEach(v => cleaned.current.add(v.id));
    removeEvents(victims, uid).catch(err => console.warn('Rušení termínů o prázdninách selhalo:', err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [own, blocks, mode, uid]);

  // ---------- Co se má zeptat (vždy jen jedna otázka) ----------
  const schoolYear = schoolYearOf(today);
  const yearKey = springKey(schoolYear);
  const weeks = springWeeksFor(schoolYear);
  const isAdmin = userProfile?.familyRole === 'admin' && !!userProfile.familyId;
  const canChooseSpring = isAdmin ? !!family : !userProfile?.familyId;
  const springChosen = (userProfile?.familyId ? family?.springBreak : userProfile?.springBreak)?.[yearKey];

  const prompt: Prompt | null = useMemo(() => {
    if (!uid || !userProfile) return null;
    if (canChooseSpring && weeks.length > 0 && !springChosen && !springLater && weeks[weeks.length - 1].end >= today) {
      return { kind: 'spring' };
    }
    if (!mode && own.some(e => e.category === 'tutoring')) return { kind: 'mode' };

    const decided = (k: string) => !!decisions[k] || doneLocal.has(k);
    const upcoming = blocks.filter(b => b.end >= today && addDaysIso(b.start, -DAYS_BEFORE) <= today);
    for (const b of upcoming) {
      const inBlock = (e: CalendarEvent) => e.date >= today && e.date >= b.start && e.date <= b.end;
      if (mode === 'sometimes' && !decided(`${b.id}|tutoring`)) {
        const lessons = own.filter(e => e.category === 'tutoring' && inBlock(e)).sort((x, y) => (x.date + (x.startTime || '')).localeCompare(y.date + (y.startTime || '')));
        if (lessons.length) return { kind: 'tutoring', block: b, lessons };
      }
      const series = new Map<string, CalendarEvent[]>();
      for (const e of own) {
        if (e.category === 'tutoring' || !e.recurringSeriesId || e.skipHolidays || !inBlock(e)) continue;
        series.set(e.recurringSeriesId, [...(series.get(e.recurringSeriesId) || []), e]);
      }
      for (const [seriesId, occ] of series) {
        if (decided(`${b.id}|${seriesId}`)) continue;
        return {
          kind: 'series', block: b, seriesId,
          occurrences: occ.sort((x, y) => x.date.localeCompare(y.date)),
          all: own.filter(e => e.recurringSeriesId === seriesId),
        };
      }
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, userProfile, own, blocks, mode, springChosen, springLater, canChooseSpring, doneLocal, today]);

  useEffect(() => { setPicking(null); }, [prompt?.kind, prompt && 'block' in prompt ? prompt.block.id : '', prompt?.kind === 'series' ? prompt.seriesId : '']);

  if (!prompt || !userProfile || !uid) return null;

  const fail = (err: unknown) => alert('Uložení se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));
  const decide = async (key: string, value: 'keep' | 'cancel') => {
    setDoneLocal(prev => new Set(prev).add(key));
    await updateMyProfile({ holidayDecisions: { ...(userProfile.holidayDecisions || {}), [key]: value } });
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const shell = (icon: React.ReactNode, title: string, body: React.ReactNode) => (
    <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-100 flex items-center justify-center shrink-0">{icon}</div>
          <div className="text-base font-extrabold text-slate-900">{title}</div>
        </div>
        {body}
      </div>
    </div>
  );
  const btn = 'w-full text-left px-4 py-3 rounded-2xl border transition cursor-pointer disabled:opacity-50';

  // ---------- Jarní prázdniny ----------
  if (prompt.kind === 'spring') {
    const choose = (start: string) => run(async () => {
      if (isAdmin && userProfile.familyId) await setFamilySpringBreak(userProfile.familyId, yearKey, start);
      else await updateMyProfile({ springBreak: { ...(userProfile.springBreak || {}), [yearKey]: start } });
    });
    return shell(<Palmtree className="w-5 h-5 text-amber-600" />, `Kdy máte jarní prázdniny (${schoolYear})?`, (
      <>
        <p className="text-sm text-slate-600">
          Jarní prázdniny se liší podle okresu školy. Vyberte týden{isAdmin ? ' – platí pro celou rodinu' : ''}. Podle prázdnin se pak řídí plánovač (doučování, opakované akce).
        </p>
        <div className="space-y-2">
          {weeks.map(w => (
            <button key={w.start} disabled={busy} onClick={() => choose(w.start)} className={`${btn} border-slate-200 hover:border-amber-400 hover:bg-amber-50`}>
              <div className="text-sm font-bold text-slate-900">{rangeText(w.start, w.end)}</div>
              <div className="text-xs text-slate-600">{w.districts}</div>
              {Object.entries(PRAGUE_NOTES).filter(([k]) => w.districts.includes(k)).map(([k, v]) => (
                <div key={k} className="text-[11px] text-slate-400 mt-1">{k} = {v}</div>
              ))}
            </button>
          ))}
        </div>
        <button onClick={() => setSpringLater(true)} className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">
          Teď nevím – zeptat se příště
        </button>
      </>
    ));
  }

  // ---------- Doučování o prázdninách (jednou, platí pro všechna doučování) ----------
  if (prompt.kind === 'mode') {
    const cancelCount = own.filter(e => e.category === 'tutoring' && e.recurringSeriesId && inHoliday(e)).length;
    const options: { id: TutoringHolidayMode; title: string; text: string }[] = [
      { id: 'never', title: 'Nikdy', text: `Pravidelné hodiny, které by vyšly na prázdniny nebo státní svátek, se zruší${cancelCount ? ` (teď ${countText(cancelCount, 'hodina', 'hodiny', 'hodin')})` : ''}. Náhrada se nepřidává.` },
      { id: 'sometimes', title: 'Někdy', text: 'Před každými prázdninami se zeptám, jak to s doučováním bude.' },
      { id: 'often', title: 'Co nejčastěji', text: 'Hodiny o prázdninách zůstanou, jednotlivé si můžeš zrušit sám.' },
    ];
    return shell(<GraduationCap className="w-5 h-5 text-amber-600" />, 'Jak to máš s doučováním o prázdninách?', (
      <>
        <p className="text-sm text-slate-600">Platí pro všechna tvoje doučování. Změnit to jde kdykoliv v plánovači.</p>
        <div className="space-y-2">
          {options.map(o => (
            <button key={o.id} disabled={busy} onClick={() => run(() => updateMyProfile({ tutoringHolidayMode: o.id }))} className={`${btn} border-slate-200 hover:border-amber-400 hover:bg-amber-50`}>
              <div className="text-sm font-bold text-slate-900">{o.title}</div>
              <div className="text-xs text-slate-600">{o.text}</div>
            </button>
          ))}
        </div>
      </>
    ));
  }

  // ---------- Doučování před konkrétními prázdninami („někdy“) ----------
  if (prompt.kind === 'tutoring') {
    const { block, lessons } = prompt;
    const key = `${block.id}|tutoring`;
    const cancel = (list: CalendarEvent[]) => run(async () => {
      if (list.length) await removeEvents(list, uid);
      await decide(key, list.length ? 'cancel' : 'keep');
    });
    return shell(<GraduationCap className="w-5 h-5 text-amber-600" />, `Doučování: ${block.name}`, (
      <>
        <p className="text-sm text-slate-600">
          {rangeText(block.start, block.end)} – {countText(lessons.length, 'hodina', 'hodiny', 'hodin')}. Jak to s nimi bude?
        </p>
        {picking ? (
          <>
            <ul className="space-y-1.5">
              {lessons.map(l => (
                <li key={l.id}>
                  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={picking.has(l.id)} onChange={e => {
                      const next = new Set(picking);
                      if (e.target.checked) next.add(l.id); else next.delete(l.id);
                      setPicking(next);
                    }} />
                    <span className="font-semibold">{whenText(l)}</span> <span className="text-slate-500">{l.title}</span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-500">Zaškrtnuté hodiny zůstanou, ostatní se zruší (bez náhrady).</p>
            <div className="flex gap-2">
              <button onClick={() => setPicking(null)} className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-50 cursor-pointer">Zpět</button>
              <button disabled={busy} onClick={() => cancel(lessons.filter(l => !picking.has(l.id)))} className="flex-1 py-2.5 rounded-xl bg-amber-500 text-white text-sm font-bold hover:bg-amber-600 cursor-pointer disabled:opacity-50">Uložit</button>
            </div>
          </>
        ) : (
          <>
            <ul className="text-xs text-slate-600 space-y-0.5 max-h-40 overflow-y-auto">
              {lessons.map(l => <li key={l.id}><span className="font-semibold">{whenText(l)}</span> {l.title}</li>)}
            </ul>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button disabled={busy} onClick={() => cancel([])} className="py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-50 cursor-pointer disabled:opacity-50">Nechat všechny</button>
              <button disabled={busy} onClick={() => cancel(lessons)} className="py-2.5 rounded-xl bg-rose-500 text-white text-sm font-bold hover:bg-rose-600 cursor-pointer disabled:opacity-50">Zrušit všechny</button>
              <button disabled={busy} onClick={() => setPicking(new Set(lessons.map(l => l.id)))} className="py-2.5 rounded-xl bg-amber-500 text-white text-sm font-bold hover:bg-amber-600 cursor-pointer disabled:opacity-50">Vybrat jednotlivě</button>
            </div>
          </>
        )}
      </>
    ));
  }

  // ---------- Opakovaná akce o prázdninách ----------
  const { block, seriesId, occurrences, all } = prompt;
  const key = `${block.id}|${seriesId}`;
  const title = occurrences[0]?.title || 'Opakovaná akce';
  return shell(<Repeat className="w-5 h-5 text-amber-600" />, `„${title}“ o prázdninách`, (
    <>
      <p className="text-sm text-slate-600">
        <CalendarDays className="w-4 h-4 inline -mt-0.5 mr-1 text-slate-400" />
        {block.name} ({rangeText(block.start, block.end)}): {countText(occurrences.length, 'termín', 'termíny', 'termínů')} – {occurrences.map(whenText).join(', ')}. Jak to bude?
      </p>
      <div className="space-y-2">
        <button disabled={busy} onClick={() => run(() => decide(key, 'keep'))} className={`${btn} border-slate-200 hover:bg-slate-50`}>
          <div className="text-sm font-bold text-slate-900">Nechat</div>
          <div className="text-xs text-slate-600">Akce o těchto prázdninách proběhne.</div>
        </button>
        <button disabled={busy} onClick={() => run(async () => { await removeEvents(occurrences, uid); await decide(key, 'cancel'); })} className={`${btn} border-slate-200 hover:border-rose-300 hover:bg-rose-50`}>
          <div className="text-sm font-bold text-slate-900">Tentokrát zrušit</div>
          <div className="text-xs text-slate-600">Termíny o těchto prázdninách se smažou, před dalšími se zeptám znovu.</div>
        </button>
        <button disabled={busy} onClick={() => run(async () => {
          for (const e of all) await updateCalendarEvent(e.id, { skipHolidays: true });
          await decide(key, 'cancel');
        })} className={`${btn} border-slate-200 hover:border-amber-400 hover:bg-amber-50`}>
          <div className="text-sm font-bold text-slate-900">O prázdninách nikdy</div>
          <div className="text-xs text-slate-600">Termíny o všech prázdninách a státních svátcích se zruší a už se nebudu ptát.</div>
        </button>
      </div>
    </>
  ));
};
