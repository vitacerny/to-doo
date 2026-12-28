import React, { useState, useMemo, useEffect, useRef } from 'react';
import { CalendarEvent, EventCategory, Task, Project, TutoringDetails, TutoringType, TutoringPlace, TutoringGoal, TutoringStatus, PendingCompensation, EventVisibility, GiftOccasion, TutoringHolidayMode, TUTORING_PLACE_LABEL } from '../types';
import { useAuth } from '../context/AuthContext';
import { 
  createCalendarEvent, 
  updateCalendarEvent, 
  deleteCalendarEvent,
  rebalanceTutoringSeries,
  subscribePendingCompensations,
  addPendingCompensation,
  removePendingCompensation,
  ensureMondayLessonsForBlueStudent
} from '../services/firestoreService';
import { 
  format, 
  startOfMonth, 
  endOfMonth, 
  startOfWeek, 
  endOfWeek, 
  eachDayOfInterval, 
  isSameMonth, 
  isSameDay, 
  addMonths, 
  subMonths, 
  addWeeks, 
  subWeeks, 
  addDays, 
  subDays,
  getDay
} from 'date-fns';
import { cs } from 'date-fns/locale';
import {
  Share2,
  ChevronLeft, 
  ChevronRight, 
  Plus, 
  Clock, 
  Calendar as CalendarIcon, 
  CheckCircle2, 
  Circle, 
  Trash2, 
  Edit3, 
  X,
  Repeat,
  Users,
  Lock,
  Check,
  CheckSquare,
  GraduationCap,
  MapPin,
  AlertCircle,
  AlertTriangle,
  RotateCcw,
  BookOpen,
  ListChecks
} from 'lucide-react';
import { SchoolTimetable, getSchoolDayEndDetails } from './SchoolTimetable';
import { DailySummaries } from './DailySummaries';
import { fetchMultiDaySuplovani, getSuplovaniCacheAgeMinutes, SUPLOVANI_CHANGED_EVENT } from '../services/suplovaniService';
import { getActiveCacheId, TIMETABLE_CHANGED_EVENT } from '../data/schoolTimetable';
import { usesBuiltInTimetable } from '../services/classTimetableService';
import { shareCompensationOptions } from '../services/compensationShare';
import { PLANNER_SUBTAB_EVENT } from './MemberIntro';
import { OPEN_TUTORING_CANCEL_EVENT, TUTORING_CANCEL_CLOSED_EVENT } from './LibraryPrompts';
import { sendEventNotices } from '../services/familyNoticeService';
import { activeEditors, canEditEvent } from '../services/eventAccess';
import { deleteSharedEvents, updateSharedEvent } from '../services/sharedEventService';
import { occasionLabels } from '../services/giftOccasions';
import { blockOf, dayHolidayLabels } from '../data/schoolHolidays';
import { useHolidays } from '../data/useHolidays';
import { getLibraryHours, libraryConflict, libraryIntervalsFor, loadLibraryHours, minToTime, subscribeLibraryHours } from '../services/libraryHoursService';

interface PlannerProps {
  events: CalendarEvent[];
  projectTasks: Task[];
  projects: Project[];
  onOpenTask?: (task: Task, project: Project) => void;
  familyEvents?: CalendarEvent[]; // události ostatních členů rodiny (jen ke čtení)
  giftOccasions?: GiftOccasion[]; // narozeniny, svátky… ze záložky Dárky (vidí je jen vlastník)
}

type ViewMode = 'month' | 'week' | 'day';

const COLOR_CLASSES: Record<string, { bg: string; text: string; border: string; dot: string; lightBg: string }> = {
  blue: { bg: 'bg-blue-600', text: 'text-blue-700', border: 'border-blue-200', dot: 'bg-blue-500', lightBg: 'bg-blue-50' },
  indigo: { bg: 'bg-indigo-600', text: 'text-indigo-700', border: 'border-indigo-200', dot: 'bg-indigo-500', lightBg: 'bg-indigo-50' },
  purple: { bg: 'bg-purple-600', text: 'text-purple-700', border: 'border-purple-200', dot: 'bg-purple-500', lightBg: 'bg-purple-50' },
  emerald: { bg: 'bg-emerald-600', text: 'text-emerald-700', border: 'border-emerald-200', dot: 'bg-emerald-500', lightBg: 'bg-emerald-50' },
  amber: { bg: 'bg-amber-600', text: 'text-amber-700', border: 'border-amber-200', dot: 'bg-amber-500', lightBg: 'bg-amber-50' },
  rose: { bg: 'bg-rose-600', text: 'text-rose-700', border: 'border-rose-200', dot: 'bg-rose-500', lightBg: 'bg-rose-50' },
  slate: { bg: 'bg-slate-600', text: 'text-slate-700', border: 'border-slate-300', dot: 'bg-slate-500', lightBg: 'bg-slate-100' }
};

const CATEGORIES: { key: EventCategory; label: string }[] = [
  { key: 'tutoring', label: '🎓 Doučování' },
  { key: 'unavailable', label: '🚫 Nemůžu (blokuje doučování)' },
  { key: 'event', label: 'Událost' },
  { key: 'task', label: 'Osobní úkol' },
  { key: 'meeting', label: 'Schůzka' },
  { key: 'reminder', label: 'Připomínka' },
  { key: 'personal', label: 'Osobní' }
];

const DAYS_OF_WEEK = [
  { id: 1, label: 'Pondělí', short: 'Po' },
  { id: 2, label: 'Úterý', short: 'Út' },
  { id: 3, label: 'Středa', short: 'St' },
  { id: 4, label: 'Čtvrtek', short: 'Čt' },
  { id: 5, label: 'Pátek', short: 'Pá' },
  { id: 6, label: 'Sobota', short: 'So' },
  { id: 0, label: 'Neděle', short: 'Ne' }
];

// Cesty k pravidelným aktivitám: tento čas před/po události je také obsazený
// (nelze doučovat ani nic jiného). Klíč = regex na název události.
const TRAVEL_BUFFERS: { pattern: RegExp; beforeMin: number; afterMin: number }[] = [
  { pattern: /klav[ií]r/i, beforeMin: 20, afterMin: 25 }
];

// Obsazený interval události v minutách od půlnoci včetně případné cesty tam a zpět
const getBusyRangeMinutes = (ev: CalendarEvent): { start: number; end: number } | null => {
  if (!ev.startTime) return null;
  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  const start = toMin(ev.startTime);
  const end = ev.endTime ? toMin(ev.endTime) : start + 60;
  const buffer = TRAVEL_BUFFERS.find(b => b.pattern.test(ev.title || ''));
  return buffer
    ? { start: start - buffer.beforeMin, end: end + buffer.afterMin }
    : { start, end };
};

// Barva studenta na barvu štítku
const mapColorNameToKey = (c: string): string => {
  const l = c.toLowerCase();
  if (l.includes('červen') || l.includes('cerven') || l.includes('růž') || l.includes('rose')) return 'rose';
  if (l.includes('modr') || l.includes('blue')) return 'blue';
  if (l.includes('zelen') || l.includes('emerald') || l.includes('green')) return 'emerald';
  if (l.includes('fialov') || l.includes('purple')) return 'purple';
  if (l.includes('žlut') || l.includes('zlut') || l.includes('oranž') || l.includes('amber')) return 'amber';
  return 'indigo';
};

// Pomocné texty a barvy pro stavy doučování
export const TUTORING_STATUS_CONFIG: Record<TutoringStatus, { label: string; badgeClass: string }> = {
  unprepared: {
    label: 'Nepřipraveno',
    badgeClass: 'bg-rose-100 text-rose-700 border-rose-200'
  },
  prepared: {
    label: 'Připraveno',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200'
  },
  unrecorded: {
    label: 'Nezapsáno',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200'
  },
  recorded: {
    label: 'Zapsáno',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200'
  },
  late_excused_unrecorded: {
    label: 'Omluveno pozdě – nezapsáno',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200'
  },
  late_excused_recorded: {
    label: 'Omluveno pozdě – zapsáno',
    badgeClass: 'bg-teal-100 text-teal-800 border-teal-200'
  },
  unpaid: {
    label: 'Nezaplaceno',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200'
  },
  paid: {
    label: 'Zaplaceno',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200'
  }
};

/**
 * Striktní povolené přechody stavů: lze přejít pouze o jeden krok dopředu.
 */
export const getNextAllowedTutoringStatuses = (currentStatus: TutoringStatus, type: TutoringType): TutoringStatus[] => {
  switch (currentStatus) {
    case 'unprepared':
      // Z "nepřipraveno" lze přejít pouze na "připraveno"
      return ['prepared'];
    case 'prepared':
      // Po skončení hodiny přechází na nezapsáno / nezaplaceno
      return type === 'company' ? ['unrecorded'] : ['unpaid'];
    case 'unrecorded':
      // Z "nezapsáno" (firma) lze přejít na "zapsáno" nebo na "omluveno pozdě - nezapsáno"
      return ['recorded', 'late_excused_unrecorded'];
    case 'late_excused_unrecorded':
      // Z "omluveno pozdě - nezapsáno" lze přejít na "omluveno pozdě - zapsáno"
      return ['late_excused_recorded'];
    case 'unpaid':
      // Z "nezaplaceno" (soukromé) lze přejít na "zaplaceno"
      return ['paid'];
    case 'recorded':
    case 'late_excused_recorded':
    case 'paid':
      // Finální stavy - nelze jít dále dopředu
      return [];
    default:
      return [];
  }
};

export const PlannerCalendar: React.FC<PlannerProps> = ({ events, projectTasks, projects, familyEvents = [], giftOccasions = [] }) => {
  const { currentUser, userProfile, usersList, updateMyProfile } = useAuth();
  // Prázdniny a státní svátky (včetně jarních prázdnin rodiny)
  const { periods: holidayPeriods, blocks: holidayBlocks } = useHolidays();
  // Otevírací doba knihovny (stáhne se nejvýš jednou za 6 h, jinak z mezipaměti)
  const libraryHours = React.useSyncExternalStore(subscribeLibraryHours, getLibraryHours);
  useEffect(() => { loadLibraryHours().catch(() => {}); }, []);
  const holidayLabelsOf = (dateStr: string) => dayHolidayLabels(dateStr, holidayPeriods);
  const giftLabelsOf = (dateStr: string) => occasionLabels(giftOccasions, dateStr);
  // Rozvrh 8.A a změny z Bakalářů patří jen k osobnímu účtu; rodinný účet záložku Škola nemá
  const hasSchool = userProfile?.accountType !== 'family';
  // Rozvrh je k dispozici: původní účet (8.A), nebo už načtený rozvrh zvolené třídy
  const scheduleReady = hasSchool && (usesBuiltInTimetable(userProfile) || !!getActiveCacheId());
  // Záložka Škola: osobní účet, nebo kdokoli v rodině (rozvrhy všech členů)
  const showSchoolTab = hasSchool || !!userProfile?.familyId;
  // Podzáložky v sekci Kalendář: 'school' (1. škola) a 'planner' (2. osobní plánovač & doučování)
  // 'summaries' (3. souhrny) – otevře se i z oznámení přes odkaz ?view=souhrny
  const [plannerSubTab, setPlannerSubTab] = useState<'school' | 'planner' | 'summaries'>(() =>
    new URLSearchParams(window.location.search).get('view') === 'souhrny' ? 'summaries'
      : new URLSearchParams(window.location.search).get('view') === 'kalendar' ? 'planner'
      : showSchoolTab ? 'school' : 'planner'
  );
  useEffect(() => {
    if (!showSchoolTab && plannerSubTab === 'school') setPlannerSubTab('planner');
  }, [showSchoolTab, plannerSubTab]);
  // Průvodce aplikací přepíná podzáložky (Škola / Kalendář / Souhrny)
  useEffect(() => {
    const onSwitch = (e: Event) => {
      const tab = (e as CustomEvent).detail;
      if (tab === 'school' || tab === 'planner' || tab === 'summaries') setPlannerSubTab(tab);
    };
    window.addEventListener(PLANNER_SUBTAB_EVENT, onSwitch);
    return () => window.removeEventListener(PLANNER_SUBTAB_EVENT, onSwitch);
  }, []);

  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [showProjectTasks, setShowProjectTasks] = useState(true);

  // Modals
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [viewingEvent, setViewingEvent] = useState<CalendarEvent | null>(null);

  // Zrušení / Náhrada hodiny
  const [cancelModalEvent, setCancelModalEvent] = useState<CalendarEvent | null>(null);
  const [showReschedulePicker, setShowReschedulePicker] = useState(false);
  // Fronta hodin doučování kolidujících s nově uloženým blokem "Nemůžu" (ID, chronologicky)
  const [unavailableQueue, setUnavailableQueue] = useState<string[]>([]);
  // Zavření dialogu zrušení ohlásíme (okna „knihovna má zavřeno“ pak ukážou další hodinu)
  const cancelWasOpen = useRef(false);
  useEffect(() => {
    if (cancelModalEvent) { cancelWasOpen.current = true; return; }
    if (cancelWasOpen.current) {
      cancelWasOpen.current = false;
      window.dispatchEvent(new Event(TUTORING_CANCEL_CLOSED_EVENT));
    }
  }, [cancelModalEvent]);
  // Okno „knihovna má zavřeno“ → „Zrušit hodinu“ otevře tady dialog zrušení dané hodiny
  const eventsRef = useRef(events);
  eventsRef.current = events;
  useEffect(() => {
    const onOpen = (e: Event) => {
      const ev = eventsRef.current.find(x => x.id === (e as CustomEvent<string>).detail);
      if (!ev) { window.dispatchEvent(new Event(TUTORING_CANCEL_CLOSED_EVENT)); return; }
      setViewingEvent(null);
      setShowReschedulePicker(false);
      setSelectedCompensationBlock(null);
      setCancelModalEvent(ev);
    };
    window.addEventListener(OPEN_TUTORING_CANCEL_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_TUTORING_CANCEL_EVENT, onOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [unavailableQueueTotal, setUnavailableQueueTotal] = useState(0);
  const [pendingCompensations, setPendingCompensations] = useState<PendingCompensation[]>([]);
  // Zvolený časový blok při upřesňování náhrady
  const [selectedCompensationBlock, setSelectedCompensationBlock] = useState<{
    date: string;
    startTime: string;
    endTime: string;
    startMin: number;
    endMin: number;
    label: string;
    dayLabel: string;
    allowedPlaces: ('library' | 'office')[];
  } | null>(null);
  const [compensationChosenStart, setCompensationChosenStart] = useState<string>('');
  const [compensationDuration, setCompensationDuration] = useState<number>(60);
  const [compensationChosenPlace, setCompensationChosenPlace] = useState<'library' | 'office'>('library');

  // Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [startTime, setStartTime] = useState('16:30');
  const [endTime, setEndTime] = useState('17:30');
  const [color, setColor] = useState('rose');
  const [category, setCategory] = useState<EventCategory>('tutoring');
  // viditelnost v rodině (u doučování se nenastavuje – rodina vidí jen čas a místo)
  const [visibility, setVisibility] = useState<EventVisibility>('family');
  // Koho z rodiny se akce týká (autor je předvolený, může se odebrat)
  const [participants, setParticipants] = useState<string[]>([]);
  const familyMembers = useMemo(() => {
    if (!userProfile?.familyId) return [];
    return usersList
      .filter(u => u.familyId === userProfile.familyId)
      .sort((a, b) => (a.uid === userProfile.uid ? -1 : b.uid === userProfile.uid ? 1 : (a.displayName || '').localeCompare(b.displayName || '', 'cs')));
  }, [usersList, userProfile?.familyId, userProfile?.uid]);
  const memberName = (uid: string) => familyMembers.find(m => m.uid === uid)?.displayName || 'člen rodiny';
  // Týká se akce přihlášeného? (bez seznamu = jen autora)
  const concernsMe = (ev: CalendarEvent) => !ev.participants || ev.participants.includes(currentUser?.uid || '');
  // Smí přihlášený akci měnit? (vlastní, nebo cizí, kterou potvrdil v okně upozornění)
  const canEdit = (ev: CalendarEvent) => canEditEvent(ev, currentUser?.uid);
  // detail události jiného člena rodiny a vlastní akce, kterou převzal někdo z označených;
  // bere se vždy aktuální verze (práva i obsah se můžou změnit, když je okno otevřené)
  const [viewingFamilyId, setViewingFamilyEvent] = useState<CalendarEvent | null>(null);
  const viewingFamilyEvent = viewingFamilyId
    ? familyEvents.find(e => e.id === viewingFamilyId.id) || events.find(e => e.id === viewingFamilyId.id) || null
    : null;
  // „Zobrazit jen moje“ – skryje události ostatních členů rodiny (pamatuje si to zařízení)
  const [onlyMine, setOnlyMine] = useState(() => localStorage.getItem('planner_only_mine') === '1');
  const toggleOnlyMine = () => setOnlyMine(v => {
    localStorage.setItem('planner_only_mine', v ? '0' : '1');
    return !v;
  });
  const [saving, setSaving] = useState(false);
  const [collisionWarning, setCollisionWarning] = useState<string | null>(null);

  // Tutoring Attributes
  const [studentColor, setStudentColor] = useState('');
  const [tutoringType, setTutoringType] = useState<TutoringType>('company');
  const [tutoringPlace, setTutoringPlace] = useState<TutoringPlace>('library');
  const [tutoringGoal, setTutoringGoal] = useState<TutoringGoal>('continuous'); // Přijímačkové vs Průběžné
  const [subject, setSubject] = useState('M');
  const [customSubject, setCustomSubject] = useState('');
  const [tutoringStatus, setTutoringStatus] = useState<TutoringStatus>('unprepared');
  const [preparedNote, setPreparedNote] = useState('');
  const [targetPreparationNote, setTargetPreparationNote] = useState('');

  // Tutoring Schedule / Recurrence Options
  const [isRecurring, setIsRecurring] = useState(true);
  const [skipHolidays, setSkipHolidays] = useState(false); // „O prázdninách nikdy“ (opakované akce kromě doučování)
  const [selectedDays, setSelectedDays] = useState<number[]>([]); // Výchozí žádný den
  const [dayTimes, setDayTimes] = useState<Record<number, { startTime: string; endTime: string }>>({});
  const [alternateSubjects, setAlternateSubjects] = useState(false); // Výchozí nestřídat
  const [alternateOrder, setAlternateOrder] = useState<'M_CJ' | 'CJ_M'>('M_CJ');
  const [untilPreset, setUntilPreset] = useState<'prijimacky' | 'skolni_rok' | 'custom' | 'weeks'>('skolni_rok');
  const [customUntilDate, setCustomUntilDate] = useState('2027-04-12');
  const [customWeeks, setCustomWeeks] = useState(8);

  // Při prvním načtení synchronizujeme pending kompenzace a zajistíme pondělní doučování modrého studenta
  useEffect(() => {
    if (currentUser) {
      ensureMondayLessonsForBlueStudent(currentUser.uid);
      // Hodiny k nahrazení se synchronizují přes Firestore (stejné na všech zařízeních)
      return subscribePendingCompensations(currentUser.uid, setPendingCompensations);
    }
  }, [currentUser]);

  // Změny v rozvrhu z Bakalářů ovlivňují konec vyučování (a tím nejdřívější začátek doučování).
  // Pokud jsou data v mezipaměti starší než 30 min, načteme je znovu; po načtení se plánovač překreslí.
  const [, setSuplovaniVersion] = useState(0);
  useEffect(() => {
    const handleSuplovaniChange = () => setSuplovaniVersion(v => v + 1);
    window.addEventListener(SUPLOVANI_CHANGED_EVENT, handleSuplovaniChange);
    window.addEventListener(TIMETABLE_CHANGED_EVENT, handleSuplovaniChange);
    if (scheduleReady && getSuplovaniCacheAgeMinutes() > 30) {
      fetchMultiDaySuplovani().catch(err => console.warn('Načtení změn rozvrhu selhalo:', err));
    }
    return () => {
      window.removeEventListener(SUPLOVANI_CHANGED_EVENT, handleSuplovaniChange);
      window.removeEventListener(TIMETABLE_CHANGED_EVENT, handleSuplovaniChange);
    };
  }, [scheduleReady]);

  // Detekce hodin, které se vrátily po zrušení/nahrazení (chyba synchronizace) nebo jsou zdvojené
  const [showStaleList, setShowStaleList] = useState(false);
  const staleEventCandidates = useMemo(() => {
    const norm = (s?: string) => (s || '').trim().toLowerCase();
    const isComp = (e: CalendarEvent) => (e.description || '').startsWith('Náhradní hodina za');
    const tutoring = events.filter(e => e.category === 'tutoring');
    const result: { ev: CalendarEvent; reason: string }[] = [];
    const flagged = new Set<string>();
    const flag = (ev: CalendarEvent, reason: string) => {
      if (!flagged.has(ev.id)) {
        flagged.add(ev.id);
        result.push({ ev, reason });
      }
    };

    // a) Původní hodina, ke které existuje náhradní hodina ("Náhradní hodina za d. M. yyyy")
    for (const comp of tutoring.filter(isComp)) {
      const student = norm(comp.tutoring?.studentColor);
      for (const orig of tutoring) {
        if (orig.id === comp.id || isComp(orig) || norm(orig.tutoring?.studentColor) !== student) continue;
        const label = `Náhradní hodina za ${format(new Date(orig.date + 'T12:00:00'), 'd. M. yyyy')}`;
        if (comp.description === label) flag(orig, `nahrazeno ${format(new Date(comp.date + 'T12:00:00'), 'd. M.')}`);
      }
    }

    // b) Hodina zrušená s "Nahradit později", která v kalendáři pořád je
    for (const pc of pendingCompensations) {
      for (const orig of tutoring) {
        if (!isComp(orig) && orig.date === pc.originalDate && norm(orig.tutoring?.studentColor) === norm(pc.studentColor)) {
          flag(orig, 'zrušeno, čeká na náhradu');
        }
      }
    }

    // c) Duplicity: stejný student/název, den a čas – ponecháme naposledy upravenou
    const groups = new Map<string, CalendarEvent[]>();
    for (const e of events) {
      const who = e.category === 'tutoring' ? norm(e.tutoring?.studentColor) : norm(e.title);
      const key = `${e.category}|${who}|${e.date}|${e.startTime || ''}`;
      groups.set(key, [...(groups.get(key) || []), e]);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const sorted = [...list].sort((x, y) => (y.updatedAt || y.createdAt || '').localeCompare(x.updatedAt || x.createdAt || ''));
      sorted.slice(1).forEach(e => flag(e, 'duplicita'));
    }

    // d) Automaticky vytvořená pondělní série, která kvůli chybě s časovým pásmem padla na neděli
    for (const e of tutoring) {
      if ((e.recurringSeriesId || '').startsWith('series_blue_monday_') && getDay(new Date(e.date + 'T12:00:00')) === 0) {
        flag(e, 'chybná automatická série (neděle)');
      }
    }

    return result.sort((x, y) => x.ev.date.localeCompare(y.ev.date) || (x.ev.startTime || '').localeCompare(y.ev.startTime || ''));
  }, [events, pendingCompensations]);

  // Úklid: čekající náhrada, za kterou už v kalendáři náhradní hodina je, ze seznamu zmizí
  useEffect(() => {
    if (!currentUser) return;
    const norm = (x?: string) => (x || '').trim().toLowerCase();
    for (const pc of pendingCompensations) {
      const label = `Náhradní hodina za ${format(new Date(pc.originalDate + 'T12:00:00'), 'd. M. yyyy')}`;
      const done = events.some(e => e.category === 'tutoring' && e.description === label
        && norm(e.tutoring?.studentColor) === norm(pc.studentColor));
      if (done) removePendingCompensation(currentUser.uid, pc.id);
    }
  }, [events, pendingCompensations, currentUser]);

  const handleDeleteStaleEvents = async () => {
    if (!window.confirm(`Opravdu smazat ${staleEventCandidates.length} hodin? Smaže se na všech zařízeních.`)) return;
    const toRebalance = new Map<string, { seriesId?: string; studentColor?: string }>();
    for (const { ev } of staleEventCandidates) {
      await deleteCalendarEvent(ev.id);
      if (ev.category === 'tutoring') {
        toRebalance.set(`${ev.recurringSeriesId}|${ev.tutoring?.studentColor}`, {
          seriesId: ev.recurringSeriesId,
          studentColor: ev.tutoring?.studentColor
        });
      }
    }
    // Po odstranění přerovnáme střídání předmětů u dotčených studentů
    if (currentUser) {
      for (const param of toRebalance.values()) {
        await rebalanceTutoringSeries(param, currentUser.uid);
      }
    }
    setShowStaleList(false);
  };

  // Postupné otevírání dialogu zrušení pro hodiny kolidující s blokem "Nemůžu".
  // Jakmile se dialog zavře (zrušeno / nahrazeno / ponecháno), otevře se další hodina ve frontě.
  useEffect(() => {
    if (cancelModalEvent) return;
    if (unavailableQueue.length === 0) {
      if (unavailableQueueTotal > 0) setUnavailableQueueTotal(0);
      return;
    }
    const [nextId, ...rest] = unavailableQueue;
    // Bereme aktuální verzi hodiny (předmět se mohl po přebalancování série změnit)
    const fresh = events.find(ev => ev.id === nextId);
    setUnavailableQueue(rest);
    if (fresh) {
      setShowReschedulePicker(false);
      setSelectedCompensationBlock(null);
      setCancelModalEvent(fresh);
    }
  }, [cancelModalEvent, unavailableQueue, unavailableQueueTotal, events]);

  // Přepnutí cíle doučování: Přijímačkové -> do přijímaček, Průběžné -> do konce roku
  const handleGoalChange = (newGoal: TutoringGoal) => {
    setTutoringGoal(newGoal);
    if (newGoal === 'exam') {
      setUntilPreset('prijimacky');
    } else {
      setUntilPreset('skolni_rok');
    }
  };

  // Reset form to defaults
  const handleOpenNewModal = (defaultDate?: string) => {
    setEditingEvent(null);
    setTitle('Doučování M');
    setDescription('');
    setEventDate(defaultDate || format(currentDate, 'yyyy-MM-dd'));
    setStartTime('16:30');
    setEndTime('17:30');
    setColor('indigo');
    setCategory('tutoring');
    setVisibility('family');
    setParticipants(currentUser ? [currentUser.uid] : []);
    setStudentColor(''); // Žádný předem připravený student
    setTutoringType('company');
    setTutoringPlace('library');
    setTutoringGoal('continuous'); // Výchozí průběžné
    setSubject('M'); // Výchozí matematika
    setCustomSubject('');
    setTutoringStatus('unprepared');
    setPreparedNote('');
    setTargetPreparationNote('');
    setIsRecurring(true); // Výchozí opakování zaškrtnuto
    setSkipHolidays(false);
    setSelectedDays([]); // Žádný předem vybraný den
    setDayTimes({});
    setAlternateSubjects(false); // Výchozí nestřídat
    setAlternateOrder('M_CJ');
    setUntilPreset('skolni_rok'); // U průběžných výchozí do konce školního roku
    setCustomUntilDate('2027-04-12');
    setCollisionWarning(null);
    setIsModalOpen(true);
  };

  // Otevře zobrazení detailu (pouze info + akční tlačítka)
  const handleOpenDetailModal = (ev: CalendarEvent, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (ev.familyOwnerName || !canEdit(ev)) {
      setViewingFamilyEvent(ev);
      return;
    }
    setViewingEvent(ev);
  };

  const handleOpenEditModal = (ev: CalendarEvent, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!canEdit(ev)) return;
    setViewingEvent(null);
    setViewingFamilyEvent(null);
    setEditingEvent(ev);
    setTitle(ev.sharedSource?.title ?? ev.title);
    setDescription(ev.description || '');
    setEventDate(ev.date);
    setStartTime(ev.startTime || '16:30');
    setEndTime(ev.endTime || '17:30');
    setColor(ev.color || 'rose');
    setCategory(ev.category || 'event');
    setVisibility(ev.visibility || 'family');
    setParticipants(ev.participants || [ev.userId]);
    setIsRecurring(false); // Edit single
    setSkipHolidays(!!ev.skipHolidays);
    setCollisionWarning(null);

    if (ev.tutoring) {
      setStudentColor(ev.tutoring.studentColor || 'červená');
      setTutoringType(ev.tutoring.type || 'company');
      setTutoringPlace(ev.tutoring.place || 'library');
      setTutoringGoal(ev.tutoring.goal || 'continuous');
      setTutoringStatus(ev.tutoring.status || 'unprepared');
      setPreparedNote(ev.tutoring.preparedNote || '');
      setTargetPreparationNote(ev.tutoring.targetPreparationNote || '');
      if (['M', 'ČJ'].includes(ev.tutoring.subject)) {
        setSubject(ev.tutoring.subject);
        setCustomSubject('');
      } else {
        setSubject('JINÉ');
        setCustomSubject(ev.tutoring.subject);
      }
    }
    setIsModalOpen(true);
  };

  // Rule: soukromé doučování nemůže být v kanclu
  const handleTypeChange = (newType: TutoringType) => {
    setTutoringType(newType);
    if (newType === 'private' && tutoringPlace === 'office') {
      setTutoringPlace('library');
    }
  };

  const handlePlaceChange = (newPlace: TutoringPlace) => {
    if (newPlace === 'cafe' && !editingEvent && isRecurring) {
      alert('Kavárna je jen nouzovka pro jednu hodinu – opakované doučování tam naplánovat nejde. Vypni opakování, nebo zvol knihovnu či kancl.');
      return;
    }
    if (tutoringType === 'private' && newPlace === 'office') {
      alert('Pravidlo: Soukromá doučování nemohou probíhat v kanclu. Zvolte knihovnu nebo změňte typ na firma.');
      return;
    }
    setTutoringPlace(newPlace);
  };

  const toggleDay = (dayId: number) => {
    if (selectedDays.includes(dayId)) {
      setSelectedDays(selectedDays.filter(d => d !== dayId));
    } else {
      setSelectedDays([...selectedDays, dayId].sort((a, b) => a - b));
      // Pokud den ještě nemá individuální čas, inicializujeme ho výchozím časem
      if (!dayTimes[dayId]) {
        setDayTimes(prev => ({
          ...prev,
          [dayId]: { startTime: startTime || '16:30', endTime: endTime || '17:30' }
        }));
      }
    }
  };

  const updateDayTime = (dayId: number, field: 'startTime' | 'endTime', value: string) => {
    setDayTimes(prev => ({
      ...prev,
      [dayId]: {
        startTime: field === 'startTime' ? value : (prev[dayId]?.startTime || startTime || '16:30'),
        endTime: field === 'endTime' ? value : (prev[dayId]?.endTime || endTime || '17:30')
      }
    }));
  };

  // Vypočte cílové mezní datum
  const getComputedUntilDate = (): Date => {
    const curYear = new Date().getFullYear();
    // Přijímačky: duben
    const prijimackyYear = (new Date().getMonth() > 3) ? curYear + 1 : curYear;
    
    if (untilPreset === 'prijimacky') {
      return new Date(prijimackyYear, 3, 12, 23, 59, 59); // 12. dubna
    }
    if (untilPreset === 'skolni_rok') {
      const skolniRokYear = (new Date().getMonth() > 5) ? curYear + 1 : curYear;
      return new Date(skolniRokYear, 5, 30, 23, 59, 59); // 30. června
    }
    if (untilPreset === 'custom') {
      return new Date(customUntilDate + 'T23:59:59');
    }
    // weeks
    return addWeeks(new Date(eventDate), customWeeks);
  };

  // Dvě vlastní události se nesmí překrývat (události ostatních členů rodiny ano).
  // Bloky „Nemůžu“ se nepočítají – mají vlastní pravidla (doučování v nich být nesmí).
  const findOwnOverlap = (d: string, sTime?: string, eTime?: string): CalendarEvent | undefined => {
    if (!sTime) return undefined;
    const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const newStart = toMin(sTime);
    const newEnd = eTime ? toMin(eTime) : newStart + 60;
    return events.find(ev => {
      if (ev.date !== d || !ev.startTime || ev.id === editingEvent?.id || ev.category === 'unavailable') return false;
      if (!concernsMe(ev)) return false; // akce zadaná jen pro ostatní
      const evStart = toMin(ev.startTime);
      const evEnd = ev.endTime ? toMin(ev.endTime) : evStart + 60;
      return Math.max(newStart, evStart) < Math.min(newEnd, evEnd);
    });
  };

  // Kolize s bloky "Nemůžu" – v takovém čase doučování být nesmí
  const findUnavailableConflict = (d: string, sTime?: string, eTime?: string): CalendarEvent | undefined => {
    const toMinutes = (timeStr: string) => {
      const [h, m] = timeStr.split(':').map(Number);
      return h * 60 + m;
    };
    return events.find(ev => {
      if (ev.date !== d || ev.id === editingEvent?.id) return false;
      // Blokuje: blok "Nemůžu" a aktivity s cestou (klavír) včetně cesty tam a zpět
      const hasTravel = TRAVEL_BUFFERS.some(b => b.pattern.test(ev.title || ''));
      if (ev.category !== 'unavailable' && !hasTravel) return false;
      // Blok "Nemůžu" bez času = nemůžu celý den
      if (!ev.startTime) return ev.category === 'unavailable';
      if (!sTime) return true;
      const newStart = toMinutes(sTime);
      const newEnd = eTime ? toMinutes(eTime) : newStart + 60;
      const { start: evStart, end: evEnd } = getBusyRangeMinutes(ev)!;
      return Math.max(newStart, evStart) < Math.min(newEnd, evEnd);
    });
  };

  // Najde budoucí hodiny doučování v zadaných časech bloku "Nemůžu" a zařadí je
  // postupně (od nejdřívější) do dialogu pro zrušení hodiny
  const queueTutoringConflicts = (ranges: { date: string; sTime?: string; eTime?: string }[]) => {
    const toMinutes = (timeStr: string) => {
      const [h, m] = timeStr.split(':').map(Number);
      return h * 60 + m;
    };
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const hits = events.filter(ev => {
      if (ev.category !== 'tutoring' || ev.date < todayStr) return false;
      return ranges.some(r => {
        if (r.date !== ev.date) return false;
        if (!r.sTime || !ev.startTime) return true;
        const rs = toMinutes(r.sTime);
        const re = r.eTime ? toMinutes(r.eTime) : rs + 60;
        const es = toMinutes(ev.startTime);
        const ee = ev.endTime ? toMinutes(ev.endTime) : es + 60;
        return Math.max(rs, es) < Math.min(re, ee);
      });
    }).sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || '').localeCompare(b.startTime || ''));

    if (hits.length > 0) {
      setUnavailableQueue(hits.map(h => h.id));
      setUnavailableQueueTotal(hits.length);
    }
  };

  // Důrazné připomenutí před uložením doučování do kanclu: nejdřív ověřit, že je tam volno
  const [officeCheck, setOfficeCheck] = useState<{ when: string; resume: () => void } | null>(null);
  const [officeChecked, setOfficeChecked] = useState(false);
  const officeConfirmedRef = useRef(false);
  // Uvolněné časy v kanclu: zrušená / smazaná / přesunutá hodina doučování v kanclu.
  // Náhrada ve stejném čase kancl nepotřebuje znovu ověřovat (byl rezervovaný pro mě).
  const freedKey = `freed_office_slots_${currentUser?.uid || ''}`;
  type FreedSlot = { date: string; start: number; end: number };
  const toMinutesOf = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const readFreed = (): FreedSlot[] => {
    try { return JSON.parse(localStorage.getItem(freedKey) || '[]'); } catch { return []; }
  };
  const recordFreedOffice = (ev?: CalendarEvent | null) => {
    if (!ev || ev.category !== 'tutoring' || ev.tutoring?.place !== 'office' || !ev.startTime) return;
    const start = toMinutesOf(ev.startTime);
    const end = ev.endTime ? toMinutesOf(ev.endTime) : start + 60;
    const today = format(new Date(), 'yyyy-MM-dd');
    const list = readFreed().filter(f => f.date >= today);
    list.push({ date: ev.date, start, end });
    try { localStorage.setItem(freedKey, JSON.stringify(list)); } catch { /* nic */ }
  };
  const isFreedOfficeSlot = (date: string, sTime?: string, eTime?: string) => {
    if (!sTime) return false;
    const s = toMinutesOf(sTime);
    const e = eTime ? toMinutesOf(eTime) : s + 60;
    return readFreed().some(f => f.date === date && s >= f.start && e <= f.end);
  };

  const askOfficeCheck = (when: string, resume: () => void) => {
    setOfficeChecked(false);
    setOfficeCheck({ when, resume });
  };

  // Save Event(s)
  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !title.trim()) return;

    if (category === 'tutoring' && tutoringType === 'private' && tutoringPlace === 'office') {
      alert('Pravidlo: Soukromá doučování nemohou být v kanclu!');
      return;
    }
    if (category === 'tutoring' && tutoringPlace === 'cafe' && !editingEvent && isRecurring) {
      alert('Kavárna je jen nouzovka pro jednu hodinu – opakované doučování tam naplánovat nejde.');
      return;
    }

    // Knihovna musí mít v daný den a čas otevřeno (u úpravy jen při změně místa / data / času)
    if (category === 'tutoring' && tutoringPlace === 'library' && (editingEvent || !isRecurring)) {
      const changed = !editingEvent || editingEvent.tutoring?.place !== 'library' || eventDate !== editingEvent.date
        || startTime !== (editingEvent.startTime || '') || endTime !== (editingEvent.endTime || '');
      const lib = changed ? libraryConflict(eventDate, startTime, endTime, libraryHours) : null;
      if (lib) {
        alert(`${lib.message} Doučování v knihovně v tuhle dobu nejde – zvol jiný čas${tutoringType === 'company' ? ', kancl' : ''} nebo kavárnu.`);
        return;
      }
    }

    // Koho se akce týká (jen v rodině a jen u běžných akcí – doučování a „Nemůžu“ jsou vždy autora)
    const withParticipants = !!userProfile?.familyId && category !== 'tutoring' && category !== 'unavailable';
    const pp = withParticipants ? participants : undefined;
    if (pp && pp.length === 0) {
      alert('Vyber aspoň jednoho člena rodiny, kterého se akce týká.');
      return;
    }
    const forMe = !pp || pp.includes(currentUser.uid);

    // Doučování v kanclu (nové, přesunuté do kanclu nebo v kanclu na jiný čas): nejdřív ověřit volno
    const officeConfirmed = officeConfirmedRef.current;
    officeConfirmedRef.current = false;
    if (category === 'tutoring' && tutoringPlace === 'office' && !officeConfirmed) {
      const placeChanged = !editingEvent || editingEvent.tutoring?.place !== 'office';
      const whenChanged = !!editingEvent && (eventDate !== editingEvent.date || startTime !== (editingEvent.startTime || '') || endTime !== (editingEvent.endTime || ''));
      const freed = (editingEvent || !isRecurring) && isFreedOfficeSlot(eventDate, startTime, endTime);
      if ((placeChanged || whenChanged) && !freed) {
        const when = !editingEvent && isRecurring
          ? `všechny termíny opakování (${startTime}${endTime ? '–' + endTime : ''})`
          : `${format(new Date(eventDate + 'T12:00:00'), 'EEEE d. M.', { locale: cs })}${startTime ? `, ${startTime}${endTime ? '–' + endTime : ''}` : ''}`;
        askOfficeCheck(when, () => {
          officeConfirmedRef.current = true;
          handleSaveEvent({ preventDefault: () => {} } as React.FormEvent);
        });
        return;
      }
    }

    // Jednorázové doučování nesmí zasahovat do bloku "Nemůžu".
    // U úpravy kontrolujeme jen při změně data/času, aby šla upravit poznámka/stav lekce, která už v bloku je.
    const tutoringTimeChanged = editingEvent
      ? (eventDate !== editingEvent.date || startTime !== (editingEvent.startTime || '') || endTime !== (editingEvent.endTime || ''))
      : !isRecurring;
    if (category === 'tutoring' && tutoringTimeChanged) {
      const blocker = findUnavailableConflict(eventDate, startTime, endTime);
      if (blocker) {
        alert(`V tomto čase nemůžete (${blocker.title}${blocker.category !== 'unavailable' ? ' včetně cesty tam a zpět' : ''}${blocker.startTime ? `, ${blocker.startTime}–${blocker.endTime || ''}` : ', celý den'}). Doučování sem nelze naplánovat.`);
        return;
      }
    }

    // Jednorázová událost se nesmí překrývat s jinou vlastní událostí
    // (u úpravy jen při změně data/času, aby šly upravit starší překrývající se události)
    const timeChanged = !editingEvent
      || eventDate !== editingEvent.date || startTime !== (editingEvent.startTime || '') || endTime !== (editingEvent.endTime || '');
    if (category !== 'unavailable' && forMe && (editingEvent || !isRecurring) && timeChanged) {
      const clash = findOwnOverlap(eventDate, startTime, endTime);
      if (clash) {
        alert(`V tomto čase už máte „${clash.title}“ (${clash.startTime}${clash.endTime ? '–' + clash.endTime : ''}). Vaše události se nesmí překrývat – zvolte jiný čas.`);
        return;
      }
    }

    setSaving(true);
    try {
      const finalSubject = subject === 'JINÉ' ? (customSubject.trim() || 'Jiné') : subject;
      const finalColor = category === 'tutoring'
        ? mapColorNameToKey(studentColor)
        : category === 'unavailable' ? 'slate' : color;

      // Práva se mohla změnit, když byl formulář otevřený (akci mezitím někdo převzal nebo smazal)
      if (editingEvent) {
        const live = (editingEvent.sharedSource ? familyEvents : events).find(x => x.id === editingEvent.id);
        if (!live || !canEdit(live)) {
          alert(live ? 'Tuhle akci už upravovat nemůžeš – mají ji na starosti označení členové, kteří ji potvrdili.' : 'Tahle akce už v kalendáři není.');
          setIsModalOpen(false);
          return;
        }
      }

      // AKCE OD JINÉHO ČLENA RODINY (přihlášený ji potvrdil, takže ji smí měnit)
      if (editingEvent?.sharedSource && pp) {
        await updateSharedEvent(editingEvent, {
          title: title.trim(),
          description: description.trim(),
          date: eventDate,
          startTime: startTime || undefined,
          endTime: endTime || undefined,
          color: finalColor,
          category,
          visibility,
          participants: pp
        });
        const added = pp.filter(u => !(editingEvent.participants || []).includes(u));
        if (added.length && userProfile) {
          sendEventNotices(userProfile, added, {
            title: title.trim(), date: eventDate, startTime: startTime || undefined, endTime: endTime || undefined, changed: true,
            eventId: editingEvent.sharedSource.eventId
          }).catch(err => console.warn('Upozornění členům se nepodařilo odeslat:', err));
        }
        setIsModalOpen(false);
        return;
      }

      // EDITACE JEDNÉ EXISTUJÍCÍ UDÁLOSTI
      if (editingEvent) {
        // Kontrola povoleného přechodu stavu dopředu
        if (category === 'tutoring' && editingEvent.tutoring) {
          const originalStatus = editingEvent.tutoring.status || 'unprepared';
          if (tutoringStatus !== originalStatus) {
            const allowedNext = getNextAllowedTutoringStatuses(originalStatus, tutoringType);
            if (!allowedNext.includes(tutoringStatus)) {
              alert(`Nelze změnit stav z "${TUTORING_STATUS_CONFIG[originalStatus]?.label}" na "${TUTORING_STATUS_CONFIG[tutoringStatus]?.label}". Lze přejít pouze o jeden krok dopředu.`);
              setSaving(false);
              return;
            }
          }
        }

        // Validace stavu: před přepnutím na 'prepared' musí být zadáno co je připraveno (min. 3 znaky)
        if (category === 'tutoring' && tutoringStatus === 'prepared') {
          if (!preparedNote.trim() || preparedNote.trim().length < 3) {
            alert('Před přepnutím do stavu "Připraveno" musíte vyplnit, co máte na hodinu připraveno (minimálně 3 znaky).');
            setSaving(false);
            return;
          }
        }

        const tutoringPayload: TutoringDetails | undefined = category === 'tutoring' ? {
          studentColor: studentColor.trim(),
          type: tutoringType,
          place: tutoringPlace,
          goal: tutoringGoal,
          subject: finalSubject,
          sequencePattern: editingEvent.tutoring?.sequencePattern,
          sequenceIndex: editingEvent.tutoring?.sequenceIndex,
          status: tutoringStatus,
          preparedNote: tutoringStatus === 'prepared' ? preparedNote.trim() : (preparedNote.trim() || undefined),
          targetPreparationNote: targetPreparationNote.trim() || undefined
        } : undefined;

        if (editingEvent.tutoring?.place === 'office' && (tutoringPlace !== 'office' || eventDate !== editingEvent.date
          || startTime !== (editingEvent.startTime || '') || endTime !== (editingEvent.endTime || ''))) {
          recordFreedOffice(editingEvent);
        }
        await updateCalendarEvent(editingEvent.id, {
          title: category === 'tutoring' ? `Doučování ${finalSubject} (${studentColor.trim()})` : title.trim(),
          description: description.trim(),
          date: eventDate,
          startTime: startTime || undefined,
          endTime: endTime || undefined,
          color: finalColor,
          category,
          tutoring: tutoringPayload,
          visibility: category === 'tutoring' ? undefined : visibility,
          participants: pp
        });

        // „O prázdninách nikdy“ platí pro celou sérii (termíny o prázdninách pak zruší HolidayPrompts)
        if (editingEvent.recurringSeriesId && category !== 'tutoring' && skipHolidays !== !!editingEvent.skipHolidays) {
          for (const se of events.filter(x => x.recurringSeriesId === editingEvent.recurringSeriesId && !x.familyOwnerName)) {
            await updateCalendarEvent(se.id, { skipHolidays });
          }
        }

        // Nově označeným členům upozornění
        if (pp && userProfile) {
          const before = editingEvent.participants || [editingEvent.userId];
          const added = pp.filter(u => !before.includes(u));
          if (added.length) {
            sendEventNotices(userProfile, added, {
              title: title.trim(), date: eventDate, startTime: startTime || undefined, endTime: endTime || undefined, changed: true, eventId: editingEvent.id
            }).catch(err => console.warn('Upozornění členům se nepodařilo odeslat:', err));
          }
        }

        // Kaskádové přeorganizování navazujících lekcí, pokud šlo o doučování nebo sérii
        if (currentUser) {
          if (editingEvent.recurringSeriesId || category === 'tutoring') {
            await rebalanceTutoringSeries({
              seriesId: editingEvent.recurringSeriesId,
              studentColor: studentColor.trim() || editingEvent.tutoring?.studentColor
            }, currentUser.uid);
          }
        }

        if (category === 'unavailable') {
          queueTutoringConflicts([{ date: eventDate, sTime: startTime, eTime: endTime }]);
        }

        setIsModalOpen(false);
        return;
      }

      // VYTVOŘENÍ OPAKUJÍCÍ SE AKCE (DOUČOVÁNÍ I BĚŽNÉ UDÁLOSTI)
      if (isRecurring) {
        if (selectedDays.length === 0) {
          alert('Při zapnutém opakování vyberte alespoň jeden den v týdnu.');
          setSaving(false);
          return;
        }

        const untilDate = getComputedUntilDate();
        const pattern = category === 'tutoring'
          ? (alternateSubjects 
              ? (alternateOrder === 'CJ_M' ? ['ČJ', 'M'] : ['M', 'ČJ'])
              : [finalSubject])
          : [];

        // Seřadíme vybrané dny chronologicky od data první lekce
        const startDate = new Date(eventDate);
        const dayDates = selectedDays.map(dayNum => {
          const res = new Date(startDate);
          res.setHours(0, 0, 0, 0);
          const currentDay = getDay(res);
          const daysToAdd = (dayNum - currentDay + 7) % 7;
          return addDays(res, daysToAdd);
        }).sort((a, b) => a.getTime() - b.getTime());

        let occurrences: { date: string; subject?: string; sTime?: string; eTime?: string }[] = [];
        let patternIdx = 0;
        let weekOffset = 0;
        const maxWeeks = 40;

        while (weekOffset < maxWeeks) {
          for (const baseDay of dayDates) {
            const curDate = addWeeks(baseDay, weekOffset);
            if (curDate > untilDate) break;
            const curDateStr = format(curDate, 'yyyy-MM-dd');
            const subj = pattern.length > 0 ? pattern[patternIdx % pattern.length] : undefined;
            const dayNum = getDay(curDate);
            const customT = dayTimes[dayNum] || { startTime, endTime };
            occurrences.push({ 
              date: curDateStr, 
              subject: subj,
              sTime: customT.startTime || startTime,
              eTime: customT.endTime || endTime
            });
            patternIdx++;
          }
          if (addWeeks(dayDates[0], weekOffset + 1) > untilDate) break;
          weekOffset++;
        }

        // Prázdniny a státní svátky: u akce se zaškrtnutým „O prázdninách nikdy“ a u doučování,
        // když to má člen o prázdninách „nikdy“, se termíny o prázdninách vůbec nevytvoří
        const holidaySkip = category === 'tutoring' ? userProfile?.tutoringHolidayMode === 'never' : skipHolidays;
        if (holidaySkip) occurrences = occurrences.filter(occ => !blockOf(occ.date, holidayBlocks));

        // Knihovna: termíny, kdy má zavřeno (nebo v ten čas neotevřeno), se nevytvoří
        if (category === 'tutoring' && tutoringPlace === 'library') {
          const closed = occurrences
            .map(occ => ({ occ, lib: libraryConflict(occ.date, occ.sTime, occ.eTime, libraryHours) }))
            .filter(x => x.lib);
          if (closed.length === occurrences.length && closed.length > 0) {
            alert(`${closed[0].lib!.message} Doučování v knihovně v tuhle dobu nejde – zvol jiný čas${tutoringType === 'company' ? ' nebo kancl' : ''}.`);
            setSaving(false);
            return;
          }
          if (closed.length > 0) {
            const proceed = window.confirm(
              `Knihovna má v ${closed.length === 1 ? 'jednom termínu' : `${closed.length} termínech`} zavřeno, ${closed.length === 1 ? 'ten se nevytvoří' : 'ty se nevytvoří'}:\n${closed.slice(0, 4).map(x => x.lib!.message).join('\n')}${closed.length > 4 ? '\na další...' : ''}\n\nPokračovat?`
            );
            if (!proceed) {
              setSaving(false);
              return;
            }
            occurrences = occurrences.filter(occ => !closed.some(x => x.occ === occ));
          }
        }

        // Termíny doučování kolidující s bloky "Nemůžu" vynecháme
        if (category === 'tutoring') {
          const blocked = occurrences.filter(occ => findUnavailableConflict(occ.date, occ.sTime, occ.eTime));
          if (blocked.length > 0) {
            const proceed = window.confirm(
              `${blocked.length} ${blocked.length === 1 ? 'termín koliduje' : 'termínů koliduje'} s blokem „Nemůžu“ nebo s klavírem (včetně cesty) a ${blocked.length === 1 ? 'bude vynechán' : 'budou vynechány'}:\n${blocked.slice(0, 3).map(o => `${o.date} ${o.sTime || ''}`).join('\n')}${blocked.length > 3 ? '\na další...' : ''}\n\nPokračovat?`
            );
            if (!proceed) {
              setSaving(false);
              return;
            }
            occurrences = occurrences.filter(occ => !blocked.includes(occ));
          }
        }

        if (occurrences.length === 0) {
          alert('V zadaném období do vybraného data nebyl nalezen žádný termín.');
          setSaving(false);
          return;
        }

        // Vlastní události se nesmí překrývat (u bloku "Nemůžu" se kolize řeší až po uložení – nabídka zrušení hodin)
        if (category !== 'unavailable') {
          const conflicts: string[] = [];
          for (const occ of occurrences) {
            const clash = findOwnOverlap(occ.date, occ.sTime, occ.eTime);
            if (clash) conflicts.push(`${occ.date} (${clash.title} v ${clash.startTime})`);
          }
          if (conflicts.length > 0) {
            alert(
              `V některých termínech už máte jinou událost a vaše události se nesmí překrývat:\n${conflicts.slice(0, 3).join('\n')}${conflicts.length > 3 ? '\na další...' : ''}\n\nZvolte jiný čas nebo období.`
            );
            setSaving(false);
            return;
          }
        }

        const seriesId = 'series_' + Date.now();
        for (let i = 0; i < occurrences.length; i++) {
          const occ = occurrences[i];
          const cleanTitle = category === 'tutoring'
            ? `Doučování ${occ.subject} (${studentColor.trim()})`
            : title.trim();

          const tutoringPayload: TutoringDetails | undefined = category === 'tutoring' ? {
            studentColor: studentColor.trim(),
            type: tutoringType,
            place: tutoringPlace,
            goal: tutoringGoal,
            subject: occ.subject || finalSubject,
            sequencePattern: pattern,
            sequenceIndex: i,
            status: 'unprepared',
            targetPreparationNote: targetPreparationNote.trim() || undefined
          } : undefined;

          await createCalendarEvent({
            userId: currentUser.uid,
            title: cleanTitle,
            description: description.trim(),
            date: occ.date,
            startTime: occ.sTime || undefined,
            endTime: occ.eTime || undefined,
            color: finalColor,
            category,
            tutoring: tutoringPayload,
            recurringSeriesId: seriesId,
            ...(category !== 'tutoring' && skipHolidays ? { skipHolidays: true } : {}),
            isDone: false,
            ...(category !== 'tutoring' ? { visibility } : {}),
            ...(pp ? { participants: pp } : {})
          });
        }

        if (pp && userProfile && occurrences.length) {
          const first = occurrences[0];
          sendEventNotices(userProfile, pp, {
            title: title.trim(), date: first.date, startTime: first.sTime || undefined, endTime: first.eTime || undefined, recurring: occurrences.length > 1,
            lastDate: occurrences[occurrences.length - 1].date, seriesId
          }).catch(err => console.warn('Upozornění členům se nepodařilo odeslat:', err));
        }

        if (category === 'unavailable') {
          queueTutoringConflicts(occurrences.map(o => ({ date: o.date, sTime: o.sTime, eTime: o.eTime })));
        }
      } else {
        // Jednorázová událost
        let matchedSeriesId: string | undefined = undefined;
        let matchedPattern: string[] | undefined = undefined;

        // Pokud jde o doučování, zkusíme najít existující sérii/vzor pro tohoto studenta
        if (category === 'tutoring' && studentColor.trim()) {
          const normColor = studentColor.trim().toLowerCase();
          const existingSeriesEvent = events.find(e => 
            e.category === 'tutoring' &&
            e.tutoring?.studentColor?.trim().toLowerCase() === normColor &&
            e.recurringSeriesId
          );
          if (existingSeriesEvent) {
            matchedSeriesId = existingSeriesEvent.recurringSeriesId;
            matchedPattern = existingSeriesEvent.tutoring?.sequencePattern;
          }
        }

        const tutoringPayload: TutoringDetails | undefined = category === 'tutoring' ? {
          studentColor: studentColor.trim(),
          type: tutoringType,
          place: tutoringPlace,
          goal: tutoringGoal,
          subject: finalSubject,
          sequencePattern: matchedPattern,
          status: 'unprepared',
          targetPreparationNote: targetPreparationNote.trim() || undefined
        } : undefined;

        const newEventId = await createCalendarEvent({
          userId: currentUser.uid,
          title: category === 'tutoring' ? `Doučování ${finalSubject} (${studentColor.trim()})` : title.trim(),
          description: description.trim(),
          date: eventDate,
          startTime: startTime || undefined,
          endTime: endTime || undefined,
          color: finalColor,
          category,
          tutoring: tutoringPayload,
          recurringSeriesId: matchedSeriesId,
          isDone: false,
          ...(category !== 'tutoring' ? { visibility } : {}),
          ...(pp ? { participants: pp } : {})
        });

        if (pp && userProfile) {
          sendEventNotices(userProfile, pp, {
            title: title.trim(), date: eventDate, startTime: startTime || undefined, endTime: endTime || undefined, eventId: newEventId
          }).catch(err => console.warn('Upozornění členům se nepodařilo odeslat:', err));
        }

        // Pokud jsme přidali jednorázové doučování pro studenta se střídáním, přeorganizujeme celou sérii
        if (category === 'tutoring' && studentColor.trim()) {
          await rebalanceTutoringSeries({
            seriesId: matchedSeriesId,
            studentColor: studentColor.trim()
          }, currentUser.uid);
        }

        if (category === 'unavailable') {
          queueTutoringConflicts([{ date: eventDate, sTime: startTime, eTime: endTime }]);
        }
      }

      setIsModalOpen(false);
    } catch (err) {
      console.error(err);
      alert(editingEvent?.sharedSource && err instanceof Error ? `Uložení se nepodařilo: ${err.message}` : 'Chyba při ukládání záznamu.');
    } finally {
      setSaving(false);
    }
  };

  // Nalezení volných časových bloků v aktuálním a příštím týdnu pro nahrazení hodiny
  // Pravidla:
  // 1. Zobrazení celých souvislých volných bloků (délka >= 60 minut).
  // 2. Začátek nejdříve podle konce vyučování daný den:
  //    - Konec v 16:10 -> nejdřív 16:30
  //    - Konec v 15:20 -> nejdřív 15:30
  //    - Konec v 14:30 -> nejdřív 14:45
  //    - Jinak (dřívější konec / víkend) -> nejdřív 14:00
  // 3. Horní limit konce bloku:
  //    - Soukromé doučování: knihovna zavírá v 18:00, soukromé nesmí do kanclu -> konec nejpozději 18:00.
  //    - Firemní doučování: může končit nejpozději v 19:00 (pokud končí po 18:00, musí být v kanclu).
  // 4. Student v daný den nesmí mít jinou lekci.
  // 5. Blok nesmí být v minulosti.
  const findAvailableBlocksForCompensation = (
    studentColorName: string, 
    tutType: TutoringType = 'company'
  ): {
    date: string;
    startTime: string;
    endTime: string;
    startMin: number;
    endMin: number;
    label: string;
    dayLabel: string;
    allowedPlaces: ('library' | 'office')[];
  }[] => {
    const blocks: {
      date: string;
      startTime: string;
      endTime: string;
      startMin: number;
      endMin: number;
      label: string;
      dayLabel: string;
      allowedPlaces: ('library' | 'office')[];
    }[] = [];

    const now = new Date();
    const currentWeekMon = startOfWeek(now, { weekStartsOn: 1 });
    const nextWeekSun = endOfWeek(addWeeks(currentWeekMon, 1), { weekStartsOn: 1 });
    const allDays = eachDayOfInterval({ start: currentWeekMon, end: nextWeekSun });

    const normStudent = studentColorName.trim().toLowerCase();

    const toMinutes = (timeStr: string) => {
      const [h, m] = timeStr.split(':').map(Number);
      return h * 60 + m;
    };

    const toTimeStr = (totalMinutes: number) => {
      const h = Math.floor(totalMinutes / 60);
      const m = totalMinutes % 60;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    };

    // Maximální možný konec podle typu doučování:
    // soukromé: 18:00 (knihovna zavírá), firemní: 19:00
    const defaultHardEndMinute = tutType === 'private' ? 18 * 60 : 19 * 60;
    const todayStr = format(now, 'yyyy-MM-dd');

    for (const d of allDays) {
      const dStr = format(d, 'yyyy-MM-dd');

      // Pravidlo: Dny z minulosti (dny, co už byly) nenabízet k nahrazování
      if (dStr < todayStr) continue;

      const dayOfWeek = getDay(d); // 0 = Ne, 1 = Po, ..., 6 = So

      // Pravidlo: V neděli se nedoučuje
      if (dayOfWeek === 0) continue;

      // Podmínka: Daný student ten den ještě ŽÁDNOU hodinu nemá
      const studentHasLessonThisDay = events.some(e => 
        e.date === dStr &&
        e.category === 'tutoring' &&
        e.tutoring?.studentColor?.trim().toLowerCase() === normStudent
      );
      if (studentHasLessonThisDay) continue;

      // Celodenní blok "Nemůžu" (bez času) -> tento den nic nenabízet.
      // Časové bloky "Nemůžu" se níže započítají jako obsazený čas.
      const wholeDayUnavailable = events.some(e =>
        e.date === dStr && e.category === 'unavailable' && !e.startTime
      );
      if (wholeDayUnavailable) continue;

      let dayEarliestStartMin: number;
      let hardEndMinute: number;

      // Pravidlo: V sobotu je jediný možný blok 8:00 - 10:00
      if (dayOfWeek === 6) {
        dayEarliestStartMin = 8 * 60; // 08:00
        hardEndMinute = 10 * 60;      // 10:00
      } else {
        // Všední dny: začátek podle konce vyučování
        const schoolEnd = scheduleReady ? getSchoolDayEndDetails(d) : null;
        dayEarliestStartMin = 14 * 60; // výchozí 14:00
        hardEndMinute = defaultHardEndMinute;

        if (schoolEnd) {
          if (schoolEnd.endTime >= '16:10') {
            dayEarliestStartMin = 16 * 60 + 30; // 16:30
          } else if (schoolEnd.endTime >= '15:20') {
            dayEarliestStartMin = 15 * 60 + 30; // 15:30
          } else if (schoolEnd.endTime >= '14:30') {
            dayEarliestStartMin = 14 * 60 + 45; // 14:45
          } else {
            dayEarliestStartMin = 14 * 60; // 14:00
          }
        }
      }

      // Pokud je den dnešní, kontrolujeme aktuální čas (začátek nemůže být v minulosti)
      if (isSameDay(d, now)) {
        const nowMinutes = now.getHours() * 60 + now.getMinutes();
        if (nowMinutes > dayEarliestStartMin) {
          // Zaokrouhlíme nahoru na nejbližších 15 minut
          dayEarliestStartMin = Math.ceil(nowMinutes / 15) * 15;
        }
      }

      // Knihovna: soukromé doučování jen v otevírací době (jinde nesmí), firemní může do kanclu
      const libOpen = libraryIntervalsFor(dStr, libraryHours);
      const libraryFits = (start: number) => libOpen.some(i => start >= i.open && start + 60 <= i.close);
      if (tutType === 'private') {
        if (libOpen.length === 0) continue;
        dayEarliestStartMin = Math.max(dayEarliestStartMin, Math.min(...libOpen.map(i => i.open)));
        hardEndMinute = Math.min(hardEndMinute, Math.max(...libOpen.map(i => i.close)));
      }

      // Pokud nejčasnější možný začátek + 60 min přesahuje hardEnd, v tento den už nelze nic stihnout
      if (dayEarliestStartMin + 60 > hardEndMinute) continue;

      // Najdeme všechny existující události pro daný den s časem a seřadíme je
      const dayBusyIntervals: { start: number; end: number }[] = events
        .filter(e => e.date === dStr && !!e.startTime && e.id !== cancelModalEvent?.id)
        // včetně cesty tam/zpět u aktivit jako klavír
        .map(e => getBusyRangeMinutes(e)!)
        .filter(int => int.end > dayEarliestStartMin && int.start < hardEndMinute)
        .sort((a, b) => a.start - b.start);

      // Sloučíme případné překrývající se busy intervaly
      const mergedBusy: { start: number; end: number }[] = [];
      for (const cur of dayBusyIntervals) {
        if (mergedBusy.length === 0) {
          mergedBusy.push({ ...cur });
        } else {
          const last = mergedBusy[mergedBusy.length - 1];
          if (cur.start <= last.end) {
            last.end = Math.max(last.end, cur.end);
          } else {
            mergedBusy.push({ ...cur });
          }
        }
      }

      // Hledáme volné intervaly mezi dayEarliestStartMin a hardEndMinute
      let pointer = dayEarliestStartMin;
      for (const busy of mergedBusy) {
        if (busy.start > pointer) {
          const freeStart = pointer;
          const freeEnd = Math.min(busy.start, hardEndMinute);
          if (freeEnd - freeStart >= 60) {
            // Určíme povolená místa pro tento blok
            const places: ('library' | 'office')[] = [];
            if (tutType === 'company') {
              places.push('office');
              if (libraryFits(freeStart)) {
                places.push('library');
              }
            } else {
              // Soukromé může být jen v knihovně
              places.push('library');
            }

            const dayName = format(d, 'EEEE d. M.', { locale: cs });
            blocks.push({
              date: dStr,
              startTime: toTimeStr(freeStart),
              endTime: toTimeStr(freeEnd),
              startMin: freeStart,
              endMin: freeEnd,
              dayLabel: dayName,
              label: `${dayName}: ${toTimeStr(freeStart)} – ${toTimeStr(freeEnd)} (${Math.round((freeEnd - freeStart) / 60 * 10) / 10} h volno)`,
              allowedPlaces: places
            });
          }
        }
        pointer = Math.max(pointer, busy.end);
      }

      // Zbývající volný čas do hardEndMinute
      if (pointer < hardEndMinute) {
        const freeStart = pointer;
        const freeEnd = hardEndMinute;
        if (freeEnd - freeStart >= 60) {
          const places: ('library' | 'office')[] = [];
          if (tutType === 'company') {
            places.push('office');
            if (libraryFits(freeStart)) {
              places.push('library');
            }
          } else {
            places.push('library');
          }

          const dayName = format(d, 'EEEE d. M.', { locale: cs });
          blocks.push({
            date: dStr,
            startTime: toTimeStr(freeStart),
            endTime: toTimeStr(freeEnd),
            startMin: freeStart,
            endMin: freeEnd,
            dayLabel: dayName,
            label: `${dayName}: ${toTimeStr(freeStart)} – ${toTimeStr(freeEnd)} (${Math.round((freeEnd - freeStart) / 60 * 10) / 10} h volno)`,
            allowedPlaces: places
          });
        }
      }
    }

    return blocks;
  };

  // Akce 1: Zrušit hodinu bez náhrady (nenahrazovat)
  const handleCancelWithoutCompensation = async (ev: CalendarEvent) => {
    if (!currentUser) return;
    try {
      recordFreedOffice(ev);
      await deleteCalendarEvent(ev.id);
      if (ev.recurringSeriesId || ev.category === 'tutoring') {
        await rebalanceTutoringSeries({
          seriesId: ev.recurringSeriesId,
          studentColor: ev.tutoring?.studentColor
        }, currentUser.uid);
      }
      setCancelModalEvent(null);
      setViewingEvent(null);
      setShowReschedulePicker(false);
    } catch (err) {
      console.error(err);
      alert('Chyba při rušení hodiny.');
    }
  };

  // Akce 2: Zrušit hodinu a nahradit ji později (uložit do pending_compensations)
  const handleCancelAndPostponeCompensation = async (ev: CalendarEvent) => {
    if (!currentUser || !ev.tutoring) return;
    try {
      // Uložíme informaci o chybějící hodině
      addPendingCompensation({
        userId: currentUser.uid,
        studentColor: ev.tutoring.studentColor,
        originalDate: ev.date,
        originalSubject: ev.tutoring.subject,
        type: ev.tutoring.type,
        place: ev.tutoring.place,
        goal: ev.tutoring.goal,
        sequencePattern: ev.tutoring.sequencePattern,
        recurringSeriesId: ev.recurringSeriesId
      });

      // Smažeme zrušenou lekci z kalendáře a přebalancujeme
      recordFreedOffice(ev);
      await deleteCalendarEvent(ev.id);
      if (ev.recurringSeriesId || ev.category === 'tutoring') {
        await rebalanceTutoringSeries({
          seriesId: ev.recurringSeriesId,
          studentColor: ev.tutoring?.studentColor
        }, currentUser.uid);
      }

      setCancelModalEvent(null);
      setViewingEvent(null);
      setShowReschedulePicker(false);
      alert(`Hodina pro studenta ${ev.tutoring.studentColor} byla zrušena a uložena jako "Chybějící hodina k nahrazení". Můžete ji kdykoliv nahradit.`);
    } catch (err) {
      console.error(err);
      alert('Chyba při rušení hodiny.');
    }
  };

  // Akce 3: Zrušit hodinu a rovnou vybrat náhradní termín
  const handleScheduleCompensation = async (
    ev: CalendarEvent, 
    targetDate: string, 
    sTime: string, 
    eTime: string, 
    chosenPlace?: TutoringPlace, 
    compIdToRemove?: string,
    officeConfirmed = false
  ) => {
    if (!currentUser || !ev.tutoring) return;

    const tut = ev.tutoring;
    const finalPlace = chosenPlace || tut.place || 'library';

    // Knihovna musí mít v ten den a čas otevřeno
    const libProblem = finalPlace === 'library' ? libraryConflict(targetDate, sTime, eTime, libraryHours) : null;
    if (libProblem) {
      alert(`${libProblem.message} Hodinu tam naplánovat nejde${tut.type === 'company' ? ' – zvol kancl nebo jiný čas' : ' – zvol jiný čas'}.`);
      return;
    }

    // Upozornění před uložením jakékoliv náhradní hodiny v kanclu
    if (finalPlace === 'office' && !officeConfirmed && !isFreedOfficeSlot(targetDate, sTime, eTime)) {
      askOfficeCheck(
        `${format(new Date(targetDate + 'T12:00:00'), 'EEEE d. M.', { locale: cs })}, ${sTime}–${eTime}`,
        () => handleScheduleCompensation(ev, targetDate, sTime, eTime, chosenPlace, compIdToRemove, true)
      );
      return;
    }

    try {
      const finalColor = mapColorNameToKey(tut.studentColor);

      // Pokud byla lekce v kalendáři a teprve ji rušíme, smažeme původní
      if (events.some(e => e.id === ev.id)) {
        recordFreedOffice(ev);
        await deleteCalendarEvent(ev.id);
      }

      // Pokud to byla již uložená chybějící hodina, smažeme ji ze seznamu k nahrazení
      if (compIdToRemove) {
        removePendingCompensation(currentUser.uid, compIdToRemove);
      }

      // Vytvoříme novou jednorázovou náhradní hodinu
      await createCalendarEvent({
        userId: currentUser.uid,
        title: `Doučování ${tut.subject} (${tut.studentColor})`,
        description: `Náhradní hodina za ${format(new Date(ev.date + 'T12:00:00'), 'd. M. yyyy')}`,
        date: targetDate,
        startTime: sTime,
        endTime: eTime,
        color: finalColor,
        category: 'tutoring',
        tutoring: {
          studentColor: tut.studentColor,
          type: tut.type,
          place: finalPlace,
          goal: tut.goal,
          subject: tut.subject,
          sequencePattern: tut.sequencePattern,
          status: 'unprepared'
        },
        recurringSeriesId: ev.recurringSeriesId,
        isDone: false
      });

      // Přebalancujeme celou sérii studenta, aby předměty perfektně seděly
      await rebalanceTutoringSeries({
        seriesId: ev.recurringSeriesId,
        studentColor: tut.studentColor
      }, currentUser.uid);

      setCancelModalEvent(null);
      setViewingEvent(null);
      setShowReschedulePicker(false);
      setSelectedCompensationBlock(null);
      alert(`Náhradní hodina pro studenta ${tut.studentColor} byla úspěšně naplánována na ${format(new Date(targetDate + 'T12:00:00'), 'd. M. yyyy')} v ${sTime} (${TUTORING_PLACE_LABEL[finalPlace]})!`);
    } catch (err) {
      console.error(err);
      alert('Chyba při plánování náhrady.');
    }
  };

  const handleDeleteEvent = async (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const target = [...events, ...familyEvents].find(x => x.id === id);
    if (!target || !canEdit(target)) return;
    if (!window.confirm(target.sharedSource ? 'Opravdu smazat tuto akci? Zmizí všem, kterých se týká.' : 'Opravdu chcete smazat tuto událost?')) return;
    if (target.sharedSource) {
      try {
        await deleteSharedEvents([target]);
        setViewingFamilyEvent(null);
        if (editingEvent?.id === id) setIsModalOpen(false);
      } catch (err) {
        console.error(err);
        alert('Smazání se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));
      }
      return;
    }
    try {
      const evToDelete = events.find(e => e.id === id);
      recordFreedOffice(evToDelete);
      await deleteCalendarEvent(id);
      
      // Kaskádové přeorganizování zbylých lekcí v sérii / studenta
      if (currentUser && evToDelete) {
        if (evToDelete.recurringSeriesId || evToDelete.category === 'tutoring') {
          await rebalanceTutoringSeries({
            seriesId: evToDelete.recurringSeriesId,
            studentColor: evToDelete.tutoring?.studentColor
          }, currentUser.uid);
        }
      }

      if (isModalOpen && editingEvent?.id === id) {
        setIsModalOpen(false);
      }
    } catch (err) {
      console.error(err);
      alert('Chyba při mazání.');
    }
  };

  // Hromadné zrušení opakované události (ne doučování): smaže tento a všechny další termíny série,
  // starší termíny zůstanou
  const handleCancelSeries = async (ev: CalendarEvent) => {
    if (!ev.recurringSeriesId) return;
    const toDelete = (ev.sharedSource ? familyEvents : events)
      .filter(e => e.recurringSeriesId === ev.recurringSeriesId && e.date >= ev.date && canEdit(e));
    if (toDelete.length === 0) return;
    const from = format(new Date(ev.date + 'T12:00:00'), 'd. M. yyyy');
    if (!window.confirm(`Zrušit opakovanou událost „${ev.sharedSource?.title ?? ev.title}“ od ${from} dál?\n\nSmaže se ${toDelete.length} ${toDelete.length === 1 ? 'termín' : toDelete.length < 5 ? 'termíny' : 'termínů'}, starší termíny zůstanou.`)) return;
    try {
      if (ev.sharedSource) await deleteSharedEvents(toDelete);
      else for (const e of toDelete) await deleteCalendarEvent(e.id);
      setViewingEvent(null);
      setViewingFamilyEvent(null);
    } catch (err) {
      console.error(err);
      alert('Při rušení série nastala chyba – některé termíny možná zůstaly.');
    }
  };

  // Rychlá změna stavu doučování přímo z kalendáře nebo detailu
  const handleQuickStatusChange = async (ev: CalendarEvent, targetStatus: TutoringStatus, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!ev.tutoring) return;

    const currentSt = ev.tutoring.status || 'unprepared';
    const allowedNext = getNextAllowedTutoringStatuses(currentSt, ev.tutoring.type);
    if (!allowedNext.includes(targetStatus)) {
      alert(`Nelze přejít ze stavu "${TUTORING_STATUS_CONFIG[currentSt]?.label}" do stavu "${TUTORING_STATUS_CONFIG[targetStatus]?.label}". Lze přejít pouze o jeden krok dopředu.`);
      return;
    }

    // Pokud se přepíná na 'prepared', je potřeba zadat, co je připraveno (min. 3 znaky)
    if (targetStatus === 'prepared') {
      const currentNote = ev.tutoring.preparedNote || '';
      const promptText = window.prompt(
        'Co máte na hodinu připraveno? (povinné, min. 3 znaky):',
        currentNote || ev.tutoring.targetPreparationNote || ''
      );
      if (promptText === null) return; // Uživatel zrušil prompt
      if (promptText.trim().length < 3) {
        alert('Stav nelze změnit na "Připraveno" bez vyplnění přípravy (minimálně 3 znaky).');
        return;
      }
      await updateCalendarEvent(ev.id, {
        tutoring: {
          ...ev.tutoring,
          status: 'prepared',
          preparedNote: promptText.trim()
        }
      });
      return;
    }

    await updateCalendarEvent(ev.id, {
      tutoring: {
        ...ev.tutoring,
        status: targetStatus
      }
    });
  };

  const handleToggleDone = async (ev: CalendarEvent, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canEdit(ev)) return;
    try {
      if (ev.sharedSource) {
        await updateSharedEvent(ev, { isDone: !ev.isDone });
        return;
      }
      await updateCalendarEvent(ev.id, { isDone: !ev.isDone });
    } catch (err) {
      console.error(err);
    }
  };

  // Navigations
  const handlePrev = () => {
    if (viewMode === 'month') setCurrentDate(subMonths(currentDate, 1));
    else if (viewMode === 'week') setCurrentDate(subWeeks(currentDate, 1));
    else setCurrentDate(subDays(currentDate, 1));
  };

  const handleNext = () => {
    if (viewMode === 'month') setCurrentDate(addMonths(currentDate, 1));
    else if (viewMode === 'week') setCurrentDate(addWeeks(currentDate, 1));
    else setCurrentDate(addDays(currentDate, 1));
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  // Calendar intervals
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const calendarStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const calendarEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const monthDays = useMemo(() => eachDayOfInterval({ start: calendarStart, end: calendarEnd }), [calendarStart, calendarEnd]);

  const weekStart = startOfWeek(currentDate, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(currentDate, { weekStartsOn: 1 });
  const weekDays = useMemo(() => eachDayOfInterval({ start: weekStart, end: weekEnd }), [weekStart, weekEnd]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    // „Jen moje“ = co se mě týká: vlastní akce (kromě zadaných jen pro ostatní) + akce, kam mě někdo označil
    const mineFamily = familyEvents.filter(ev => ev.participants?.includes(currentUser?.uid || ''));
    [...(onlyMine ? events.filter(concernsMe) : events), ...(onlyMine ? mineFamily : familyEvents)].forEach((ev) => {
      const arr = map.get(ev.date) || [];
      arr.push(ev);
      map.set(ev.date, arr);
    });
    map.forEach((list) => {
      list.sort((a, b) => {
        if (!a.startTime && !b.startTime) return 0;
        if (!a.startTime) return 1;
        if (!b.startTime) return -1;
        return a.startTime.localeCompare(b.startTime);
      });
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, familyEvents, onlyMine, currentUser?.uid]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, { task: Task; project?: Project }[]>();
    if (!showProjectTasks) return map;

    projectTasks.forEach((task) => {
      if (task.deadline) {
        const arr = map.get(task.deadline) || [];
        const project = projects.find((p) => p.id === task.projectId);
        arr.push({ task, project });
        map.set(task.deadline, arr);
      }
    });
    return map;
  }, [projectTasks, projects, showProjectTasks]);

  const selectedDayFormatted = format(currentDate, 'yyyy-MM-dd');
  const dayEvents = eventsByDate.get(selectedDayFormatted) || [];
  const dayTasks = tasksByDate.get(selectedDayFormatted) || [];

  return (
    <div className="w-full flex-1 flex flex-col">
      {/* Podzáložky v záložce Kalendář & Plánovač: 1. Škola, 2. Plánovač & Doučování, 3. Souhrny */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between">
          <div className={`grid ${showSchoolTab ? 'grid-cols-3' : 'grid-cols-2'} sm:flex items-center gap-1 sm:gap-1.5 bg-slate-100 p-1 rounded-xl w-full sm:w-auto`}>
            {([
              { key: 'school', icon: <BookOpen className="w-3.5 h-3.5 text-indigo-600 shrink-0" />, long: '1. Škola (Rozvrh)', short: 'Škola' },
              { key: 'planner', icon: <CalendarIcon className="w-3.5 h-3.5 text-indigo-600 shrink-0" />, long: '2. Plánovač & Doučování', short: 'Plánovač' },
              { key: 'summaries', icon: <ListChecks className="w-3.5 h-3.5 text-indigo-600 shrink-0" />, long: '3. Souhrny', short: 'Souhrny' },
            ] as const).filter(tab => showSchoolTab || tab.key !== 'school').map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setPlannerSubTab(tab.key)}
                className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-3.5 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer min-w-0 ${
                  plannerSubTab === tab.key
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.icon}
                <span className="hidden sm:inline">{tab.long}</span>
                <span className="sm:hidden truncate">{tab.short}</span>
              </button>
            ))}
          </div>

          <div className="hidden md:block text-xs font-semibold text-slate-400">
            {plannerSubTab === 'school' ? (userProfile?.familyId ? 'Rozvrhy rodiny • Bakaláři' : userProfile?.schoolClass === null ? 'Zvolte třídu' : `Třída ${userProfile?.schoolClass?.name || '8.A'} • Bakaláři`) : plannerSubTab === 'planner' ? 'Kalendář aktivit a doučování' : 'Ranní, hlavní a odpolední souhrn'}
          </div>
        </div>
      </div>

      {plannerSubTab === 'school' ? (
        <SchoolTimetable />
      ) : plannerSubTab === 'summaries' ? (
        <DailySummaries />
      ) : (
        <div className="max-w-7xl mx-auto w-full p-4 sm:p-6 space-y-6">
      {/* Top Banner & Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 text-white flex items-center justify-center font-bold shadow-xs">
              <GraduationCap className="w-5 h-5" />
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Plánovač doučování & Osobní kalendář
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Plánuj lekce doučování pro studenty (i dvakrát týdně se střídáním ČJ a M), deadliny i osobní aktivity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setShowProjectTasks(!showProjectTasks)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              showProjectTasks 
                ? 'bg-indigo-50 border-indigo-200 text-indigo-700' 
                : 'bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-700'
            }`}
            title="Zobrazit či skrýt deadliny z týmových projektů"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Deadliny projektů {showProjectTasks ? 'zapnuty' : 'vypnuty'}</span>
          </button>

          <button
            onClick={() => handleOpenNewModal()}
            className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold rounded-xl shadow-md transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>+ Naplánovat doučování / událost</span>
          </button>
        </div>
      </div>

      {/* ÚKLID: hodiny, které už byly zrušené/nahrazené, ale vrátily se (chyba synchronizace) */}
      {staleEventCandidates.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 shadow-sm space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="text-rose-900 text-sm">
              <div className="font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                Nalezeno {staleEventCandidates.length} pravděpodobně zrušených nebo zdvojených hodin
              </div>
              <p className="text-xs text-rose-800/80 mt-1">
                Jde o hodiny, které už byly nahrazené (existuje k nim náhradní hodina), zrušené s náhradou později, nebo duplicity.
              </p>
            </div>
            <button
              onClick={() => setShowStaleList(v => !v)}
              className="shrink-0 px-3 py-1.5 text-xs font-bold text-rose-700 bg-white border border-rose-200 rounded-xl hover:bg-rose-100 transition cursor-pointer"
            >
              {showStaleList ? 'Skrýt' : 'Zobrazit'}
            </button>
          </div>
          {showStaleList && (
            <div className="space-y-2">
              <ul className="space-y-1 max-h-60 overflow-y-auto">
                {staleEventCandidates.map(({ ev, reason }) => (
                  <li key={ev.id} className="text-xs bg-white border border-rose-100 rounded-xl px-3 py-1.5 flex flex-wrap gap-x-2">
                    <strong>{format(new Date(ev.date + 'T12:00:00'), 'EEEE d. M.', { locale: cs })}</strong>
                    <span>{ev.startTime}–{ev.endTime}</span>
                    <span className="font-semibold">{ev.title}</span>
                    <span className="text-rose-700/80">({reason})</span>
                  </li>
                ))}
              </ul>
              <button
                onClick={handleDeleteStaleEvents}
                className="w-full px-3 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition cursor-pointer"
              >
                Smazat těchto {staleEventCandidates.length} hodin
              </button>
            </div>
          )}
        </div>
      )}

      {/* LIŠTA CHYBĚJÍCÍCH HODIN K NAHRAZENÍ (pokud uživatel zvolil Nahradit později) */}
      {pendingCompensations.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 shadow-sm space-y-2.5 animate-in fade-in duration-200">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
              <Clock className="w-4 h-4 text-amber-600" />
              <span>Chybějící hodiny k nahrazení ({pendingCompensations.length}):</span>
            </div>
            <span className="text-xs text-amber-700 font-semibold">
              Hodiny zrušené s volbou „Nahradit později“
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {pendingCompensations.map((comp) => {
              const fakeEvent: CalendarEvent = {
                id: comp.id,
                userId: comp.userId,
                title: `Doučování ${comp.originalSubject} (${comp.studentColor})`,
                date: comp.originalDate,
                startTime: '16:30',
                endTime: '17:30',
                color: mapColorNameToKey(comp.studentColor),
                category: 'tutoring',
                tutoring: {
                  studentColor: comp.studentColor,
                  type: comp.type,
                  place: comp.place,
                  goal: comp.goal,
                  subject: comp.originalSubject,
                  sequencePattern: comp.sequencePattern,
                  status: 'unprepared'
                },
                recurringSeriesId: comp.recurringSeriesId,
                createdAt: comp.cancelledAt
              };

              return (
                <div
                  key={comp.id}
                  className="bg-white p-3 rounded-xl border border-amber-200/80 shadow-xs flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-800 flex items-center gap-1.5">
                      <GraduationCap className="w-3.5 h-3.5 text-indigo-600" />
                      <span>{comp.originalSubject} • {comp.studentColor}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Zrušeno z termínu {format(new Date(comp.originalDate + 'T12:00:00'), 'd. M. yyyy')}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (currentUser && window.confirm(`Odebrat hodinu z ${format(new Date(comp.originalDate + 'T12:00:00'), 'd. M. yyyy')} (${comp.studentColor}) ze seznamu k nahrazení? Použij, když už je nahrazená.`)) {
                        removePendingCompensation(currentUser.uid, comp.id);
                      }
                    }}
                    className="px-2 py-1.5 border border-amber-300 text-amber-800 hover:bg-amber-100 font-bold rounded-lg text-xs transition cursor-pointer"
                    title="Už je nahrazená – odebrat ze seznamu"
                  >
                    Už nahrazeno
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCancelModalEvent(fakeEvent);
                      setShowReschedulePicker(true);
                    }}
                    className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs transition cursor-pointer shadow-xs shrink-0 flex items-center gap-1"
                  >
                    <span>Nahradit</span>
                    <span>➔</span>
                  </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Calendar Controls (Month/Week/Day + Prev/Next/Today) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white px-5 py-3 rounded-2xl border border-slate-200/80 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            <button
              onClick={handlePrev}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
              title="Předchozí"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              onClick={handleNext}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
              title="Následující"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          <button
            onClick={handleToday}
            className="px-3 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer"
          >
            Dnes
          </button>

          {userProfile?.familyId && (
            <button
              onClick={toggleOnlyMine}
              className={`flex items-center gap-1 px-3 py-1 text-xs font-semibold rounded-lg transition cursor-pointer ${
                onlyMine ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
              }`}
              title={onlyMine ? 'Zobrazit i události ostatních členů rodiny' : 'Skrýt události ostatních členů rodiny'}
            >
              <Users className="w-3.5 h-3.5" />
              {onlyMine ? 'Jen moje' : 'Zobrazit jen moje'}
            </button>
          )}

          <h2 className="text-base sm:text-lg font-bold text-slate-800 capitalize ml-1">
            {viewMode === 'month' && format(currentDate, 'LLLL yyyy', { locale: cs })}
            {viewMode === 'week' && `Týden ${format(weekStart, 'd. M.', { locale: cs })} – ${format(weekEnd, 'd. M. yyyy', { locale: cs })}`}
            {viewMode === 'day' && format(currentDate, 'EEEE, d. MMMM yyyy', { locale: cs })}
          </h2>
        </div>

        {/* View Switcher */}
        <div className="flex items-center bg-slate-100 p-1 rounded-xl self-start sm:self-auto">
          <button
            onClick={() => setViewMode('month')}
            className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer ${
              viewMode === 'month' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Měsíc
          </button>
          <button
            onClick={() => setViewMode('week')}
            className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer ${
              viewMode === 'week' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Týden
          </button>
          <button
            onClick={() => setViewMode('day')}
            className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer ${
              viewMode === 'day' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Den
          </button>
        </div>
      </div>

      {/* MONTH VIEW */}
      {viewMode === 'month' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-slate-600 text-xs font-bold uppercase tracking-wider py-2.5 text-center">
            <span>Po</span>
            <span>Út</span>
            <span>St</span>
            <span>Čt</span>
            <span>Pá</span>
            <span className="text-rose-600">So</span>
            <span className="text-rose-600">Ne</span>
          </div>

          <div className="grid grid-cols-7 auto-rows-fr divide-x divide-y divide-slate-100">
            {monthDays.map((day) => {
              const dateStr = format(day, 'yyyy-MM-dd');
              const isCurrentMonth = isSameMonth(day, currentDate);
              const isTodayDate = isSameDay(day, new Date());
              const dayEvs = eventsByDate.get(dateStr) || [];
              const dayTasksList = tasksByDate.get(dateStr) || [];
              const holidayLabels = holidayLabelsOf(dateStr);

              return (
                <div
                  key={dateStr}
                  onClick={() => {
                    setCurrentDate(day);
                    handleOpenNewModal(dateStr);
                  }}
                  className={`min-h-[110px] sm:min-h-[130px] p-1.5 sm:p-2 flex flex-col transition hover:bg-slate-50/80 cursor-pointer ${
                    !isCurrentMonth ? 'bg-slate-50/50 text-slate-400' : holidayLabels.length ? 'bg-amber-50/60 text-slate-800' : 'bg-white text-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-full ${
                        isTodayDate
                          ? 'bg-indigo-600 text-white'
                          : isCurrentMonth
                          ? 'text-slate-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {format(day, 'd')}
                    </span>
                    {(dayEvs.length > 0 || dayTasksList.length > 0) && (
                      <span className="text-[10px] font-semibold text-slate-400">
                        {dayEvs.length + dayTasksList.length}
                      </span>
                    )}
                  </div>
                  {holidayLabels.length > 0 && (
                    <div
                      className={`truncate text-[9px] sm:text-[10px] font-bold mb-1 ${holidayLabels[0].kind === 'state' ? 'text-rose-600' : 'text-amber-700'}`}
                      title={holidayLabels.map(h => h.label).join(' · ')}
                    >
                      {holidayLabels[0].label}
                    </div>
                  )}
                  {giftLabelsOf(dateStr).map(l => (
                    <div key={l} title={l} className="truncate text-[9px] sm:text-[10px] font-bold mb-1 text-rose-700">{l}</div>
                  ))}

                  {/* Events list */}
                  <div className="flex-1 space-y-1 overflow-hidden">
                    {dayTasksList.slice(0, 2).map(({ task, project }) => (
                      <div
                        key={`ptask_${task.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="truncate text-[10px] sm:text-xs font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-1"
                        title={`Projektový úkol: ${task.title} (${project?.name || 'Projekt'})`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                        <span className="truncate">{task.title}</span>
                      </div>
                    ))}

                    {dayEvs.slice(0, 3 - Math.min(dayTasksList.length, 2)).map((ev) => {
                      const colorCfg = COLOR_CLASSES[ev.color] || COLOR_CLASSES.rose;
                      const isTutoring = ev.category === 'tutoring' || !!ev.tutoring;
                      const tutStatus = ev.tutoring?.status || (isTutoring ? 'unprepared' : undefined);
                      const statusCfg = tutStatus ? TUTORING_STATUS_CONFIG[tutStatus] : null;

                      return (
                        <div
                          key={ev.id}
                          onClick={(e) => handleOpenDetailModal(ev, e)}
                          className={`truncate text-[10px] sm:text-xs font-medium px-1.5 py-0.5 rounded border transition flex items-center justify-between gap-1 group/item ${
                            ev.isDone 
                              ? 'bg-slate-100 border-slate-200 text-slate-400 line-through' 
                              : `${colorCfg.lightBg} ${colorCfg.border} ${colorCfg.text}`
                          }`}
                          title={`${ev.startTime ? ev.startTime + ' - ' : ''}${ev.title}${ev.tutoring ? ` [${ev.tutoring.subject}, ${TUTORING_PLACE_LABEL[ev.tutoring.place] || 'Knihovna'}, Stav: ${statusCfg?.label || 'Nepřipraveno'}]` : ''}`}
                        >
                          <div className="flex items-center gap-1 truncate">
                            <span
                              onClick={(e) => handleToggleDone(ev, e)}
                              className="cursor-pointer hover:opacity-75"
                            >
                              {ev.isDone ? (
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                              ) : isTutoring ? (
                                <GraduationCap className="w-3 h-3 shrink-0" />
                              ) : (
                                <span className={`w-1.5 h-1.5 rounded-full ${colorCfg.dot} shrink-0 inline-block`} />
                              )}
                            </span>
                            {ev.startTime && (
                              <span className="text-[9px] font-bold opacity-80 shrink-0">
                                {ev.startTime}
                              </span>
                            )}
                            <span className="truncate">
                              {ev.tutoring ? `${ev.tutoring.subject} • ${ev.tutoring.studentColor}` : ev.title}
                            </span>
                          </div>

                          {statusCfg && (
                            <span 
                              className={`text-[8px] font-bold px-1 py-0.2 rounded border shrink-0 ${statusCfg.badgeClass}`}
                              title={statusCfg.label}
                            >
                              {statusCfg.label.split(' ')[0]}
                            </span>
                          )}
                        </div>
                      );
                    })}

                    {dayEvs.length + dayTasksList.length > 3 && (
                      <div className="text-[9px] font-bold text-slate-400 px-1">
                        + {dayEvs.length + dayTasksList.length - 3} další
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* WEEK VIEW – MOBIL: dny pod sebou, kompaktní kartičky (čas, stav, předmět, student, místo) */}
      {viewMode === 'week' && (
        <div className="sm:hidden bg-white rounded-2xl border border-slate-200/80 shadow-sm divide-y divide-slate-100">
          {weekDays.map((day) => {
            const dateStr = format(day, 'yyyy-MM-dd');
            const dayEvs = eventsByDate.get(dateStr) || [];
            const dayTasksList = tasksByDate.get(dateStr) || [];
            const isTodayDate = isSameDay(day, new Date());
            const isWeekend = getDay(day) === 0 || getDay(day) === 6;

            return (
              <div key={dateStr} className={`p-3 ${isTodayDate ? 'bg-indigo-50/40' : ''}`}>
                <div className="flex items-center justify-between mb-1.5">
                  <div className={`text-xs font-extrabold uppercase tracking-wide ${isTodayDate ? 'text-indigo-700' : isWeekend ? 'text-rose-600' : 'text-slate-600'}`}>
                    {format(day, 'EEEE d. M.', { locale: cs })}
                    {holidayLabelsOf(dateStr).length > 0 && (
                      <span className="ml-2 normal-case tracking-normal font-bold text-[11px] text-amber-700">{holidayLabelsOf(dateStr).map(h => h.label).join(' · ')}</span>
                    )}
                    {giftLabelsOf(dateStr).map(l => (
                      <span key={l} className="ml-2 normal-case tracking-normal font-bold text-[11px] text-rose-700">{l}</span>
                    ))}
                  </div>
                  <button
                    onClick={() => handleOpenNewModal(dateStr)}
                    className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition cursor-pointer"
                    title="Přidat na tento den"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                {dayEvs.length === 0 && dayTasksList.length === 0 ? (
                  <div className="text-[11px] text-slate-300">—</div>
                ) : (
                  <div className="space-y-1.5">
                    {dayTasksList.map(({ task }) => (
                      <div key={`wm_task_${task.id}`} className="px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-700 truncate">
                        {task.title}
                      </div>
                    ))}

                    {dayEvs.map((ev) => {
                      const colorCfg = COLOR_CLASSES[ev.color] || COLOR_CLASSES.rose;
                      const tut = ev.tutoring;
                      const statusCfg = tut?.status ? TUTORING_STATUS_CONFIG[tut.status] : null;

                      return (
                        <div
                          key={`wm_${ev.id}`}
                          onClick={(e) => handleOpenDetailModal(ev, e)}
                          className={`px-2.5 py-2 rounded-xl border text-xs cursor-pointer ${
                            ev.isDone
                              ? 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                              : `${colorCfg.lightBg} ${colorCfg.border} ${colorCfg.text}`
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[11px] shrink-0">
                              {ev.startTime ? `${ev.startTime}${ev.endTime ? `–${ev.endTime}` : ''}` : 'Celý den'}
                            </span>
                            {statusCfg && (
                              <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border truncate ${statusCfg.badgeClass}`}>
                                {statusCfg.label}
                              </span>
                            )}
                          </div>
                          {tut ? (
                            <div className="flex items-center justify-between gap-2 mt-0.5">
                              <span className="font-extrabold truncate">
                                {tut.subject} • {tut.studentColor}
                              </span>
                              <span className="text-[10px] opacity-80 shrink-0">
                                {TUTORING_PLACE_LABEL[tut.place] || 'Knihovna'}
                              </span>
                            </div>
                          ) : (
                            <div className="font-bold truncate mt-0.5">{ev.title}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* WEEK VIEW – POČÍTAČ/TABLET: 7 sloupců */}
      {viewMode === 'week' && (
        <div className="hidden sm:block bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-slate-600 text-xs font-bold uppercase tracking-wider py-2.5 text-center">
            {weekDays.map((d) => {
              const isTodayDate = isSameDay(d, new Date());
              return (
                <div key={d.toISOString()} className="flex flex-col items-center">
                  <span className={format(d, 'i') >= '6' ? 'text-rose-600' : ''}>
                    {format(d, 'EEE', { locale: cs })}
                  </span>
                  <span
                    className={`text-xs mt-0.5 w-6 h-6 flex items-center justify-center rounded-full ${
                      isTodayDate ? 'bg-indigo-600 text-white' : 'text-slate-800'
                    }`}
                  >
                    {format(d, 'd')}
                  </span>
                  {holidayLabelsOf(format(d, 'yyyy-MM-dd')).length > 0 && (
                    <span
                      className={`mt-0.5 px-1 max-w-full truncate normal-case tracking-normal text-[10px] font-bold ${holidayLabelsOf(format(d, 'yyyy-MM-dd'))[0].kind === 'state' ? 'text-rose-600' : 'text-amber-700'}`}
                      title={holidayLabelsOf(format(d, 'yyyy-MM-dd')).map(h => h.label).join(' · ')}
                    >
                      {holidayLabelsOf(format(d, 'yyyy-MM-dd'))[0].label}
                    </span>
                  )}
                  {giftLabelsOf(format(d, 'yyyy-MM-dd')).map(l => (
                    <span key={l} title={l} className="mt-0.5 px-1 max-w-full truncate normal-case tracking-normal text-[10px] font-bold text-rose-700">{l}</span>
                  ))}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-7 divide-x divide-slate-100 min-h-[420px]">
            {weekDays.map((day) => {
              const dateStr = format(day, 'yyyy-MM-dd');
              const dayEvs = eventsByDate.get(dateStr) || [];
              const dayTasksList = tasksByDate.get(dateStr) || [];

              return (
                <div
                  key={dateStr}
                  onClick={() => handleOpenNewModal(dateStr)}
                  className="p-2 space-y-2 hover:bg-slate-50/50 transition cursor-pointer flex flex-col"
                >
                  {dayTasksList.map(({ task, project }) => (
                    <div
                      key={`w_task_${task.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="p-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-xs space-y-0.5"
                    >
                      <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-tight">
                        {project?.name || 'Projekt'}
                      </div>
                      <div className="font-semibold truncate">{task.title}</div>
                    </div>
                  ))}

                  {dayEvs.map((ev) => {
                    const colorCfg = COLOR_CLASSES[ev.color] || COLOR_CLASSES.rose;
                    const tut = ev.tutoring;

                    return (
                      <div
                        key={ev.id}
                        onClick={(e) => handleOpenDetailModal(ev, e)}
                        className={`p-2 rounded-xl border text-xs space-y-1 transition ${
                          ev.isDone 
                            ? 'bg-slate-100 border-slate-200 text-slate-400 line-through' 
                            : `${colorCfg.lightBg} ${colorCfg.border} ${colorCfg.text}`
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          {ev.startTime ? (
                            <span className="text-[10px] font-bold flex items-center gap-1 opacity-80">
                              <Clock className="w-3 h-3" />
                              {ev.startTime} {ev.endTime ? `– ${ev.endTime}` : ''}
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold uppercase tracking-wider opacity-75">
                              Celý den
                            </span>
                          )}

                          <button
                            onClick={(e) => handleToggleDone(ev, e)}
                            className="p-0.5 hover:opacity-80"
                          >
                            {ev.isDone ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Circle className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>

                        {tut ? (
                          <div className="space-y-1">
                            <div className="font-extrabold flex items-center justify-between gap-1">
                              <div className="flex items-center gap-1 truncate">
                                <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                                <span>{tut.subject} • {tut.studentColor}</span>
                              </div>
                              {tut.status && (
                                <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${TUTORING_STATUS_CONFIG[tut.status]?.badgeClass || ''}`}>
                                  {TUTORING_STATUS_CONFIG[tut.status]?.label}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1 text-[10px] opacity-80 pt-0.5">
                              <span className="px-1 py-0.2 rounded bg-white/70 border border-slate-200">
                                {tut.type === 'private' ? 'Soukromé' : 'Firma'}
                              </span>
                              <span className="px-1 py-0.2 rounded bg-white/70 border border-slate-200">
                                {TUTORING_PLACE_LABEL[tut.place] || 'Knihovna'}
                              </span>
                            </div>
                            {tut.preparedNote && (
                              <div className="text-[10px] text-emerald-800 bg-emerald-50/80 p-1 rounded border border-emerald-200/60 flex items-start gap-1">
                                <span className="font-bold shrink-0">Příprava:</span>
                                <span className="truncate">{tut.preparedNote}</span>
                              </div>
                            )}
                            {tut.status === 'unprepared' && tut.targetPreparationNote && (
                              <div className="text-[10px] text-slate-600 bg-slate-50/80 p-1 rounded border border-slate-200/60 flex items-start gap-1">
                                <span className="font-bold shrink-0">K přípravě:</span>
                                <span className="truncate">{tut.targetPreparationNote}</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="font-bold">{ev.title}</div>
                        )}

                        {ev.description && (
                          <p className="text-[11px] line-clamp-2 opacity-80">
                            {ev.description}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* DAY VIEW */}
      {viewMode === 'day' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                Plán na {format(currentDate, 'd. MMMM yyyy', { locale: cs })}
              </h3>
              <p className="text-xs text-slate-500">
                Přehled doučování a plánovaných aktivit pro tento den
              </p>
              {holidayLabelsOf(selectedDayFormatted).length > 0 && (
                <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                  🌴 {holidayLabelsOf(selectedDayFormatted).map(h => h.label).join(' · ')}
                </p>
              )}
              {giftLabelsOf(selectedDayFormatted).map(l => (
                <p key={l} className="mt-1 mr-1.5 inline-flex items-center text-xs font-bold text-rose-800 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">{l}</p>
              ))}
            </div>

            <button
              onClick={() => handleOpenNewModal(selectedDayFormatted)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-xl text-xs font-bold transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Přidat pro tento den
            </button>
          </div>

          <div className="space-y-3">
            {dayTasks.map(({ task, project }) => (
              <div
                key={`day_task_${task.id}`}
                className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50/70"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center font-bold text-xs">
                    P
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-500 uppercase">
                      Projekt: {project?.name || 'Neznámý'}
                    </span>
                    <h4 className="text-sm font-semibold text-slate-800">{task.title}</h4>
                  </div>
                </div>

                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-200/80 text-slate-700">
                  Termín projektu
                </span>
              </div>
            ))}

            {dayEvents.map((ev) => {
              const colorCfg = COLOR_CLASSES[ev.color] || COLOR_CLASSES.rose;
              const tut = ev.tutoring;

              return (
                <div
                  key={ev.id}
                  onClick={(e) => handleOpenDetailModal(ev, e)}
                  className={`flex items-start justify-between gap-3 p-3 sm:p-4 rounded-xl border transition cursor-pointer ${
                    ev.isDone
                      ? 'bg-slate-50 border-slate-200 text-slate-400'
                      : `${colorCfg.lightBg} ${colorCfg.border} text-slate-800`
                  }`}
                >
                  {/* min-w-0: obsah se smí zúžit a text se zalomí místo přetečení z karty */}
                  <div className="flex items-start gap-2.5 sm:gap-3.5 min-w-0 flex-1">
                    <button
                      onClick={(e) => handleToggleDone(ev, e)}
                      className="mt-0.5 hover:opacity-80 transition cursor-pointer"
                    >
                      {ev.isDone ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      ) : (
                        <Circle className="w-5 h-5 text-slate-400" />
                      )}
                    </button>

                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className={`text-base font-bold break-words min-w-0 ${ev.isDone ? 'line-through' : 'text-slate-900'}`}>
                          {ev.title}
                        </h4>
                        
                        {tut ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white flex items-center gap-1">
                              <GraduationCap className="w-3 h-3" />
                              Předmět: {tut.subject}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                              Student: {tut.studentColor}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                              {tut.goal === 'exam' ? '🎯 Přijímačkové' : '📚 Průběžné'}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                              {tut.type === 'private' ? 'Soukromé' : 'Firma'}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 flex items-center gap-0.5">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              {TUTORING_PLACE_LABEL[tut.place] || 'Knihovna'}
                            </span>

                            {/* Badge stavu s dropdownem / akcemi */}
                            {tut.status && (
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${TUTORING_STATUS_CONFIG[tut.status]?.badgeClass || ''}`}>
                                Stav: {TUTORING_STATUS_CONFIG[tut.status]?.label}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${colorCfg.bg} text-white`}>
                            {CATEGORIES.find(c => c.key === ev.category)?.label || 'Událost'}
                          </span>
                        )}
                      </div>

                      {ev.description && (
                        <p className="text-xs text-slate-600 max-w-xl leading-relaxed break-words [overflow-wrap:anywhere]">
                          {ev.description}
                        </p>
                      )}

                      {/* Zobrazení přípravy na hodinu (na mobilu popisek nad textem, text se zalamuje) */}
                      {tut && (
                        <div className="pt-2 border-t border-slate-100 flex flex-col gap-1.5 text-xs min-w-0">
                          {tut.preparedNote ? (
                            <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200/80 text-emerald-900 flex flex-col sm:flex-row sm:items-start gap-0.5 sm:gap-2 min-w-0">
                              <span className="font-bold shrink-0 text-emerald-800">✅ Co mám připraveno:</span>
                              <span className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] min-w-0">{tut.preparedNote}</span>
                            </div>
                          ) : (tut.status === 'unprepared' && tut.targetPreparationNote) ? (
                            <div className="p-2 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 flex flex-col sm:flex-row sm:items-start gap-0.5 sm:gap-2 min-w-0">
                              <span className="font-bold shrink-0 text-slate-600">📝 Co si chci připravit:</span>
                              <span className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] min-w-0">{tut.targetPreparationNote}</span>
                            </div>
                          ) : null}

                          {/* Tlačítka pro rychlou změnu stavu */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-tight mr-1">Rychlá akce stavu:</span>
                            {tut.status === 'unprepared' && (
                              <button
                                onClick={(e) => handleQuickStatusChange(ev, 'prepared', e)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs transition cursor-pointer shadow-xs flex items-center gap-1"
                              >
                                <span>Označit jako "Připraveno"</span>
                              </button>
                            )}

                            {tut.status === 'prepared' && (
                              <button
                                onClick={(e) => handleQuickStatusChange(ev, 'unprepared', e)}
                                className="px-2 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold rounded-lg text-xs transition cursor-pointer"
                              >
                                <span>Vrátit na "Nepřipraveno"</span>
                              </button>
                            )}

                            {/* Firemní stavy po skončení */}
                            {tut.type === 'company' && tut.status === 'unrecorded' && (
                              <>
                                <button
                                  onClick={(e) => handleQuickStatusChange(ev, 'recorded', e)}
                                  className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs transition cursor-pointer shadow-xs"
                                >
                                  Označit "Zapsáno"
                                </button>
                                <button
                                  onClick={(e) => handleQuickStatusChange(ev, 'late_excused_unrecorded', e)}
                                  className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-lg text-xs transition cursor-pointer shadow-xs"
                                >
                                  Označit "Omluveno pozdě – nezapsáno"
                                </button>
                              </>
                            )}

                            {tut.type === 'company' && tut.status === 'late_excused_unrecorded' && (
                              <button
                                onClick={(e) => handleQuickStatusChange(ev, 'late_excused_recorded', e)}
                                className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-lg text-xs transition cursor-pointer shadow-xs"
                              >
                                Označit "Omluveno pozdě – zapsáno"
                              </button>
                            )}

                            {/* Soukromé stavy po skončení */}
                            {tut.type === 'private' && tut.status === 'unpaid' && (
                              <button
                                onClick={(e) => handleQuickStatusChange(ev, 'paid', e)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs transition cursor-pointer shadow-xs"
                              >
                                Označit "Zaplaceno"
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="flex items-center gap-3 text-xs text-slate-500 pt-1">
                        {ev.startTime ? (
                          <span className="flex items-center gap-1 font-medium">
                            <Clock className="w-3.5 h-3.5" />
                            {ev.startTime} {ev.endTime ? `– ${ev.endTime}` : ''}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 font-medium">
                            <CalendarIcon className="w-3.5 h-3.5" />
                            Celodenní
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {!canEdit(ev) ? (
                    <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1 shrink-0">
                      <Users className="w-3.5 h-3.5" /> {ev.familyOwnerName || activeEditors(ev).map(memberName).join(', ')}
                    </span>
                  ) : (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={(e) => handleOpenEditModal(ev, e)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/80 transition cursor-pointer"
                      title="Upravit"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={(e) => handleDeleteEvent(ev.id, e)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                      title="Smazat"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  )}
                </div>
              );
            })}

            {dayEvents.length === 0 && dayTasks.length === 0 && (
              <div className="text-center py-12 text-slate-400">
                <CalendarIcon className="w-10 h-10 mx-auto mb-2 opacity-40" />
                <p className="text-sm font-medium">Na tento den nemáte naplánované žádné aktivity ani doučování.</p>
                <button
                  onClick={() => handleOpenNewModal(selectedDayFormatted)}
                  className="mt-3 text-xs text-indigo-600 font-bold hover:underline"
                >
                  + Naplánovat doučování
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* DETAIL MODAL (Pouze zobrazení informací o hodině + tlačítka pro změnu stavu a úpravu) */}
      {officeCheck && (
        <div className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border-4 border-amber-400 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-amber-400 px-5 py-4 flex items-center gap-3">
              <AlertCircle className="w-8 h-8 text-amber-950 shrink-0" />
              <div>
                <div className="text-lg font-black text-amber-950 uppercase tracking-wide">Je kancl volný?</div>
                <div className="text-xs font-bold text-amber-900">Doučování se ukládá do kanclu</div>
              </div>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-700">
                Než hodinu uložíš, <strong>ověř si, že je kancl v tuhle dobu opravdu volný</strong>:
              </p>
              <div className="text-center text-base font-extrabold text-slate-900 bg-amber-50 border border-amber-200 rounded-xl py-2.5 px-3">
                {officeCheck.when}
              </div>
              <label className="flex items-start gap-2.5 p-3 rounded-xl border-2 border-slate-200 has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={officeChecked}
                  onChange={e => setOfficeChecked(e.target.checked)}
                  className="mt-0.5 w-5 h-5 accent-emerald-600 shrink-0"
                />
                <span className="text-sm font-bold text-slate-800">Ověřil jsem, že je kancl v tuto dobu volný</span>
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setOfficeCheck(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Zpět
                </button>
                <button
                  type="button"
                  disabled={!officeChecked}
                  onClick={() => {
                    const resume = officeCheck.resume;
                    setOfficeCheck(null);
                    resume();
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-amber-500 text-white text-sm font-extrabold hover:bg-amber-600 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Uložit do kanclu
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {viewingFamilyEvent && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setViewingFamilyEvent(null)}>
          <div className="bg-white rounded-3xl max-w-sm w-full shadow-2xl border border-slate-200 p-5 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" /> {viewingFamilyEvent.familyOwnerName || 'Zadáno tebou'}
                </div>
                <h3 className="text-base font-extrabold text-slate-900">{viewingFamilyEvent.sharedSource?.title || viewingFamilyEvent.title}</h3>
              </div>
              <button onClick={() => setViewingFamilyEvent(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer" title="Zavřít">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-sm text-slate-600 space-y-1">
              <div>{format(new Date(viewingFamilyEvent.date + 'T12:00:00'), 'EEEE d. M. yyyy', { locale: cs })}</div>
              <div>{viewingFamilyEvent.startTime ? `${viewingFamilyEvent.startTime}${viewingFamilyEvent.endTime ? ' – ' + viewingFamilyEvent.endTime : ''}` : 'Celý den'}</div>
              {viewingFamilyEvent.description && <p className="whitespace-pre-wrap">{viewingFamilyEvent.description}</p>}
              {viewingFamilyEvent.participants && (
                <div className="text-xs">
                  <span className="font-bold text-slate-700">Týká se:</span>{' '}
                  {viewingFamilyEvent.participants.map(u => (u === currentUser?.uid ? 'tebe' : memberName(u))).join(', ')}
                </div>
              )}
            </div>
            {canEdit(viewingFamilyEvent) ? (
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                {viewingFamilyEvent.recurringSeriesId && (
                  <button type="button" onClick={() => handleCancelSeries(viewingFamilyEvent)} className="px-3 py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-50 cursor-pointer">
                    Zrušit opakování
                  </button>
                )}
                <button type="button" onClick={() => handleDeleteEvent(viewingFamilyEvent.id)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-50 cursor-pointer">
                  <Trash2 className="w-3.5 h-3.5" /> Smazat
                </button>
                <button type="button" onClick={() => handleOpenEditModal(viewingFamilyEvent)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer">
                  <Edit3 className="w-3.5 h-3.5" /> Upravit
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">
                {activeEditors(viewingFamilyEvent).length > 0
                  ? `Upravit ji může: ${[
                      ...(viewingFamilyEvent.participants?.includes(viewingFamilyEvent.userId) ? [viewingFamilyEvent.userId] : []),
                      ...activeEditors(viewingFamilyEvent).filter(u => u !== viewingFamilyEvent.userId)
                    ].map(memberName).join(', ')}.`
                  : viewingFamilyEvent.participants?.includes(currentUser?.uid || '')
                    ? `Zatím ji může upravit jen ${viewingFamilyEvent.familyOwnerName}.`
                    : 'Událost jiného člena rodiny – upravit ji může jen on.'}
              </p>
            )}
          </div>
        </div>
      )}

      {viewingEvent && (() => {
        const ev = viewingEvent;
        const tut = ev.tutoring;
        const colorCfg = COLOR_CLASSES[ev.color] || COLOR_CLASSES.rose;
        const currentSt = tut?.status || 'unprepared';
        const allowedNext = tut ? getNextAllowedTutoringStatuses(currentSt, tut.type) : [];

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200 flex flex-col">
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
                <div className="flex items-center gap-2.5">
                  <div className={`p-2 rounded-xl ${colorCfg.lightBg} ${colorCfg.text}`}>
                    {tut ? <GraduationCap className="w-5 h-5" /> : <CalendarIcon className="w-5 h-5" />}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {ev.title}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {format(new Date(ev.date + 'T12:00:00'), 'EEEE, d. MMMM yyyy', { locale: cs })}
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => setViewingEvent(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
                {/* Čas a termín */}
                <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-700">
                  <Clock className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span className="font-semibold">
                    {ev.startTime ? `${ev.startTime} – ${ev.endTime || 'neuveden'}` : 'Celodenní událost'}
                  </span>
                </div>

                {/* Detaily doučování */}
                {tut && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-0.5">
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Student</span>
                        <div className="font-bold text-slate-800">{tut.studentColor}</div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-0.5">
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Předmět</span>
                        <div className="font-bold text-slate-800">{tut.subject}</div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-0.5">
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Typ a místo</span>
                        <div className="font-semibold text-slate-800">
                          {tut.type === 'private' ? 'Soukromé' : 'Firma'} • {TUTORING_PLACE_LABEL[tut.place] || 'Knihovna'}
                        </div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-0.5">
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Zaměření</span>
                        <div className="font-semibold text-slate-800">
                          {tut.goal === 'exam' ? '🎯 Přijímačkové' : '📚 Průběžné'}
                        </div>
                      </div>
                    </div>

                    {/* Stav hodiny a změna stavu tlačítkem */}
                    <div className="p-3.5 rounded-2xl border border-indigo-100 bg-indigo-50/30 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                          Stav hodiny
                        </span>
                        <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${TUTORING_STATUS_CONFIG[currentSt]?.badgeClass || ''}`}>
                          {TUTORING_STATUS_CONFIG[currentSt]?.label}
                        </span>
                      </div>

                      {/* Tlačítka pro změnu stavu o 1 krok */}
                      {allowedNext.length > 0 && (
                        <div className="pt-1 flex flex-wrap gap-2">
                          {allowedNext.map(st => (
                            <button
                              key={st}
                              type="button"
                              onClick={async (e) => {
                                await handleQuickStatusChange(ev, st, e);
                                // Aktualizujeme stav v otevřeném okně
                                setViewingEvent(prev => prev ? {
                                  ...prev,
                                  tutoring: prev.tutoring ? {
                                    ...prev.tutoring,
                                    status: st
                                  } : undefined
                                } : null);
                              }}
                              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer flex items-center gap-1.5"
                            >
                              <span>➡️ Změnit na: {TUTORING_STATUS_CONFIG[st]?.label}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {allowedNext.length === 0 && (
                        <p className="text-[11px] text-slate-400 italic">
                          Tato hodina je ve finálním stavu, nelze ji dále posunout.
                        </p>
                      )}
                    </div>

                    {/* Příprava na hodinu */}
                    {tut.preparedNote && (
                      <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                        <span className="font-bold text-emerald-800 block">✅ Co mám připraveno:</span>
                        <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{tut.preparedNote}</p>
                      </div>
                    )}

                    {tut.status === 'unprepared' && tut.targetPreparationNote && (
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                        <span className="font-bold text-slate-600 block">📝 Co si chci připravit:</span>
                        <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{tut.targetPreparationNote}</p>
                      </div>
                    )}
                  </div>
                )}

                {/* Poznámka / popis */}
                {ev.description && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase">Poznámka</span>
                    <p className="text-slate-700 whitespace-pre-wrap">{ev.description}</p>
                  </div>
                )}
              </div>

              {/* Footer s tlačítky Zrušit a Upravit */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 border-t border-slate-100 bg-slate-50/50">
                <div className="flex flex-wrap items-center gap-1">
                {tut ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelModalEvent(ev);
                      setShowReschedulePicker(false);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    Zrušit hodinu
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const id = ev.id;
                      setViewingEvent(null);
                      handleDeleteEvent(id);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-semibold transition cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    Smazat
                  </button>
                )}
                {ev.category !== 'tutoring' && ev.recurringSeriesId && (
                  <button
                    type="button"
                    onClick={() => handleCancelSeries(ev)}
                    className="flex items-center gap-1.5 px-3 py-2 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-semibold transition cursor-pointer"
                    title="Smaže tento a všechny další termíny opakované události"
                  >
                    <Repeat className="w-4 h-4" />
                    Zrušit opakování
                  </button>
                )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewingEvent(null)}
                    className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold transition cursor-pointer"
                  >
                    Zavřít
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenEditModal(ev)}
                    className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md transition cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                    {ev.category === 'tutoring' ? 'Upravit hodinu' : 'Upravit'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* DIALOG PRO ZRUŠENÍ HODINY A VÝBĚR NÁHRADY */}
      {cancelModalEvent && (() => {
        const ev = cancelModalEvent;
        const tut = ev.tutoring;
        const availableBlocks = tut ? findAvailableBlocksForCompensation(tut.studentColor, tut.type) : [];

        // Pomocné funkce pro minuty a formátování
        const toMin = (t: string) => {
          const [h, m] = t.split(':').map(Number);
          return h * 60 + m;
        };
        const toTimeStr = (total: number) => {
          const h = Math.floor(total / 60);
          const m = total % 60;
          return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        };

        // Generování možných začátků v rámci vybraného bloku
        const generatePossibleStarts = (block: typeof selectedCompensationBlock, duration: number) => {
          if (!block) return [];
          // Nabízíme celé čtvrthodiny (16:00, 16:15, ...) + přesný začátek bloku
          // + nejpozdější možný začátek (konec bloku - délka), i když nejsou zarovnané.
          // Dřív se krokovalo od začátku bloku (např. 15:50, 16:05, ...), takže časy jako 17:00 chyběly.
          const latest = block.endMin - duration;
          if (latest < block.startMin) return [];
          const mins = new Set<number>([block.startMin, latest]);
          for (let m = Math.ceil(block.startMin / 15) * 15; m <= latest; m += 15) {
            mins.add(m);
          }
          return Array.from(mins).sort((a, b) => a - b).map(toTimeStr);
        };

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-rose-50/60">
                <div className="flex items-center gap-2 text-rose-700">
                  <AlertTriangle className="w-5 h-5 text-rose-600" />
                  <h3 className="text-base font-bold text-slate-900">
                    Zrušení hodiny doučování
                  </h3>
                </div>
                <button
                  onClick={() => {
                    setCancelModalEvent(null);
                    setShowReschedulePicker(false);
                    setSelectedCompensationBlock(null);
                  }}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
                {unavailableQueueTotal > 0 && (
                  <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200 text-[11px] text-slate-700 font-medium">
                    🚫 Tato hodina koliduje s blokem <strong>„Nemůžu“</strong> – hodina {unavailableQueueTotal - unavailableQueue.length} z {unavailableQueueTotal}.
                    Zavřením okna hodinu ponecháte a přejdete na další.
                  </div>
                )}
                <p className="text-sm text-slate-700">
                  Chcete zrušit hodinu <strong>{ev.title}</strong> dne <strong>{format(new Date(ev.date + 'T12:00:00'), 'EEEE d. M. yyyy', { locale: cs })}</strong> v čase {ev.startTime}–{ev.endTime}?
                </p>

                {/* Výběr postupu */}
                {!showReschedulePicker ? (
                  <div className="space-y-3 pt-2">
                    <span className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                      Zvolte postup pro zrušení:
                    </span>

                    <button
                      type="button"
                      onClick={() => handleCancelWithoutCompensation(ev)}
                      className="w-full p-3.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 transition cursor-pointer text-left flex items-start gap-3 group"
                    >
                      <div className="p-2 rounded-xl bg-slate-100 text-slate-600 group-hover:bg-slate-200 transition">
                        <Trash2 className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-800">Nenahrazovat</div>
                        <p className="text-[11px] text-slate-500">
                          Hodina se zruší a nebude se hledat žádný náhradní termín. Zbylé hodiny se přeorganizují.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowReschedulePicker(true);
                        setSelectedCompensationBlock(null);
                      }}
                      className="w-full p-3.5 rounded-2xl border border-indigo-200 bg-indigo-50/50 hover:bg-indigo-50 transition cursor-pointer text-left flex items-start gap-3 group"
                    >
                      <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700 group-hover:bg-indigo-200 transition">
                        <CalendarIcon className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-indigo-950">Nahradit hned (vybrat volný časový blok)</div>
                        <p className="text-[11px] text-indigo-800/80">
                          Zobrazí volné časové bloky v tomto a příštím týdnu podle konce vaší školy a otevírací doby knihovny/kanclu.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCancelAndPostponeCompensation(ev)}
                      className="w-full p-3.5 rounded-2xl border border-amber-200 bg-amber-50/50 hover:bg-amber-50 transition cursor-pointer text-left flex items-start gap-3 group"
                    >
                      <div className="p-2 rounded-xl bg-amber-100 text-amber-700 group-hover:bg-amber-200 transition">
                        <Clock className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-amber-950">Nahradit později</div>
                        <p className="text-[11px] text-amber-800/80">
                          Uloží se, že pro tohoto studenta dlužíte 1 hodinu k doplánování, a termín vyberete kdykoliv později.
                        </p>
                      </div>
                    </button>
                  </div>
                ) : !selectedCompensationBlock ? (
                  /* KROK 1: Výběr volného časového bloku */
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-indigo-950 uppercase tracking-wider">
                        Volné časové bloky v tomto a příštím týdnu:
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowReschedulePicker(false)}
                        className="text-xs text-indigo-600 hover:underline font-semibold cursor-pointer"
                      >
                        Zpět na volby
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-500">
                      Bloky zohledňují konec vaší školy (odpoledne) i limit knihovny (18:00) / kanclu (19:00). Vyberte blok a poté upřesníte čas.
                    </p>

                    {availableBlocks.length > 0 && tut && (
                      <button
                        type="button"
                        onClick={async () => {
                          // Délka náhrady = délka rušené hodiny (jinak 60 min)
                          const origDuration = ev.startTime && ev.endTime
                            ? toMin(ev.endTime) - toMin(ev.startTime)
                            : 60;
                          try {
                            const msg = await shareCompensationOptions({
                              subject: tut.subject,
                              originalDate: new Date(ev.date + 'T12:00:00'),
                              durationMin: origDuration > 0 ? origDuration : 60,
                              blocks: availableBlocks
                            });
                            if (msg) alert(msg);
                          } catch (err) {
                            console.error(err);
                            alert('Nepodařilo se vytvořit soubor s možnostmi.');
                          }
                        }}
                        className="w-full flex items-center justify-center gap-2 p-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition cursor-pointer"
                      >
                        <Share2 className="w-4 h-4" />
                        Poslat možnosti studentovi (WhatsApp)
                      </button>
                    )}

                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {availableBlocks.length > 0 ? (
                        availableBlocks.map((blk, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setSelectedCompensationBlock(blk);
                              setCompensationChosenStart(blk.startTime);
                              setCompensationDuration(60);
                              // Pokud blok končí po 18:00 nebo začíná po 17:00 pro 60m lekci
                              const defEnd = toTimeStr(blk.startMin + 60);
                              const mustOffice = !blk.allowedPlaces.includes('library') || !!libraryConflict(blk.date, blk.startTime, defEnd, libraryHours);
                              setCompensationChosenPlace(mustOffice ? 'office' : (tut?.place === 'office' ? 'office' : 'library'));
                            }}
                            className="w-full p-3 rounded-2xl border border-slate-200 bg-white hover:bg-indigo-50/70 hover:border-indigo-300 transition cursor-pointer text-left flex items-center justify-between text-xs group shadow-2xs"
                          >
                            <div>
                              <div className="font-extrabold text-slate-800 group-hover:text-indigo-900 capitalize text-xs">
                                {blk.dayLabel}
                              </div>
                              <div className="text-[11px] text-indigo-700 font-semibold mt-0.5 flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5" />
                                <span>{blk.startTime} – {blk.endTime}</span>
                                <span className="text-[10px] text-slate-400 font-normal">
                                  ({Math.round((blk.endMin - blk.startMin) / 60 * 10) / 10} h volno)
                                </span>
                              </div>
                            </div>
                            <span className="text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-xl group-hover:bg-indigo-600 group-hover:text-white transition">
                              Vybrat blok ➔
                            </span>
                          </button>
                        ))
                      ) : (
                        <div className="p-4 rounded-xl bg-slate-50 text-center text-xs text-slate-500">
                          V tomto ani příštím týdnu nebyl nalezen žádný volný blok o délce alespoň 60 minut.
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => handleCancelAndPostponeCompensation(ev)}
                        className="text-xs text-amber-700 font-bold hover:underline cursor-pointer"
                      >
                        ⏱️ Raději nahradit později
                      </button>
                    </div>
                  </div>
                ) : (
                  /* KROK 2: Upřesnění času v rámci vybraného časového bloku */
                  <div className="space-y-4 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <div>
                        <span className="text-[11px] uppercase tracking-wider text-slate-400 font-extrabold block">
                          Zvolený volný blok
                        </span>
                        <div className="text-sm font-extrabold text-indigo-950 capitalize">
                          {selectedCompensationBlock.dayLabel} ({selectedCompensationBlock.startTime} – {selectedCompensationBlock.endTime})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedCompensationBlock(null)}
                        className="text-xs text-indigo-600 hover:underline font-bold cursor-pointer"
                      >
                        Změnit blok
                      </button>
                    </div>

                    {/* Nastavení délky lekce a začátku */}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Délka lekce
                        </label>
                        <select
                          value={compensationDuration}
                          onChange={(e) => {
                            const newDur = Number(e.target.value);
                            setCompensationDuration(newDur);
                            // Zkontrolujeme, zda stávající start + nová délka nepřekračují konec bloku
                            const curStartMin = toMin(compensationChosenStart);
                            if (curStartMin + newDur > selectedCompensationBlock.endMin) {
                              const adjustedStart = selectedCompensationBlock.endMin - newDur;
                              setCompensationChosenStart(toTimeStr(adjustedStart));
                            }
                          }}
                          className="w-full text-xs font-semibold p-2 rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value={45}>45 minut</option>
                          <option value={60}>60 minut (1 hodina)</option>
                          {selectedCompensationBlock.endMin - selectedCompensationBlock.startMin >= 75 && (
                            <option value={75}>75 minut</option>
                          )}
                          {selectedCompensationBlock.endMin - selectedCompensationBlock.startMin >= 90 && (
                            <option value={90}>90 minut (1,5 hodiny)</option>
                          )}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Začátek hodiny
                        </label>
                        <select
                          value={compensationChosenStart}
                          onChange={(e) => {
                            const newStart = e.target.value;
                            setCompensationChosenStart(newStart);
                            // Pokud konec přesahuje 18:00, automaticky přepneme na kancl
                            const endMin = toMin(newStart) + compensationDuration;
                            if (libraryConflict(selectedCompensationBlock.date, newStart, toTimeStr(endMin), libraryHours)) {
                              setCompensationChosenPlace('office');
                            }
                          }}
                          className="w-full text-xs font-semibold p-2 rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-indigo-500"
                        >
                          {generatePossibleStarts(selectedCompensationBlock, compensationDuration).map(t => {
                            const endMin = toMin(t) + compensationDuration;
                            return (
                              <option key={t} value={t}>
                                {t} (do {toTimeStr(endMin)})
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    </div>

                    {/* Výběr místa */}
                    {(() => {
                      const curEndMin = toMin(compensationChosenStart || selectedCompensationBlock.startTime) + compensationDuration;
                      const curEndStr = toTimeStr(curEndMin);
                      const libProblem = libraryConflict(selectedCompensationBlock.date, compensationChosenStart || selectedCompensationBlock.startTime, curEndStr, libraryHours);
                      const endsAfter18 = !!libProblem; // knihovna v tu dobu nemá otevřeno
                      const libDayHours = libraryIntervalsFor(selectedCompensationBlock.date, libraryHours).map(i => `${minToTime(i.open)}–${minToTime(i.close)}`).join(', ') || 'zavřeno';
                      const isCompany = tut?.type === 'company';

                      return (
                        <div className="space-y-2 pt-1">
                          <label className="block text-xs font-bold text-slate-700">
                            Místo konání lekce
                          </label>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={endsAfter18}
                              onClick={() => setCompensationChosenPlace('library')}
                              className={`p-2.5 rounded-xl border text-xs font-bold transition flex flex-col items-center justify-center gap-1 cursor-pointer ${
                                compensationChosenPlace === 'library'
                                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                  : endsAfter18
                                  ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed line-through'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <span>Knihovna</span>
                              <span className="text-[10px] font-normal opacity-80">({libDayHours})</span>
                            </button>

                            <button
                              type="button"
                              disabled={!isCompany}
                              onClick={() => setCompensationChosenPlace('office')}
                              className={`p-2.5 rounded-xl border text-xs font-bold transition flex flex-col items-center justify-center gap-1 cursor-pointer ${
                                compensationChosenPlace === 'office'
                                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                  : !isCompany
                                  ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed line-through'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <span>Kancl</span>
                              <span className="text-[10px] font-normal opacity-80">(do 19:00)</span>
                            </button>
                          </div>

                          {endsAfter18 && (
                            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium">
                              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                              <span>{libProblem?.message} Hodina proto musí proběhnout v kanclu.</span>
                            </div>
                          )}

                          {compensationChosenPlace === 'office' && (
                            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-medium">
                              <MapPin className="w-4 h-4 text-indigo-600 shrink-0" />
                              <span>Před uložením vás systém vyzve, abyste zkontrolovali obsazenost kanclu.</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Tlačítko pro potvrzení a naplánování */}
                    {(() => {
                      const curStart = compensationChosenStart || selectedCompensationBlock.startTime;
                      const curEnd = toTimeStr(toMin(curStart) + compensationDuration);
                      const isOffice = compensationChosenPlace === 'office';

                      return (
                        <div className="pt-2">
                          <button
                            type="button"
                            onClick={() => {
                              handleScheduleCompensation(
                                ev,
                                selectedCompensationBlock.date,
                                curStart,
                                curEnd,
                                compensationChosenPlace,
                                // hodina vybraná ze seznamu „k nahrazení“ se z něj po naplánování odebere
                                pendingCompensations.some(c => c.id === ev.id) ? ev.id : undefined
                              );
                            }}
                            className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-2xl text-xs shadow-md transition cursor-pointer flex items-center justify-center gap-2"
                          >
                            <span>Naplánovat na {curStart} – {curEnd} ({isOffice ? 'Kancl' : 'Knihovna'})</span>
                            <span>➔</span>
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end px-6 py-3 border-t border-slate-100 bg-slate-50/50">
                <button
                  type="button"
                  onClick={() => {
                    setCancelModalEvent(null);
                    setShowReschedulePicker(false);
                    setSelectedCompensationBlock(null);
                  }}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold transition cursor-pointer"
                >
                  {unavailableQueueTotal > 0
                    ? (unavailableQueue.length > 0 ? 'Ponechat hodinu a pokračovat' : 'Ponechat hodinu')
                    : 'Zavřít okno'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* COMPREHENSIVE MODAL FOR TUTORING & EVENTS */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                {category === 'tutoring' ? (
                  <>
                    <GraduationCap className="w-5 h-5 text-indigo-600" />
                    {editingEvent ? 'Upravit doučování' : 'Naplánovat doučování'}
                  </>
                ) : (
                  <>
                    <CalendarIcon className="w-5 h-5 text-indigo-600" />
                    {editingEvent ? 'Upravit událost' : 'Nová událost'}
                  </>
                )}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEvent} className="p-6 space-y-4 overflow-y-auto flex-1 text-slate-800">
              {/* Category Selector */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Typ záznamu
                </label>
                <select
                  value={category}
                  onChange={(e) => {
                    const next = e.target.value as EventCategory;
                    setCategory(next);
                    if (next === 'unavailable' && (!title.trim() || title.startsWith('Doučování'))) {
                      setTitle('Nemůžu');
                    }
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-semibold text-sm focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                >
                  {CATEGORIES.filter(cat => !editingEvent?.sharedSource || (cat.key !== 'tutoring' && cat.key !== 'unavailable')).map(cat => (
                    <option key={cat.key} value={cat.key}>{cat.label}</option>
                  ))}
                </select>
                {category === 'unavailable' && (
                  <p className="mt-1.5 text-[11px] text-slate-500 font-medium">
                    Čas, kdy sice nemáte jiný program, ale nemůžete (např. musíte být doma). V tomto čase nebude nabízeno ani povoleno doučování.
                  </p>
                )}
              </div>

              {/* TUTORING PARAMETERS */}
              {category === 'tutoring' && (
                <div className="p-4 bg-indigo-50/70 border border-indigo-100 rounded-2xl space-y-4">
                  <div className="flex items-center justify-between border-b border-indigo-100/80 pb-2">
                    <span className="text-xs font-extrabold text-indigo-950 uppercase tracking-wider flex items-center gap-1.5">
                      <GraduationCap className="w-4 h-4 text-indigo-600" />
                      Parametry doučování
                    </span>
                    <span className="text-[11px] font-semibold text-indigo-600 bg-indigo-100/80 px-2 py-0.5 rounded-full">
                      Pravidla aktivní
                    </span>
                  </div>

                  {/* Cíl doučování: Přijímačkové vs Průběžné */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Zaměření doučování *
                    </label>
                    <div className="grid grid-cols-2 gap-2 bg-white p-1 rounded-xl border border-slate-200">
                      <button
                        type="button"
                        onClick={() => handleGoalChange('exam')}
                        className={`py-2 px-3 text-xs font-bold rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                          tutoringGoal === 'exam'
                            ? 'bg-amber-500 text-slate-950 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <span>🎯 Přijímačkové</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGoalChange('continuous')}
                        className={`py-2 px-3 text-xs font-bold rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                          tutoringGoal === 'continuous'
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <span>📚 Průběžné</span>
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1 pl-1">
                      {tutoringGoal === 'exam'
                        ? 'Automaticky nastaví trvání do přijímaček (12. dubna).'
                        : 'Automaticky nastaví trvání do konce školního roku (lze upravit níže).'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Student (Barva slovy) */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Student (barva slovy) *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="červená, modrá, zelená..."
                        value={studentColor}
                        onChange={(e) => setStudentColor(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    {/* Předmět */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Výchozí předmět *
                      </label>
                      <div className="flex gap-1.5">
                        <select
                          value={subject}
                          onChange={(e) => setSubject(e.target.value)}
                          className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold focus:outline-hidden focus:ring-2 focus:ring-indigo-500 flex-1"
                        >
                          <option value="ČJ">ČJ (Čeština)</option>
                          <option value="M">M (Matematika)</option>
                          <option value="JINÉ">+ Jiný předmět...</option>
                        </select>
                        {subject === 'JINÉ' && (
                          <input
                            type="text"
                            placeholder="Např. AJ, FYZ..."
                            value={customSubject}
                            onChange={(e) => setCustomSubject(e.target.value)}
                            className="w-24 px-2 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Typ & Místo */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Typ doučování *
                      </label>
                      <div className="grid grid-cols-2 gap-1.5 bg-white p-1 rounded-xl border border-slate-200">
                        <button
                          type="button"
                          onClick={() => handleTypeChange('company')}
                          className={`py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                            tutoringType === 'company' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Firma
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTypeChange('private')}
                          className={`py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                            tutoringType === 'private' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Soukromé
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Místo konání *
                      </label>
                      <div className="grid grid-cols-3 gap-1.5 bg-white p-1 rounded-xl border border-slate-200">
                        <button
                          type="button"
                          onClick={() => handlePlaceChange('library')}
                          className={`py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                            tutoringPlace === 'library' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Knihovna
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePlaceChange('office')}
                          disabled={tutoringType === 'private'}
                          className={`py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                            tutoringPlace === 'office'
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : tutoringType === 'private'
                              ? 'text-slate-300 cursor-not-allowed line-through'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                          title={tutoringType === 'private' ? 'Soukromá doučování nemohou být v kanclu' : ''}
                        >
                          Kancl
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePlaceChange('cafe')}
                          disabled={!editingEvent && isRecurring}
                          className={`py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                            tutoringPlace === 'cafe'
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : !editingEvent && isRecurring
                              ? 'text-slate-300 cursor-not-allowed line-through'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                          title={!editingEvent && isRecurring ? 'Kavárna je jen nouzovka pro jednu hodinu – ne pro opakované doučování' : 'Jednorázová nouzovka'}
                        >
                          Kavárna
                        </button>
                      </div>
                    </div>
                  </div>

                  {tutoringType === 'private' && (
                    <div className="flex items-center gap-1.5 text-[11px] text-amber-800 bg-amber-50 p-2 rounded-lg border border-amber-200/80">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                      <span>Soukromá doučování nemohou probíhat v kanclu (je povolena pouze knihovna).</span>
                    </div>
                  )}

                  {/* STAV HODINY A PŘÍPRAVA (při editaci existující lekce) */}
                  {editingEvent && (() => {
                    const originalStatus = editingEvent.tutoring?.status || 'unprepared';
                    const allowedNext = getNextAllowedTutoringStatuses(originalStatus, tutoringType);

                    return (
                      <div className="p-3.5 bg-white rounded-2xl border border-indigo-200/80 space-y-3">
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                              Aktuální stav hodiny
                            </label>
                            <span className="text-[10px] text-slate-400">
                              (Posun o 1 krok pomocí tlačítka)
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${TUTORING_STATUS_CONFIG[tutoringStatus]?.badgeClass || ''}`}>
                              {TUTORING_STATUS_CONFIG[tutoringStatus]?.label}
                            </span>

                            {/* Tlačítka pro posun do dalšího povoleného stavu */}
                            {allowedNext.map(st => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => {
                                  if (st === 'prepared' && (!preparedNote.trim() || preparedNote.trim().length < 3)) {
                                    alert('Nejprve vyplňte, co máte připraveno na hodinu (min. 3 znaky) v poli níže.');
                                    return;
                                  }
                                  setTutoringStatus(st);
                                }}
                                className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer shadow-xs border ${
                                  tutoringStatus === st 
                                    ? 'bg-indigo-600 text-white border-indigo-600 ring-2 ring-indigo-400' 
                                    : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                                }`}
                              >
                                ➡️ Posunout na: {TUTORING_STATUS_CONFIG[st]?.label}
                              </button>
                            ))}

                            {allowedNext.length === 0 && tutoringStatus === originalStatus && (
                              <span className="text-[11px] font-semibold text-slate-400 italic">
                                (Finální stav – nelze dále posunout)
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Pole pro "Připraveno" (povinné, min 3 znaky) */}
                        {(tutoringStatus === 'prepared' || allowedNext.includes('prepared')) && (
                          <div className="space-y-1 animate-in fade-in duration-150">
                            <label className="block text-[11px] font-bold text-emerald-800 uppercase tracking-wider">
                              Co mám připraveno na hodinu * (min. 3 znaky)
                            </label>
                            <textarea
                              rows={2}
                              required={tutoringStatus === 'prepared'}
                              placeholder="Např. Pracovní list na lomené výrazy str. 12-14, test z minula..."
                              value={preparedNote}
                              onChange={(e) => setPreparedNote(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50/40 text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-emerald-500 resize-none text-slate-900"
                            />
                            {preparedNote.trim().length > 0 && preparedNote.trim().length < 3 && (
                              <span className="text-[10px] text-rose-600 font-semibold">
                                Zadejte alespoň 3 znaky (aktuálně {preparedNote.trim().length}).
                              </span>
                            )}
                          </div>
                        )}

                        {/* Pole pro "Nepřipraveno" (volitelné: co si chci připravit) */}
                        {tutoringStatus === 'unprepared' && (
                          <div className="space-y-1">
                            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                              Co si chci připravit (volitelné)
                            </label>
                            <textarea
                              rows={2}
                              placeholder="Poznámka pro sebe, co nachystat před hodinou..."
                              value={targetPreparationNote}
                              onChange={(e) => setTargetPreparationNote(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-indigo-500 resize-none text-slate-800"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* U nového doučování: volitelné Co si chci připravit */}
                  {!editingEvent && (
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                        Co si chci připravit (volitelné, výchozí stav: Nepřipraveno)
                      </label>
                      <textarea
                        rows={2}
                        placeholder="Poznámka pro sebe, jaké materiály či témata připravit..."
                        value={targetPreparationNote}
                        onChange={(e) => setTargetPreparationNote(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium focus:outline-hidden focus:ring-2 focus:ring-indigo-500 resize-none text-slate-800"
                      />
                    </div>
                  )}

                  {/* Doučování o prázdninách (platí pro všechna doučování) */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-indigo-100">
                    <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">Doučování o prázdninách:</span>
                    <select
                      value={userProfile?.tutoringHolidayMode || ''}
                      onChange={(e) => e.target.value && updateMyProfile({ tutoringHolidayMode: e.target.value as TutoringHolidayMode }).catch(err => alert('Uložení se nepodařilo: ' + err))}
                      className="text-xs bg-white border border-slate-200 rounded-lg px-2 py-1 font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    >
                      {!userProfile?.tutoringHolidayMode && <option value="">zatím nezvoleno</option>}
                      <option value="never">Nikdy (hodiny ze série se zruší)</option>
                      <option value="sometimes">Někdy (před prázdninami se zeptám)</option>
                      <option value="often">Co nejčastěji (hodiny zůstanou)</option>
                    </select>
                  </div>

                  {/* RECURRING & ALTERNATING SETTINGS (Pouze pro nové doučování) */}
                  {!editingEvent && (
                    <div className="pt-2 border-t border-indigo-100 space-y-3">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isRecurring}
                          onChange={(e) => setIsRecurring(e.target.checked)}
                          className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                        />
                        <span className="text-xs font-bold text-slate-800">
                          Pravidelné opakování (např. dvakrát týdně)
                        </span>
                      </label>

                      {isRecurring && (
                        <div className="space-y-3 pl-6 animate-in fade-in duration-150">
                          {/* Výběr dnů v týdnu */}
                          <div>
                            <span className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                              Vyberte dny v týdnu (např. Úterý a Čtvrtek):
                            </span>
                            <div className="flex flex-wrap gap-1.5 mb-2.5">
                              {DAYS_OF_WEEK.map((d) => {
                                const isSel = selectedDays.includes(d.id);
                                return (
                                  <button
                                    key={d.id}
                                    type="button"
                                    onClick={() => toggleDay(d.id)}
                                    className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition cursor-pointer ${
                                      isSel 
                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' 
                                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                    }`}
                                  >
                                    {d.label}
                                  </button>
                                );
                              })}
                            </div>

                            {/* Individuální časy pro každý vybraný den */}
                            {selectedDays.length > 0 && (
                              <div className="p-3 bg-white rounded-xl border border-indigo-100 space-y-2">
                                <span className="block text-[11px] font-bold text-indigo-950 uppercase tracking-wider">
                                  Čas konání pro jednotlivé dny:
                                </span>
                                <div className="space-y-1.5">
                                  {selectedDays.map(dayId => {
                                    const dayObj = DAYS_OF_WEEK.find(d => d.id === dayId);
                                    const currentT = dayTimes[dayId] || { startTime: startTime || '16:30', endTime: endTime || '17:30' };
                                    return (
                                      <div key={dayId} className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-slate-50 border border-slate-200/70 text-xs">
                                        <span className="font-bold text-slate-800 w-20 shrink-0">
                                          {dayObj?.label}:
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                          <input
                                            type="time"
                                            value={currentT.startTime}
                                            onChange={(e) => updateDayTime(dayId, 'startTime', e.target.value)}
                                            className="px-2 py-1 bg-white border border-slate-200 rounded-md font-semibold text-slate-800 focus:outline-hidden"
                                          />
                                          <span className="text-slate-400">–</span>
                                          <input
                                            type="time"
                                            value={currentT.endTime}
                                            onChange={(e) => updateDayTime(dayId, 'endTime', e.target.value)}
                                            className="px-2 py-1 bg-white border border-slate-200 rounded-md font-semibold text-slate-800 focus:outline-hidden"
                                          />
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Střídání ČJ a M */}
                          <div className="p-3 bg-white rounded-xl border border-indigo-100 space-y-2">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={alternateSubjects}
                                onChange={(e) => setAlternateSubjects(e.target.checked)}
                                className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                              />
                              <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                                <RotateCcw className="w-3.5 h-3.5 text-indigo-600" />
                                Automaticky střídat předměty ČJ a M
                              </span>
                            </label>

                            {alternateSubjects && (
                              <div className="flex items-center gap-2 pl-6 text-xs">
                                <span className="text-slate-500">Pořadí střídání:</span>
                                <select
                                  value={alternateOrder}
                                  onChange={(e) => setAlternateOrder(e.target.value as any)}
                                  className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold focus:outline-hidden"
                                >
                                  <option value="CJ_M">1. hodina ČJ ➡️ 2. hodina M</option>
                                  <option value="M_CJ">1. hodina M ➡️ 2. hodina ČJ</option>
                                </select>
                              </div>
                            )}
                          </div>

                          {/* Trvání do (Předpřipravené volby) */}
                          <div>
                            <span className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                              Trvání doučování (konec série):
                            </span>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => setUntilPreset('prijimacky')}
                                className={`p-2 rounded-xl border text-left text-xs transition cursor-pointer flex flex-col ${
                                  untilPreset === 'prijimacky' 
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' 
                                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                <span className="font-bold">🎯 Do přijímaček</span>
                                <span className={`text-[10px] ${untilPreset === 'prijimacky' ? 'text-indigo-100' : 'text-slate-400'}`}>
                                  12. a 13. dubna
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setUntilPreset('skolni_rok')}
                                className={`p-2 rounded-xl border text-left text-xs transition cursor-pointer flex flex-col ${
                                  untilPreset === 'skolni_rok' 
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' 
                                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                <span className="font-bold">🏫 Do konce školního roku</span>
                                <span className={`text-[10px] ${untilPreset === 'skolni_rok' ? 'text-indigo-100' : 'text-slate-400'}`}>
                                  30. června
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setUntilPreset('weeks')}
                                className={`p-2 rounded-xl border text-left text-xs transition cursor-pointer flex flex-col ${
                                  untilPreset === 'weeks' 
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' 
                                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                <span className="font-bold">📅 Počet týdnů</span>
                                <span className={`text-[10px] ${untilPreset === 'weeks' ? 'text-indigo-100' : 'text-slate-400'}`}>
                                  např. 8 týdnů (2 měsíce)
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setUntilPreset('custom')}
                                className={`p-2 rounded-xl border text-left text-xs transition cursor-pointer flex flex-col ${
                                  untilPreset === 'custom' 
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' 
                                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                <span className="font-bold">📆 Vlastní datum</span>
                                <span className={`text-[10px] ${untilPreset === 'custom' ? 'text-indigo-100' : 'text-slate-400'}`}>
                                  Konkrétní den v kalendáři
                                </span>
                              </button>
                            </div>

                            {untilPreset === 'custom' && (
                              <div className="pt-2">
                                <input
                                  type="date"
                                  value={customUntilDate}
                                  onChange={(e) => setCustomUntilDate(e.target.value)}
                                  className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                                />
                              </div>
                            )}

                            {untilPreset === 'weeks' && (
                              <div className="pt-2 flex items-center gap-2">
                                <span className="text-xs text-slate-600">Počet týdnů:</span>
                                <select
                                  value={customWeeks}
                                  onChange={(e) => setCustomWeeks(parseInt(e.target.value, 10))}
                                  className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                                >
                                  <option value={4}>4 týdny (1 měsíc)</option>
                                  <option value={8}>8 týdnů (2 měsíce)</option>
                                  <option value={12}>12 týdnů (3 měsíce)</option>
                                  <option value={16}>16 týdnů (pololetí)</option>
                                  <option value={20}>20 týdnů</option>
                                </select>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Čas a Datum zahájení */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {isRecurring && !editingEvent ? 'Datum zahájení *' : 'Datum *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Čas od *
                  </label>
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Čas do *
                  </label>
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Název události (pokud není doučování) */}
              {category !== 'tutoring' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Název události *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Např. Kroužek, Trénink, Lékař, Porada..."
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              )}

              {/* VIDITELNOST V RODINĚ (doučování vidí rodina vždy, ale jen jako obsazený čas a místo) */}
              {userProfile?.familyId && (
                category === 'tutoring' ? (
                  <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    Rodina uvidí jen obsazený čas a místo, ne žáka, předmět ani poznámky.
                  </p>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Kdo událost uvidí</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {([
                        { key: 'family', label: 'Pro všechny', icon: <Users className="w-3.5 h-3.5" /> },
                        { key: 'private', label: category !== 'unavailable' && participants.some(u => u !== currentUser?.uid) ? 'Jen pro označené' : 'Jen pro mě', icon: <Lock className="w-3.5 h-3.5" /> },
                      ] as const).map(opt => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setVisibility(opt.key)}
                          className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                            visibility === opt.key
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                              : 'border-slate-200 text-slate-600 hover:border-slate-300'
                          }`}
                        >
                          {opt.icon}{opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              )}

              {/* KOHO SE AKCE TÝKÁ (v rodině; označení dostanou upozornění) */}
              {userProfile?.familyId && category !== 'tutoring' && category !== 'unavailable' && familyMembers.length > 1 && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Koho se akce týká</label>
                  <div className="flex flex-wrap gap-1.5">
                    {familyMembers.map(m => {
                      const on = participants.includes(m.uid);
                      const isMe = m.uid === currentUser?.uid;
                      return (
                        <button
                          key={m.uid}
                          type="button"
                          onClick={() => setParticipants(prev => on ? prev.filter(u => u !== m.uid) : [...prev, m.uid])}
                          className={`flex items-center gap-1 px-3 py-1.5 rounded-full border text-xs font-bold transition cursor-pointer ${
                            on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 text-slate-600 hover:border-slate-300 bg-white'
                          }`}
                        >
                          {on && <Check className="w-3 h-3" />}
                          {isMe ? 'Já' : m.displayName}
                        </button>
                      );
                    })}
                  </div>
                  {participants.some(u => u !== currentUser?.uid) && (
                    <p className="text-[11px] text-slate-500 mt-1">
                      {editingEvent ? 'Nově označeným' : 'Označeným'} členům přijde upozornění (push, nebo při dalším otevření appky).
                    </p>
                  )}
                </div>
              )}

              {/* Úprava termínu opakované akce: „O prázdninách nikdy“ pro celou sérii */}
              {category !== 'tutoring' && editingEvent?.recurringSeriesId && !editingEvent.sharedSource && (
                <label className="flex items-start gap-2 p-3 bg-amber-50/60 border border-amber-200 rounded-2xl cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipHolidays}
                    onChange={(e) => setSkipHolidays(e.target.checked)}
                    className="w-4 h-4 mt-0.5 text-amber-600 rounded focus:ring-amber-500"
                  />
                  <span>
                    <span className="block text-xs font-bold text-slate-800">O prázdninách nikdy (celá série)</span>
                    <span className="block text-[11px] text-slate-500">Termíny o prázdninách a státních svátcích se zruší.</span>
                  </span>
                </label>
              )}

              {/* OPAKOVÁNÍ PRO BĚŽNÉ UDÁLOSTI (pokud není doučování) */}
              {category !== 'tutoring' && !editingEvent && (
                <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isRecurring}
                      onChange={(e) => setIsRecurring(e.target.checked)}
                      className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                    />
                    <span className="text-xs font-bold text-slate-800">
                      Opakovat každý týden (např. pravidelný trénink, kroužek)
                    </span>
                  </label>

                  {isRecurring && (
                    <div className="space-y-3 pl-6 animate-in fade-in duration-150">
                      <div>
                        <label className="flex items-center gap-2 mb-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={skipHolidays}
                            onChange={(e) => setSkipHolidays(e.target.checked)}
                            className="w-4 h-4 text-amber-600 rounded focus:ring-amber-500"
                          />
                          <span className="text-xs font-bold text-slate-800">O prázdninách nikdy</span>
                          <span className="text-[11px] text-slate-500">(ani o státních svátcích)</span>
                        </label>
                        <span className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                          Vyberte dny v týdnu pro opakování:
                        </span>
                        <div className="flex flex-wrap gap-1.5 mb-2.5">
                          {DAYS_OF_WEEK.map((d) => {
                            const isSel = selectedDays.includes(d.id);
                            return (
                              <button
                                key={d.id}
                                type="button"
                                onClick={() => toggleDay(d.id)}
                                className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition cursor-pointer ${
                                  isSel 
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' 
                                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                {d.label}
                              </button>
                            );
                          })}
                        </div>

                        {selectedDays.length > 0 && (
                          <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2">
                            <span className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                              Čas pro jednotlivé dny:
                            </span>
                            <div className="space-y-1.5">
                              {selectedDays.map(dayId => {
                                const dayObj = DAYS_OF_WEEK.find(d => d.id === dayId);
                                const currentT = dayTimes[dayId] || { startTime: startTime || '16:30', endTime: endTime || '17:30' };
                                return (
                                  <div key={dayId} className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-slate-50 border border-slate-200/70 text-xs">
                                    <span className="font-bold text-slate-800 w-20 shrink-0">
                                      {dayObj?.label}:
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="time"
                                        value={currentT.startTime}
                                        onChange={(e) => updateDayTime(dayId, 'startTime', e.target.value)}
                                        className="px-2 py-1 bg-white border border-slate-200 rounded-md font-semibold text-slate-800 focus:outline-hidden"
                                      />
                                      <span className="text-slate-400">–</span>
                                      <input
                                        type="time"
                                        value={currentT.endTime}
                                        onChange={(e) => updateDayTime(dayId, 'endTime', e.target.value)}
                                        className="px-2 py-1 bg-white border border-slate-200 rounded-md font-semibold text-slate-800 focus:outline-hidden"
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Trvání série do */}
                      <div>
                        <span className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                          Opakovat do:
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => setUntilPreset('skolni_rok')}
                            className={`p-2 rounded-xl border text-left text-xs transition cursor-pointer flex flex-col ${
                              untilPreset === 'skolni_rok' 
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' 
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <span className="font-bold">🏫 Konec pololetí/roku</span>
                            <span className={`text-[10px] ${untilPreset === 'skolni_rok' ? 'text-indigo-100' : 'text-slate-400'}`}>
                              do 30. června
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setUntilPreset('weeks')}
                            className={`p-2 rounded-xl border text-left text-xs transition cursor-pointer flex flex-col ${
                              untilPreset === 'weeks' 
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' 
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <span className="font-bold">📅 Počet týdnů</span>
                            <span className={`text-[10px] ${untilPreset === 'weeks' ? 'text-indigo-100' : 'text-slate-400'}`}>
                              např. 8 týdnů
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setUntilPreset('custom')}
                            className={`p-2 rounded-xl border text-left text-xs transition cursor-pointer flex flex-col ${
                              untilPreset === 'custom' 
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs' 
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <span className="font-bold">📆 Vlastní datum</span>
                            <span className={`text-[10px] ${untilPreset === 'custom' ? 'text-indigo-100' : 'text-slate-400'}`}>
                              Konkrétní den
                            </span>
                          </button>
                        </div>

                        {untilPreset === 'custom' && (
                          <div className="pt-2">
                            <input
                              type="date"
                              value={customUntilDate}
                              onChange={(e) => setCustomUntilDate(e.target.value)}
                              className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        )}

                        {untilPreset === 'weeks' && (
                          <div className="pt-2 flex items-center gap-2">
                            <span className="text-xs text-slate-600">Počet týdnů:</span>
                            <select
                              value={customWeeks}
                              onChange={(e) => setCustomWeeks(parseInt(e.target.value, 10))}
                              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold"
                            >
                              <option value={4}>4 týdny (1 měsíc)</option>
                              <option value={8}>8 týdnů (2 měsíce)</option>
                              <option value={12}>12 týdnů (3 měsíce)</option>
                              <option value={16}>16 týdnů</option>
                              <option value={20}>20 týdnů</option>
                            </select>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Poznámka */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Poznámka / Látka k procvičení (volitelné)
                </label>
                <textarea
                  rows={2}
                  placeholder="Detaily, pomůcky, domácí úkol..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-hidden focus:ring-2 focus:ring-indigo-500 resize-none"
                />
              </div>

              {/* Buttons */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                {editingEvent ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteEvent(editingEvent.id)}
                    className="flex items-center gap-1.5 px-3 py-2 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-semibold transition cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    Smazat lekci
                  </button>
                ) : <div />}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold transition cursor-pointer"
                  >
                    Zrušit
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md transition cursor-pointer disabled:opacity-50"
                  >
                    {saving ? 'Ukládám...' : editingEvent ? 'Uložit změny' : category === 'tutoring' ? 'Naplánovat doučování' : 'Naplánovat'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
        </div>
      )}
    </div>
  );
};
