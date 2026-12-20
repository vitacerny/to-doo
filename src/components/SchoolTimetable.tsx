import React, { useState, useEffect } from 'react';
import { format, addWeeks, subWeeks, startOfWeek, endOfWeek, isSameDay, getDay } from 'date-fns';
import { dayHolidayLabels, noSchoolLabels } from '../data/schoolHolidays';
import { useHolidays } from '../data/useHolidays';
import { cs } from 'date-fns/locale';
import { 
  ChevronLeft, 
  ChevronRight, 
  Clock, 
  GraduationCap, 
  MapPin, 
  User, 
  Calendar as CalendarIcon,
  Sparkles,
  Info,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Ban,
  FileText,
  HelpCircle,
  BookOpen,
  Plus,
  Trash2,
  Check
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { 
  SchoolLessonEvent, 
  SchoolEventItemType,
  StudyIntensity 
} from '../types';
import { 
  subscribeSchoolEvents, 
  createSchoolEvent, 
  updateSchoolEvent, 
  deleteSchoolEvent 
} from '../services/firestoreService';
import { isNoLessonPeriod, isTeachingCancelledEvent, changePeriodLabel, 
  fetchMultiDaySuplovani,
  getCachedSuplovani,
  MultiDaySubstitutionResult,
  SchoolSubstitutionChange,
  normalizeCzDate,
  getChangesForDate,
  getEffectiveDayLessons,
  getDisplayChanges,
  describeChange,
  EffectiveLesson
} from '../services/suplovaniService';
import {
  PERIODS,
  SCHOOL_TIMETABLE,
  getISOWeekNumber,
  getActiveLesson,
  getActiveClassName,
  getActiveCacheId,
  getActivePeriods,
  activeScheduleHasChanges,
  TIMETABLE_CHANGED_EVENT,
  LessonPeriod,
  TimetableLesson
} from '../data/schoolTimetable';
import { ClassPicker } from './ClassPicker';
import { RotationBanner, RotationAutoDetect } from './RotationPrompt';
import { FamilySchool } from './FamilySchool';
import { needsClassChoice, usesBuiltInTimetable, ensureClassTimetable } from '../services/classTimetableService';
import { UserProfile } from '../types';

/** Stahování rozvrhu zvolené třídy (s možností zkusit znovu, když Bakaláři neodpoví) */
const ClassTimetableLoading: React.FC<{ profile: UserProfile; onChangeClass: () => void }> = ({ profile, onChangeClass }) => {
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setError(null);
    ensureClassTimetable(profile).catch(err => setError(err instanceof Error ? err.message : String(err)));
  }, [profile, attempt]);
  return (
    <div className="max-w-7xl mx-auto w-full p-6 flex flex-col items-center gap-3 text-sm text-slate-500">
      {error ? (
        <>
          <span className="flex items-center gap-2 text-red-600"><AlertCircle className="w-4 h-4" /> {error}</span>
          <div className="flex gap-3">
            <button type="button" onClick={() => setAttempt(a => a + 1)} className="font-bold text-indigo-600 hover:underline cursor-pointer">Zkusit znovu</button>
            <button type="button" onClick={onChangeClass} className="font-semibold text-slate-600 hover:underline cursor-pointer">Změnit třídu</button>
          </div>
        </>
      ) : (
        <span className="flex items-center gap-2"><RefreshCw className="w-4 h-4 animate-spin" /> Načítám rozvrh třídy {profile.schoolClass?.name}…</span>
      )}
    </div>
  );
};

// Zpětná kompatibilita pro ostatní importéry
export { PERIODS, SCHOOL_TIMETABLE, getISOWeekNumber };
export type { LessonPeriod, TimetableLesson };


const SUBJECT_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  MA: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  SMA: { bg: 'bg-indigo-50', text: 'text-indigo-700', border: 'border-indigo-200' },
  MAC: { bg: 'bg-sky-50', text: 'text-sky-700', border: 'border-sky-200' },
  MADT: { bg: 'bg-cyan-50', text: 'text-cyan-700', border: 'border-cyan-200' },
  CJ: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  AJ: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  FJ: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200' },
  SIN: { bg: 'bg-violet-50', text: 'text-violet-700', border: 'border-violet-200' },
  FY: { bg: 'bg-teal-50', text: 'text-teal-700', border: 'border-teal-200' },
  CH: { bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200' },
  BI: { bg: 'bg-green-50', text: 'text-green-700', border: 'border-green-200' },
  SBI: { bg: 'bg-lime-50', text: 'text-lime-700', border: 'border-lime-200' },
  DE: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200' },
  ZSV: { bg: 'bg-fuchsia-50', text: 'text-fuchsia-700', border: 'border-fuchsia-200' },
  TV: { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-300' }
};


// Krátký popisek akce celé třídy do jedné buňky rozvrhu (celý text je v nápovědě a v detailu)
const CLASS_EVENT_SHORT: Record<string, string> = {
  'obecná absence třídy': 'Absence třídy',
};
const classEventLabel = (text: string) => {
  const short = CLASS_EVENT_SHORT[text.trim().toLowerCase()];
  if (short) return short;
  return text.length > 16 ? text.slice(0, 14).trimEnd() + '.' : text;
};

// Pomocná funkce pro zjištění konce vyučování v daný den (pro plánování doučování)
export const getSchoolDayEndDetails = (date: Date): { period: number; endTime: string } | null => {
  const dayOfWeek = getDay(date); // 0 = Ne, 1 = Po, ..., 6 = So
  if (dayOfWeek < 1 || dayOfWeek > 5) return null; // Víkend nemá školu
  if (noSchoolLabels(format(date, 'yyyy-MM-dd')).length) return null; // prázdniny / státní svátek

  // Skutečný rozvrh daného dne včetně změn z Bakalářů (odpadlé / přesunuté hodiny),
  // pokud máme v mezipaměti načtená data. Jinak se použije běžný rozvrh.
  const cached = getCachedSuplovani();
  const changes = cached
    ? getChangesForDate(normalizeCzDate(format(date, 'd.M.yyyy')), cached.days)
    : [];
  const effective = getEffectiveDayLessons(date, changes);

  let maxPeriod = -1;
  for (const [periodStr, eff] of Object.entries(effective)) {
    if (isNoLessonPeriod(eff)) continue;
    const pNum = Number(periodStr);
    if (pNum > maxPeriod) maxPeriod = pNum;
  }

  if (maxPeriod === -1) return null;
  const pObj = getActivePeriods().find(p => p.period === maxPeriod);
  return {
    period: maxPeriod,
    endTime: pObj ? pObj.endTime : '16:10'
  };
};

/**
 * Záložka Škola: nový osobní účet nejdřív zvolí třídu (ClassPicker), pak se zobrazí rozvrh
 * zvolené třídy. Původní účet má rovnou ručně opsaný rozvrh 8.A.
 */
export const SchoolTimetable: React.FC = () => {
  const { userProfile } = useAuth();
  const [changingClass, setChangingClass] = useState(false);
  // při přepnutí rozvrhu (jiná třída / skupiny) se pohled znovu sestaví i s načtením suplování
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const onChange = () => setVersion(v => v + 1);
    window.addEventListener(TIMETABLE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(TIMETABLE_CHANGED_EVENT, onChange);
  }, []);

  // V rodině: rozvrhy všech členů
  if (userProfile?.familyId) return <FamilySchool />;
  if (needsClassChoice(userProfile)) return <ClassPicker />;
  if (changingClass) return <ClassPicker onCancel={() => setChangingClass(false)} />;
  // rozvrh zvolené třídy se ještě stahuje (zatím je aktivní výchozí 8.A)
  if (userProfile?.schoolClass && !getActiveCacheId()) {
    return <ClassTimetableLoading profile={userProfile} onChangeClass={() => setChangingClass(true)} />;
  }
  return (
    <SchoolTimetableView
      key={version}
      onChangeClass={usesBuiltInTimetable(userProfile) ? undefined : () => setChangingClass(true)}
    />
  );
};

export const SchoolTimetableView: React.FC<{ onChangeClass?: () => void; readOnly?: boolean; ownerLabel?: string; canEditRotation?: boolean }> = ({ onChangeClass, readOnly, ownerLabel, canEditRotation }) => {
  const { periods: holidayPeriods } = useHolidays();
  const { currentUser } = useAuth();
  const className = getActiveClassName();
  const userId = currentUser?.uid || 'guest';
  // Škola bez zveřejněných změn (ZŠ Lučice): žádné suplování, jen stálý rozvrh
  const hasChanges = activeScheduleHasChanges();

  // Výchozí týden: Aktuální týden
  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    return new Date();
  });

  const [activeLessonModal, setActiveLessonModal] = useState<{
    lesson: TimetableLesson;
    period: LessonPeriod;
    dayName: string;
    date: Date;
    dateStr: string;
    isoDate: string; // YYYY-MM-DD
    substitution?: SchoolSubstitutionChange;
    effectiveStatus?: EffectiveLesson['status'];
    effectiveNote?: string;
  } | null>(null);

  // Školní události (písemky, zkoušení, DÚ)
  const [schoolEvents, setSchoolEvents] = useState<SchoolLessonEvent[]>([]);
  // Formulář pro přidání nové události
  const [showAddEventForm, setShowAddEventForm] = useState<boolean>(false);
  const [newEventTitle, setNewEventTitle] = useState<string>('');
  const [newEventType, setNewEventType] = useState<SchoolEventItemType>('exam');
  const [newStudyIntensity, setNewStudyIntensity] = useState<StudyIntensity>('commute_school');
  const [newEventNote, setNewEventNote] = useState<string>('');

  useEffect(() => {
    // písemky a úkoly patří jen k vlastnímu rozvrhu
    if (readOnly) return;
    const unsubscribe = subscribeSchoolEvents(userId, (events) => {
      setSchoolEvents(events);
    });
    return () => unsubscribe();
  }, [userId, readOnly]);

  // Stav pro online suplování z ghb.bakalari.cz (více dnů dopředu)
  const [substitutionData, setSubstitutionData] = useState<MultiDaySubstitutionResult | null>(() => {
    const cached = getCachedSuplovani();
    return cached ? { ...cached, source: 'cached' } : null;
  });
  const [isLoadingSuplovani, setIsLoadingSuplovani] = useState<boolean>(false);
  const [showAllClassChanges, setShowAllClassChanges] = useState<boolean>(false);

  const loadSuplovani = async (silent = false) => {
    if (!silent) setIsLoadingSuplovani(true);
    try {
      const data = await fetchMultiDaySuplovani();
      setSubstitutionData(data);
    } catch (e) {
      console.error('Chyba při načítání suplování:', e);
    } finally {
      if (!silent) setIsLoadingSuplovani(false);
    }
  };

  useEffect(() => {
    // 1. Počáteční načtení
    loadSuplovani();

    // 2. Pravidelný interval každých 10 minut na pozadí
    const intervalId = setInterval(() => {
      loadSuplovani(true);
    }, 10 * 60 * 1000);

    // 3. Automatické obnovení při návratu do záložky (visibilitychange)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadSuplovani(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // 4. Automatické obnovení při focusu okna
    const handleWindowFocus = () => {
      loadSuplovani(true);
    };
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, []);

  // Dny změn od dneška dál (datum z Bakalářů je ve tvaru D.M.YYYY)
  const czDayKey = (d: string) => {
    const m = normalizeCzDate(d).match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    return m ? Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]) : 0;
  };
  const todayKey = Number(format(new Date(), 'yyyyMMdd'));
  const upcomingSubDays = (substitutionData?.days || []).filter(d => czDayKey(d.date) >= todayKey);

  const weekStart = startOfWeek(selectedDate, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(selectedDate, { weekStartsOn: 1 });
  const currentWeekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
  const weekDiff = Math.round((weekStart.getTime() - currentWeekStart.getTime()) / (7 * 86400000));
  const isoWeek = getISOWeekNumber(weekStart);
  const isEvenWeek = isoWeek % 2 === 0; // Sudý (S) vs Lichý (L)

  const getWeekButtonLabel = (diff: number): string => {
    if (diff === 0) return 'Tento týden';
    if (diff === 1) return 'Příští týden';
    if (diff === -1) return 'Minulý týden';
    if (diff > 1) return diff < 5 ? `Za ${diff} týdny` : `Za ${diff} týdnů`;
    return `Před ${Math.abs(diff)} týdny`;
  };

  const handlePrevWeek = () => {
    setSelectedDate(prev => subWeeks(prev, 1));
  };

  const handleNextWeek = () => {
    setSelectedDate(prev => addWeeks(prev, 1));
  };

  const handleCurrentWeek = () => {
    setSelectedDate(new Date());
  };

  const DAYS = [
    { id: 1, name: 'Pondělí', short: 'Po', date: weekStart },
    { id: 2, name: 'Úterý', short: 'Út', date: new Date(weekStart.getTime() + 1 * 86400000) },
    { id: 3, name: 'Středa', short: 'St', date: new Date(weekStart.getTime() + 2 * 86400000) },
    { id: 4, name: 'Čtvrtek', short: 'Čt', date: new Date(weekStart.getTime() + 3 * 86400000) },
    { id: 5, name: 'Pátek', short: 'Pá', date: new Date(weekStart.getTime() + 4 * 86400000) }
  ];

  return (
    <div className="max-w-7xl mx-auto w-full p-4 sm:p-6 space-y-6">
      {/* Header & Week Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold shadow-xs">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                <span>{ownerLabel ? `Rozvrh – ${ownerLabel}` : 'Školní rozvrh'}</span>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700">
                  {className === '8.A' && !onChangeClass ? '8.A (Oktáva)' : className}
                </span>
                {onChangeClass && (
                  <button
                    type="button"
                    onClick={onChangeClass}
                    className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
                  >
                    Změnit třídu
                  </button>
                )}
              </h1>
            </div>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Oficiální rozvrh hodin s automatickým střídáním sudých a lichých týdnů (S / L).
          </p>
        </div>

        {/* Týdenní navigace & Informace o sudém / lichém týdnu */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center bg-slate-100 p-1 rounded-xl">
            <button
              onClick={handlePrevWeek}
              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white transition cursor-pointer"
              title="Předchozí týden"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={handleCurrentWeek}
              title={weekDiff === 0 ? 'Aktuální týden' : 'Kliknutím se vrátíte na tento týden'}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer ${
                weekDiff === 0
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              {getWeekButtonLabel(weekDiff)}
            </button>
            <button
              onClick={handleNextWeek}
              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-white transition cursor-pointer"
              title="Další týden"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Badge sudý / lichý týden */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold text-xs shadow-xs bg-white border-slate-200">
            <CalendarIcon className="w-3.5 h-3.5 text-indigo-600" />
            <span className="text-slate-700">
              {format(weekStart, 'd. M.', { locale: cs })} – {format(weekEnd, 'd. M. yyyy', { locale: cs })}
            </span>
            <span className={`ml-1.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
              isEvenWeek 
                ? 'bg-blue-100 text-blue-800 border border-blue-200' 
                : 'bg-amber-100 text-amber-800 border border-amber-200'
            }`}>
              {isEvenWeek ? 'Sudý týden (S)' : 'Lichý týden (L)'}
            </span>
          </div>
        </div>
      </div>

      {/* Střídání hodin po týdnech (T1/T2/T3) – zjišťuje se i ze změn („navíc“) */}
      <RotationAutoDetect days={substitutionData?.days} canEdit={canEditRotation ?? !readOnly} />
      <RotationBanner weekStart={weekStart} canEdit={canEditRotation ?? !readOnly} />

      {/* Banner online suplování GHB */}
      {hasChanges ? (
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
              <AlertCircle className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-sm text-slate-900">
                  Suplování a změny v rozvrhu (ghb.cz)
                </span>
                {substitutionData && (
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    substitutionData.source === 'live' 
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}>
                    {substitutionData.source === 'live' ? 'Online z Bakalářů' : 'Poslední načtená data'}
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                <span>
                  Platnost pro:{' '}
                  <strong>
                    {substitutionData?.days?.length
                      ? substitutionData.days.map(d => d.date).filter(Boolean).join(', ')
                      : 'Načítání...'}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              onClick={() => setShowAllClassChanges(prev => !prev)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
            >
              {showAllClassChanges ? 'Zobrazit jen moje' : `Všechny změny ${className}`}
            </button>
            <button
              onClick={() => loadSuplovani(false)}
              disabled={isLoadingSuplovani}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingSuplovani ? 'animate-spin' : ''}`} />
              <span>{isLoadingSuplovani ? 'Načítání...' : 'Aktualizovat'}</span>
            </button>
          </div>
        </div>

        {/* Přehled změn pro studenta: jen dnešek a další dny (minulé změny zůstávají vidět v tabulce rozvrhu) */}
        {upcomingSubDays.length > 0 && (
          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            {upcomingSubDays.map((daySub) => {
              const displayChanges = showAllClassChanges
                ? daySub.classChanges
                : getDisplayChanges(daySub.userChanges);

              if (displayChanges.length === 0) {
                return (
                  <div key={daySub.date} className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50/70 border border-emerald-200 rounded-xl px-3 py-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                    <span>
                      <strong>{daySub.date}:</strong> Žádné změny ani odpadlé hodiny nejsou hlášeny.
                    </span>
                  </div>
                );
              }

              return (
                <div key={daySub.date} className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {daySub.date} — {showAllClassChanges ? `Všechny hlášené změny třídy ${className}:` : 'Změny týkající se přímo vás:'}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {displayChanges.map((ch, idx) => {
                      const isCancelled = ch.kind === 'cancel';
                      const isClassEvent = ch.kind === 'class-event';
                      return (
                        <div 
                          key={idx}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold ${
                            isCancelled 
                              ? 'bg-red-50 border-red-200 text-red-900' 
                              : isClassEvent
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-amber-50 border-amber-200 text-amber-900'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${isCancelled ? 'bg-red-500' : isClassEvent ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                          <span className="font-extrabold">{changePeriodLabel(ch)}</span>
                          <span className="px-1.5 py-0.5 rounded bg-white font-bold text-slate-800 shadow-2xs">
                            {describeChange(ch)}
                          </span>
                          {ch.group && (
                            <span className="opacity-75 font-mono text-[10px]">({ch.group})</span>
                          )}
                          {ch.originalTeacher && ch.kind !== 'merge' && (
                            <span className="opacity-75">({ch.originalTeacher})</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      ) : (
        <div className="bg-white border border-slate-200/90 rounded-2xl px-4 py-3 shadow-sm text-xs text-slate-500 flex items-center gap-2">
          <Info className="w-4 h-4 text-slate-400 shrink-0" />
          Tahle škola změny v rozvrhu (suplování) nezveřejňuje – zobrazuje se stálý rozvrh.
        </div>
      )}

      {/* Banner o aktivním střídání pro tento týden (jen ručně opsaný rozvrh 8.A) */}
      {getActiveCacheId() === '' && (
      <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 text-indigo-950">
          <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>
            {isEvenWeek ? (
              <>
                V tomto <strong>sudém týdnu (S)</strong> máte v úterý 6. h <strong>ZSV</strong> a ve středu 3. h <strong>FY</strong>.
              </>
            ) : (
              <>
                V tomto <strong>lichém týdnu (L)</strong> máte v úterý 6. h <strong>DE</strong> a ve středu 3. h <strong>CH</strong>.
              </>
            )}
          </span>
        </div>
        <div className="text-[11px] font-semibold text-indigo-600 flex items-center gap-1">
          <Info className="w-3.5 h-3.5" />
          <span>Číslo týdne: #{isoWeek}</span>
        </div>
      </div>
      )}

      {/* ROZVRHOVÁ TABULKA */}
      <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            {/* Header: vyučovací hodiny a časy */}
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-600 text-xs uppercase font-bold">
                <th className="py-3 px-3 w-16 text-center border-r border-slate-200">Den</th>
                {getActivePeriods().map(p => (
                  <th key={p.period} className="py-2.5 px-2 text-center border-r border-slate-100 last:border-r-0 min-w-[70px]">
                    <div className="text-sm font-extrabold text-slate-800">{p.period}</div>
                    <div className="text-[10px] font-medium text-slate-400 lowercase tracking-tight">
                      {p.startTime}–{p.endTime}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>

            {/* Dny v týdnu Po - Pá */}
            <tbody className="divide-y divide-slate-100 text-xs">
              {DAYS.map(day => {
                const dayNorm = normalizeCzDate(format(day.date, 'd.M.yyyy'));
                const dayChanges = getChangesForDate(dayNorm, substitutionData?.days || []);
                const effective = getEffectiveDayLessons(day.date, dayChanges);
                const isToday = isSameDay(day.date, new Date());
                // Prázdniny / státní svátek: místo hodin jeden velký blok přes celý den
                const holidayDay = dayHolidayLabels(format(day.date, 'yyyy-MM-dd'), holidayPeriods);

                return (
                  <tr key={day.id} className="hover:bg-slate-50/40 transition">
                    {/* Název dne */}
                    <td className={`py-4 px-3 text-center font-extrabold border-r border-slate-200 ${
                      isToday ? 'bg-indigo-50/80 text-indigo-700' : 'bg-slate-50/40 text-slate-700'
                    }`}>
                      <div className="text-sm">{day.short}</div>
                      <div className="text-[10px] font-normal text-slate-400">{format(day.date, 'd. M.')}</div>
                      {dayHolidayLabels(format(day.date, 'yyyy-MM-dd'), holidayPeriods).slice(0, 1).map(h => (
                        <div key={h.label} className={`text-[9px] font-bold leading-tight mt-0.5 ${h.kind === 'state' ? 'text-rose-600' : 'text-amber-700'}`}>{h.label}</div>
                      ))}
                    </td>

                    {/* Hodiny 0 - 9 (o prázdninách a svátcích jeden blok) */}
                    {holidayDay.length > 0 ? (
                      <td colSpan={getActivePeriods().length} className="p-1 align-middle">
                        <div className={`w-0 min-w-full h-16 rounded-xl border flex flex-col items-center justify-center text-center overflow-hidden ${holidayDay.some(h => h.kind === 'school') ? 'bg-amber-50 border-amber-200' : 'bg-rose-50 border-rose-200'}`}>
                          <span className={`text-lg font-extrabold uppercase tracking-widest ${holidayDay.some(h => h.kind === 'school') ? 'text-amber-700' : 'text-rose-600'}`}>
                            🌴 Prázdniny
                          </span>
                          <span className="text-[11px] font-semibold text-slate-500">{holidayDay.map(h => h.label).join(' · ')}</span>
                        </div>
                      </td>
                    ) : getActivePeriods().map(period => {
                      const eff: EffectiveLesson | undefined = effective[period.period];

                      if (!eff) {
                        return (
                          <td
                            key={period.period}
                            className="p-1 border-r border-slate-100 last:border-r-0 text-center align-middle"
                          >
                            <div className="h-16 rounded-xl border border-dashed border-slate-200/50 flex items-center justify-center">
                              <span className="text-[10px] text-slate-200 select-none">•</span>
                            </div>
                          </td>
                        );
                      }

                      const activeLesson = eff.lesson;
                      const matchedChange = eff.change;
                      const status = eff.status;
                      const dayIso = format(day.date, 'yyyy-MM-dd');

                      const openModal = () => {
                        setShowAddEventForm(false);
                        setNewEventTitle('');
                        setNewEventType('exam');
                        setNewStudyIntensity('commute_school');
                        setNewEventNote('');
                        setActiveLessonModal({
                          lesson: activeLesson,
                          period,
                          dayName: day.name,
                          date: day.date,
                          dateStr: format(day.date, 'd. M. yyyy'),
                          isoDate: dayIso,
                          substitution: matchedChange,
                          effectiveStatus: status,
                          effectiveNote: eff.note
                        });
                      };

                      // Akce celé třídy (Obecná absence třídy, přednáška …) – zelený blok s textem z Bakalářů
                      // Navazující hodiny se stejnou akcí (např. přednáška 1.–3. hod) = jeden blok přes všechny
                      if (status === 'class-event') {
                        const periods = getActivePeriods();
                        const idx = periods.findIndex(p => p.period === period.period);
                        const sameEvent = (i: number) => {
                          const e = periods[i] ? effective[periods[i].period] : undefined;
                          return e?.status === 'class-event' && e.note === eff.note;
                        };
                        if (idx > 0 && sameEvent(idx - 1)) return null; // už je v bloku předchozí hodiny
                        let span = 1;
                        while (sameEvent(idx + span)) span++;
                        const full = eff.note || 'Akce třídy';
                        const label = classEventLabel(full);
                        const noTeaching = isTeachingCancelledEvent(eff.change); // „Výuka zrušena“ = jiný (světlejší, čárkovaný) odstín zelené
                        const subjects = periods.slice(idx, idx + span)
                          .map(p => effective[p.period]?.lesson.subject).filter(Boolean).join(', ');
                        return (
                          <td
                            key={period.period}
                            colSpan={span}
                            className="p-1 border-r border-slate-100 last:border-r-0 align-middle"
                          >
                            <div
                              onClick={openModal}
                              // w-0 min-w-full: obsah bloku nepřispívá k šířce sloupce (tabulka by jinak sloupec rozšířila), jen ho vyplní
                              className={`relative w-0 min-w-full h-16 p-1 rounded-xl border transition cursor-pointer flex flex-col items-center justify-center text-center overflow-hidden ${noTeaching ? 'border-dashed border-teal-300 bg-teal-50 hover:bg-teal-100/70' : 'border-emerald-300 bg-emerald-100/80 hover:bg-emerald-100'}`}
                              title={`${full}${subjects ? ` (místo ${subjects})` : ''}`}
                            >
                              <span className={`w-full text-[10px] font-extrabold leading-tight break-words line-clamp-2 ${noTeaching ? 'text-teal-700' : 'text-emerald-800'}`}>
                                {span > 1 ? full : label}
                              </span>
                              {subjects && (
                                <span className={`w-full truncate text-[8px] font-semibold line-through ${noTeaching ? 'text-teal-500' : 'text-emerald-600'}`}>{subjects}</span>
                              )}
                            </div>
                          </td>
                        );
                      }

                      // Hodina odpadla – zobrazíme pouze vizuální indikaci
                      if (status === 'cancelled') {
                        return (
                          <td
                            key={period.period}
                            className="p-1 border-r border-slate-100 last:border-r-0 align-middle"
                          >
                            <div
                              onClick={openModal}
                              className="relative h-16 p-1 rounded-xl border border-dashed border-red-200 bg-red-50/50 hover:bg-red-50/80 transition cursor-pointer flex flex-col items-center justify-center text-center group"
                              title="V tomto místě odpadla hodina (kliknutím zobrazíte detail suplování)"
                            >
                              <span className="w-2 h-2 rounded-full bg-red-400 mb-1 opacity-70 group-hover:scale-110 transition-transform" />
                              <span className="text-[10px] font-bold text-red-500 uppercase tracking-tight">
                                Odpadlo
                              </span>
                            </div>
                          </td>
                        );
                      }

                      // Hodina byla přesunuta jinam a nic za ni nepřišlo
                      if (status === 'moved-out') {
                        return (
                          <td
                            key={period.period}
                            className="p-1 border-r border-slate-100 last:border-r-0 align-middle"
                          >
                            <div
                              onClick={openModal}
                              className="relative h-16 p-1 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 hover:bg-slate-100/80 transition cursor-pointer flex flex-col items-center justify-center text-center"
                              title={`${activeLesson.subject}: ${eff.note || 'přesunuto'}`}
                            >
                              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-tight">
                                Přesunuto
                              </span>
                              {eff.note && (
                                <span className="text-[8px] font-semibold text-slate-400 leading-tight">
                                  {eff.note.replace(/^přesunuto /, '').replace(/^výměna /, '')}
                                </span>
                              )}
                            </div>
                          </td>
                        );
                      }

                      const isMoveIn = status === 'moved-in' || status === 'swapped-in';
                      const isChanged = status === 'changed';
                      const isSubstituted = isChanged && !!matchedChange && (
                        matchedChange.kind === 'substitute' || !!matchedChange.substitute
                      );
                      const isRoomChanged = !!matchedChange && !!matchedChange.room && matchedChange.room !== (getActiveLesson(day.date, period.period)?.room || '') && (isChanged || isMoveIn);

                      const badgeLabel = status === 'moved-in'
                        ? 'Přesun'
                        : status === 'swapped-in'
                        ? 'Výměna'
                        : isChanged
                        ? (matchedChange?.kind === 'merge' ? 'Spojeno' : matchedChange?.kind === 'substitute' ? 'Supl' : matchedChange?.kind === 'extra' ? 'Navíc' : 'Změna')
                        : '';

                      const defaultStyle = SUBJECT_STYLES[activeLesson.subject] || {
                        bg: 'bg-indigo-50',
                        text: 'text-indigo-800',
                        border: 'border-indigo-200'
                      };

                      const cellStyle = isChanged
                        ? { bg: 'bg-amber-50/90', text: 'text-amber-900', border: 'border-amber-300' }
                        : defaultStyle;

                      // Hledáme školní události (písemky, zkoušení, úkoly) pro tuto hodinu a datum
                      const lessonEvents = schoolEvents.filter(ev =>
                        ev.date === dayIso &&
                        ev.period === period.period &&
                        ev.subject.toUpperCase() === activeLesson.subject.toUpperCase()
                      );

                      const hasExam = lessonEvents.some(ev => ev.type === 'exam');
                      const hasOralExam = lessonEvents.some(ev => ev.type === 'oral_exam');
                      const hasHomework = lessonEvents.some(ev => ev.type === 'homework' && !ev.isDone);

                      const tooltip = `${activeLesson.subject} (${activeLesson.teacher}, učebna ${activeLesson.room})${eff.note ? ` – ${eff.note}` : ''}`;

                      return (
                        <td
                          key={period.period}
                          className="p-1 border-r border-slate-100 last:border-r-0 align-middle"
                        >
                          <div
                            onClick={openModal}
                            className={`relative h-16 p-1.5 rounded-xl border transition cursor-pointer hover:shadow-xs hover:scale-[1.02] flex flex-col justify-between ${cellStyle.bg} ${cellStyle.border} ${cellStyle.text}`}
                            title={tooltip}
                          >
                            {/* Odznáček změny */}
                            {isMoveIn && (
                              <div className="absolute -top-1.5 -right-1 px-1.5 py-0.2 rounded-full bg-indigo-600 text-white font-extrabold text-[8px] uppercase tracking-wider shadow-xs">
                                {badgeLabel}
                              </div>
                            )}

                            {isChanged && (
                              <div className="absolute -top-1.5 -right-1 px-1.5 py-0.2 rounded-full bg-amber-600 text-white font-extrabold text-[8px] uppercase tracking-wider shadow-xs">
                                {badgeLabel}
                              </div>
                            )}

                            {/* Indikátory písemek / zkoušení / úkolů v rohu */}
                            {lessonEvents.length > 0 && (
                              <div className="absolute -top-1.5 -left-1 flex items-center gap-0.5">
                                {hasExam && (
                                  <span className="w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center text-[9px] font-black shadow-xs" title="Písemka!">
                                    P
                                  </span>
                                )}
                                {hasOralExam && (
                                  <span className="w-4 h-4 rounded-full bg-purple-600 text-white flex items-center justify-center text-[9px] font-black shadow-xs" title="Zkoušení!">
                                    Z
                                  </span>
                                )}
                                {hasHomework && (
                                  <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center text-[9px] font-black shadow-xs" title="Domácí úkol!">
                                    Ú
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Horní řádek: Skupina a Místnost */}
                            <div className="flex items-center justify-between text-[9px] font-bold opacity-75">
                              <span className="truncate max-w-[36px]">{activeLesson.group || ''}</span>
                              <span className={`font-mono ${isRoomChanged ? 'text-amber-700 underline font-extrabold' : ''}`}>
                                {activeLesson.room}
                              </span>
                            </div>

                            {/* Střed: Zkratka předmětu */}
                            <div className="text-center font-extrabold text-sm tracking-tight">
                              {activeLesson.subject}
                            </div>

                            {/* Dolní řádek: Vyučující a případný badge S/L */}
                            <div className="flex items-center justify-between text-[9px] font-semibold opacity-80">
                              <span className={isSubstituted ? 'font-extrabold text-amber-800' : ''}>
                                {activeLesson.teacher}
                              </span>
                              {activeLesson.rotation && (
                                <span className="px-1 rounded text-[8px] font-bold uppercase bg-violet-600 text-white" title="Střídá se po týdnech">
                                  T{activeLesson.rotation.index + 1}
                                </span>
                              )}
                              {activeLesson.weekType && (
                                <span className={`px-1 rounded text-[8px] font-bold uppercase ${
                                  activeLesson.weekType === 'even'
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-amber-600 text-white'
                                }`}>
                                  {activeLesson.weekType === 'even' ? 'S' : 'L'}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* DETAIL MODAL HODINY */}
      {activeLessonModal && (() => {
        const { lesson, period, dayName, dateStr, isoDate, substitution, effectiveStatus, effectiveNote } = activeLessonModal;
        const style = SUBJECT_STYLES[lesson.subject] || {
          bg: 'bg-indigo-50',
          text: 'text-indigo-800',
          border: 'border-indigo-200'
        };

        const isCancelled = effectiveStatus === 'cancelled';
        const isMovedOut = effectiveStatus === 'moved-out';
        const isMovedIn = effectiveStatus === 'moved-in' || effectiveStatus === 'swapped-in';
        const modalNote = effectiveNote
          ? effectiveNote.charAt(0).toUpperCase() + effectiveNote.slice(1)
          : '';

        // Události pro tuto konkrétní hodinu
        const currentLessonEvents = schoolEvents.filter(ev => 
          ev.date === isoDate && 
          ev.period === period.period && 
          ev.subject.toUpperCase() === lesson.subject.toUpperCase()
        );

        const handleAddEventSubmit = async (e: React.FormEvent) => {
          e.preventDefault();
          if (!newEventTitle.trim()) return;

          await createSchoolEvent({
            userId,
            date: isoDate,
            period: period.period,
            subject: lesson.subject,
            type: newEventType,
            studyIntensity: newEventType === 'exam' ? newStudyIntensity : undefined,
            title: newEventTitle.trim(),
            note: newEventNote.trim() || undefined,
            isDone: false
          }, userId);

          setNewEventTitle('');
          setNewEventNote('');
          setNewStudyIntensity('commute_school');
          setShowAddEventForm(false);
        };

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
              <div className={`p-5 border-b shrink-0 ${isCancelled ? 'bg-red-50 border-red-200 text-red-950' : `${style.bg} ${style.border}`}`}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider opacity-70">
                    {dayName}, {dateStr}
                  </span>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-white/80 border border-slate-200 text-slate-800">
                    {period.period}. hodina
                  </span>
                </div>
                <h3 className={`text-2xl sm:text-3xl font-extrabold mt-1 tracking-tight ${isCancelled ? 'line-through text-red-900' : 'text-slate-900'}`}>
                  {lesson.subject || substitution?.changeType}
                </h3>
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 mt-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{period.startTime} – {period.endTime}</span>
                </div>
              </div>

              {/* Informace o suplování v modalu */}
              {substitution && (
                <div className={`p-4 border-b text-xs shrink-0 ${
                  isCancelled
                    ? 'bg-red-100/60 border-red-200 text-red-950'
                    : isMovedOut
                    ? 'bg-slate-100 border-slate-200 text-slate-800'
                    : isMovedIn
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-950'
                    : 'bg-amber-100/60 border-amber-200 text-amber-950'
                }`}>
                  <div className="flex items-center gap-2 font-bold mb-1">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Změna z Bakalářů ({substitution.changeType})</span>
                  </div>
                  {effectiveStatus === 'class-event' ? (
                    <p className="text-[11px] font-medium leading-relaxed">
                      Celá třída má v této hodině: <strong>{substitution.changeType}</strong>.{lesson.subject ? <> Hodina <strong>{lesson.subject}</strong> se neučí.</> : null}
                    </p>
                  ) : isCancelled ? (
                    <p className="text-[11px] font-medium leading-relaxed">
                      Tato vyučovací hodina podle suplování na GHB <strong>odpadá</strong> (vyučující {substitution.originalTeacher || lesson.teacher}).
                    </p>
                  ) : isMovedOut ? (
                    <p className="text-[11px] font-medium leading-relaxed">
                      Hodina <strong>{lesson.subject}</strong> byla {effectiveNote?.startsWith('výměna') ? 'vyměněna' : 'přesunuta'} {effectiveNote?.replace(/^(přesunuto|výměna) /, '')}. V tomto termínu se neučí.
                    </p>
                  ) : isMovedIn ? (
                    <p className="text-[11px] font-medium leading-relaxed">
                      {effectiveStatus === 'swapped-in'
                        ? <>Hodina vyměněna: <strong>{modalNote}</strong>. </>
                        : <>Hodina přesunuta <strong>{effectiveNote}</strong>. </>}
                      {substitution.substitute && (
                        <span>Vyučuje: <strong>{substitution.substitute}</strong>. </span>
                      )}
                      {substitution.room && (
                        <span>Učebna: <strong>{substitution.room}</strong>. </span>
                      )}
                    </p>
                  ) : substitution.kind === 'merge' ? (
                    <p className="text-[11px] font-medium leading-relaxed">
                      Hodina je spojena s jinou skupinou{substitution.substitute ? <> – vyučuje <strong>{substitution.substitute}</strong></> : null}
                      {substitution.originalTeacher ? <> (původně {substitution.originalTeacher})</> : null}.{' '}
                      {substitution.room && (
                        <span>Učebna: <strong>{substitution.room}</strong>. </span>
                      )}
                    </p>
                  ) : (
                    <p className="text-[11px] font-medium leading-relaxed">
                      {substitution.substitute && (
                        <span>Supluje: <strong>{substitution.substitute}</strong> (původně {substitution.originalTeacher || lesson.teacher}). </span>
                      )}
                      {substitution.room && (
                        <span>Nová učebna: <strong>{substitution.room}</strong>. </span>
                      )}
                    </p>
                  )}
                </div>
              )}

              {/* Scrollovatelný obsah */}
              <div className="p-5 space-y-4 text-xs overflow-y-auto">
                {/* SEKCE: Písemky, zkoušení a úkoly (jen u vlastního rozvrhu) */}
                {!readOnly && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="font-extrabold text-slate-900 flex items-center gap-1.5 text-xs">
                      <BookOpen className="w-4 h-4 text-indigo-600" />
                      <span>Písemky, zkoušení a úkoly</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-700">
                        {currentLessonEvents.length}
                      </span>
                    </div>
                    {!showAddEventForm && (
                      <button
                        type="button"
                        onClick={() => setShowAddEventForm(true)}
                        className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-white hover:bg-indigo-50 border border-indigo-200 rounded-xl transition cursor-pointer shadow-2xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Přidat</span>
                      </button>
                    )}
                  </div>

                  {/* Seznam existujících úkolů / písemek pro tuto hodinu */}
                  {currentLessonEvents.length > 0 ? (
                    <div className="space-y-2">
                      {currentLessonEvents.map(ev => {
                        const typeBadge = {
                          exam: { label: 'Písemka', bg: 'bg-rose-100 text-rose-800 border-rose-200', icon: '📝' },
                          oral_exam: { label: 'Zkoušení', bg: 'bg-purple-100 text-purple-800 border-purple-200', icon: '🗣️' },
                          homework: { label: 'Domácí úkol', bg: 'bg-blue-100 text-blue-800 border-blue-200', icon: '📖' }
                        }[ev.type];

                        return (
                          <div 
                            key={ev.id}
                            className={`p-2.5 rounded-xl border bg-white flex items-start justify-between gap-2.5 transition ${
                              ev.isDone ? 'opacity-60 bg-slate-50 border-slate-200' : 'border-slate-200 shadow-2xs'
                            }`}
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <button
                                type="button"
                                onClick={() => updateSchoolEvent(ev.id, { isDone: !ev.isDone }, userId)}
                                className={`mt-0.5 w-4 h-4 rounded-md border flex items-center justify-center transition cursor-pointer shrink-0 ${
                                  ev.isDone 
                                    ? 'bg-emerald-600 border-emerald-600 text-white' 
                                    : 'border-slate-300 hover:border-slate-400 bg-white'
                                }`}
                                title={ev.isDone ? 'Označit jako nesplněno' : 'Označit jako hotovo / naučeno'}
                              >
                                {ev.isDone && <Check className="w-3 h-3 stroke-[3]" />}
                              </button>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold border ${typeBadge.bg}`}>
                                    {typeBadge.icon} {typeBadge.label}
                                  </span>
                                  {ev.type === 'exam' && ev.studyIntensity && (
                                    <span className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${
                                      ev.studyIntensity === 'none' 
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                                        : ev.studyIntensity === 'commute_school'
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : 'bg-rose-50 text-rose-800 border-rose-200'
                                    }`}>
                                      {ev.studyIntensity === 'none' && '🟢 Není potřeba'}
                                      {ev.studyIntensity === 'commute_school' && '🚌 V autobuse / ve škole'}
                                      {ev.studyIntensity === 'home' && '🏠 Doma'}
                                    </span>
                                  )}
                                  {ev.type === 'exam' && (ev.studyIntensity === 'home' || ev.studyIntensity === 'commute_school') && (
                                    <button
                                      type="button"
                                      onClick={() => updateSchoolEvent(ev.id, { studyIntensity: 'none' }, userId)}
                                      className="px-1.5 py-0.2 rounded text-[10px] font-bold border border-emerald-300 text-emerald-700 bg-white hover:bg-emerald-50 transition cursor-pointer inline-flex items-center gap-0.5"
                                      title="Mám naučeno – přeštítkovat na „Není potřeba se učit“"
                                    >
                                      <Check className="w-3 h-3 stroke-[3]" /> Naučeno
                                    </button>
                                  )}
                                  <span className={`font-bold text-slate-900 text-xs break-words ${ev.isDone ? 'line-through text-slate-500' : ''}`}>
                                    {ev.title}
                                  </span>
                                </div>
                                {ev.note && (
                                  <p className="text-[11px] text-slate-500 mt-1 break-words">
                                    {ev.note}
                                  </p>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => deleteSchoolEvent(ev.id, userId)}
                              className="text-slate-400 hover:text-red-600 p-1 rounded-lg hover:bg-red-50 transition cursor-pointer shrink-0"
                              title="Smazat záznam"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : !showAddEventForm ? (
                    <div className="p-3 text-center text-slate-400 bg-white rounded-xl border border-dashed border-slate-200 text-[11px]">
                      Žádná písemka, zkoušení ani domácí úkol na tuto hodinu.
                    </div>
                  ) : null}

                  {/* FORMULÁŘ PRO PŘIDÁNÍ */}
                  {showAddEventForm && (
                    <form onSubmit={handleAddEventSubmit} className="bg-white p-3.5 rounded-2xl border border-indigo-200 shadow-xs space-y-3">
                      <div className="font-bold text-slate-800 text-xs">
                        Nová položka na tuto hodinu:
                      </div>

                      {/* Volba typu: Písemka / Zkoušení / DÚ */}
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setNewEventType('exam')}
                          className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition cursor-pointer text-center ${
                            newEventType === 'exam' 
                              ? 'bg-rose-50 border-rose-300 text-rose-800 shadow-2xs' 
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          📝 Písemka
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewEventType('oral_exam')}
                          className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition cursor-pointer text-center ${
                            newEventType === 'oral_exam' 
                              ? 'bg-purple-50 border-purple-300 text-purple-800 shadow-2xs' 
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          🗣️ Zkoušení
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewEventType('homework')}
                          className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition cursor-pointer text-center ${
                            newEventType === 'homework' 
                              ? 'bg-blue-50 border-blue-300 text-blue-800 shadow-2xs' 
                              : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          📖 Úkol
                        </button>
                      </div>

                      {/* Výběr intenzity učení (pouze pro písemku) */}
                      {newEventType === 'exam' && (
                        <div className="space-y-1.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                          <label className="block text-[11px] font-bold text-slate-700">
                            Jak moc se na písemku učit?
                          </label>
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              onClick={() => setNewStudyIntensity('none')}
                              className={`py-1.5 px-1.5 rounded-lg text-[10px] font-bold border transition cursor-pointer text-center leading-tight ${
                                newStudyIntensity === 'none'
                                  ? 'bg-emerald-50 border-emerald-400 text-emerald-800 shadow-2xs ring-1 ring-emerald-400'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              🟢 Není potřeba
                            </button>
                            <button
                              type="button"
                              onClick={() => setNewStudyIntensity('commute_school')}
                              className={`py-1.5 px-1.5 rounded-lg text-[10px] font-bold border transition cursor-pointer text-center leading-tight ${
                                newStudyIntensity === 'commute_school'
                                  ? 'bg-amber-50 border-amber-400 text-amber-800 shadow-2xs ring-1 ring-amber-400'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              🚌 V buse / ve škole
                            </button>
                            <button
                              type="button"
                              onClick={() => setNewStudyIntensity('home')}
                              className={`py-1.5 px-1.5 rounded-lg text-[10px] font-bold border transition cursor-pointer text-center leading-tight ${
                                newStudyIntensity === 'home'
                                  ? 'bg-rose-50 border-rose-400 text-rose-800 shadow-2xs ring-1 ring-rose-400'
                                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              🏠 Doma
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Název / Látka */}
                      <div>
                        <input
                          type="text"
                          required
                          value={newEventTitle}
                          onChange={(e) => setNewEventTitle(e.target.value)}
                          placeholder={
                            newEventType === 'exam' 
                              ? 'Téma písemky (např. Derivace a integrály)...' 
                              : newEventType === 'oral_exam'
                              ? 'Téma zkoušení (např. Národní obrození)...'
                              : 'Zadání úkolu (např. str. 45 / cv. 3)...'
                          }
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
                        />
                      </div>

                      {/* Volitelná poznámka */}
                      <div>
                        <input
                          type="text"
                          value={newEventNote}
                          onChange={(e) => setNewEventNote(e.target.value)}
                          placeholder="Poznámka / materiály (volitelné)..."
                          className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      {/* Tlačítka formuláře */}
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setShowAddEventForm(false);
                            setNewEventTitle('');
                            setNewEventNote('');
                          }}
                          className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer font-semibold"
                        >
                          Zrušit
                        </button>
                        <button
                          type="submit"
                          className="px-3 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl transition cursor-pointer font-bold shadow-xs"
                        >
                          Uložit
                        </button>
                      </div>
                    </form>
                  )}
                </div>
                )}

                {/* ZÁKLADNÍ ÚDAJE O HODINĚ */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="font-bold text-slate-500 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      Vyučující:
                    </span>
                    <span className="font-extrabold text-slate-800 text-sm">
                      {substitution?.originalTeacher && substitution.originalTeacher !== lesson.teacher && !isMovedIn ? (
                        <span>{lesson.teacher} <span className="text-xs font-normal text-slate-400 line-through">({substitution.originalTeacher})</span></span>
                      ) : (
                        lesson.teacher
                      )}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="font-bold text-slate-500 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      Učebna:
                    </span>
                    <span className="font-extrabold text-indigo-700 text-sm font-mono">
                      {lesson.room}
                    </span>
                  </div>

                  {lesson.group && (
                    <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="font-bold text-slate-500">Skupina / Třída:</span>
                      <span className="font-bold text-slate-800">{lesson.group}</span>
                    </div>
                  )}

                  {lesson.rotation && (
                    <div className="p-2.5 rounded-xl bg-violet-50 border border-violet-200 text-violet-900">
                      <span className="font-bold">Střídání po týdnech:</span>{' '}
                      T{lesson.rotation.index + 1} z {lesson.rotation.count} (každý týden jiný předmět)
                    </div>
                  )}

                  {lesson.weekType && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                      <span className="font-bold">Střídání týdnů:</span>{' '}
                      {lesson.weekType === 'even' ? 'Sudý týden (S)' : 'Lichý týden (L)'}
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveLessonModal(null)}
                  className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl transition cursor-pointer"
                >
                  Zavřít
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
