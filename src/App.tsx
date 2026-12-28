import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from './context/AuthContext';
import { AuthModal } from './components/AuthModal';
import { Dashboard } from './components/Dashboard';
import { ProjectDetail } from './components/ProjectDetail';
import { Gifts } from './components/Gifts';
import { subscribeGiftOccasions } from './services/giftOccasionService';
import { groupGifts } from './services/giftOccasions';
import { todayIso } from './data/schoolHolidays';
import { FamilyCookies } from './components/FamilyCookies';
import { subscribeFamilyCookies } from './services/familyCookieService';
import { currentCookieSeason, cookieSeasonOf } from './data/cookieSeason';
import { PlannerCalendar } from './components/PlannerCalendar';
import { MemberIntro, PLANNER_SUBTAB_EVENT } from './components/MemberIntro';
import { FamilyNotices } from './components/FamilyNotices';
import { RotationPrompt } from './components/RotationPrompt';
import { HolidayPrompts } from './components/HolidayPrompts';
import { LibraryPrompts, OPEN_TUTORING_CANCEL_EVENT } from './components/LibraryPrompts';
import { FeedbackUpdates } from './components/FamilyFeedback';
import { setSpringChoices } from './data/schoolHolidays';
import { FamilyPanel } from './components/FamilyPanel';
import { subscribeFamily, hasSummaries, hasCookies } from './services/familyService';
import { subscribeFamilyCalendar, syncFamilyCalendar, familyDocToEvent, FamilyCalendarDoc } from './services/familyCalendarService';
import { Family } from './types';
import { Project, Section, Task, ChristmasGift, CalendarEvent, FamilyCookie, GiftOccasion } from './types';
import { 
  subscribeProjects, 
  subscribeSections, 
  subscribeTasks,
  subscribeChristmasGifts,
  subscribeCalendarEvents,
  SYNC_ERROR_EVENT
} from './services/firestoreService';
import { LogOut, CheckCircle2, FolderKanban, Gift, Cookie, Calendar as CalendarIcon, Bell, BellOff, Users } from 'lucide-react';
import { getPushStatus, enablePush, disablePush, PushStatus } from './services/pushService';

export const App: React.FC = () => {
  const { currentUser, userProfile, logout, createFamily } = useAuth();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [creatingFamily, setCreatingFamily] = useState(false);
  // Záložka Rodina: rodinný účet, nebo osobní účet, který si založil rodinu (je jejím adminem)
  const isFamily = userProfile?.accountType === 'family' || !!userProfile?.familyId;
  // Dárky: účet mimo rodinu a admin vždy, člen rodiny jen když mu je admin zapnul
  const [family, setFamily] = useState<Family | null>(null);
  useEffect(() => {
    if (!userProfile?.familyId) { setFamily(null); return; }
    return subscribeFamily(userProfile.familyId, setFamily);
  }, [userProfile?.familyId]);
  // Jarní prázdniny: v rodině je volí admin (dokument rodiny), účet bez rodiny si je volí sám
  useEffect(() => {
    setSpringChoices((userProfile?.familyId ? family?.springBreak : userProfile?.springBreak) || {});
  }, [userProfile?.familyId, userProfile?.springBreak, family?.springBreak]);
  const hasGifts = userProfile?.familyRole !== 'member' || !!family?.giftsMembers?.includes(userProfile.uid);
  // Cukroví: společné pro rodinu; člen jen když mu ho admin zapnul, admin dokud si ho nevypne
  // Cukroví jen v sezóně (1. 12. – konec vánočních prázdnin); kdo ho vidí, zůstává nastavené i mimo ni
  const cookieSeason = currentCookieSeason();
  const showCookies = hasCookies(userProfile, family) && cookieSeason !== null;
  const tabCount = 2 + (hasGifts ? 1 : 0) + (showCookies ? 1 : 0) + (isFamily ? 1 : 0);
  const [currentModule, setCurrentModule] = useState<'projects' | 'planner' | 'christmas' | 'cookies' | 'family'>(() =>
    // odkaz z oznámení (?view=souhrny) otevře rovnou Kalendář -> Souhrny
    // (?view=rodina) záložku Rodina – odpovědi na zpětnou vazbu
    ['souhrny', 'kalendar'].includes(new URLSearchParams(window.location.search).get('view') || '') ? 'planner'
      : new URLSearchParams(window.location.search).get('view') === 'darky' ? 'christmas'
      : new URLSearchParams(window.location.search).get('view') === 'rodina' ? 'family' : 'projects'
  );
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [christmasGifts, setChristmasGifts] = useState<ChristmasGift[]>([]);
  const [familyCookies, setFamilyCookies] = useState<FamilyCookie[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  // Okna k hodinám (knihovna, prázdniny) až po prvním načtení ze serveru – v paměti zařízení můžou být
  // hodiny, které už se mezitím vyřešily na jiném zařízení
  const [eventsSynced, setEventsSynced] = useState(false);
  const [introBusy, setIntroBusy] = useState(true); // průvodce / novinky – okno „Vyřešeno“ počká
  const [allProjectTasks, setAllProjectTasks] = useState<Task[]>([]);

  // Poslední chyba synchronizace s databází (zobrazí se jako lišta pod hlavičkou)
  const [syncError, setSyncError] = useState<string | null>(null);
  useEffect(() => {
    const onErr = (e: Event) => setSyncError((e as CustomEvent<string>).detail);
    window.addEventListener(SYNC_ERROR_EVENT, onErr);
    return () => window.removeEventListener(SYNC_ERROR_EVENT, onErr);
  }, []);

  // Push oznámení (zvoneček v hlavičce)
  const [pushStatus, setPushStatus] = useState<PushStatus>('unsupported');
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => {
    getPushStatus().then(setPushStatus).catch(() => setPushStatus('unsupported'));
  }, []);

  const handleTogglePush = async () => {
    if (!currentUser || pushBusy) return;
    if (pushStatus === 'needs-install') {
      alert(
        'Na iPhonu fungují oznámení jen v aplikaci přidané na plochu:\n\n' +
        '1. V Safari klepněte na tlačítko Sdílet (čtverec se šipkou).\n' +
        '2. Zvolte „Přidat na plochu“.\n' +
        '3. Otevřete aplikaci ikonou z plochy a klepněte znovu na zvoneček.\n\n' +
        '(Vyžaduje iOS 16.4 nebo novější.)'
      );
      return;
    }
    if (pushStatus === 'denied') {
      alert('Oznámení jsou pro tuto aplikaci zablokovaná. Povolte je v nastavení prohlížeče / aplikace v telefonu.');
      return;
    }
    setPushBusy(true);
    try {
      const next = pushStatus === 'enabled' ? await disablePush() : await enablePush(currentUser.uid);
      setPushStatus(next);
      if (next === 'enabled') alert('Oznámení jsou zapnutá pro toto zařízení.');
    } catch (err) {
      console.error(err);
      alert('Oznámení se nepodařilo nastavit: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setPushBusy(false);
    }
  };

  // Projekty přihlášeného uživatele (vlastní + ty, kde je členem)
  useEffect(() => {
    if (!currentUser) return;
    const unsub = subscribeProjects(currentUser.uid, (data) => {
      setProjects(data);
      if (selectedProject) {
        const found = data.find((p) => p.id === selectedProject.id);
        if (found) setSelectedProject(found);
      }
    });
    return () => unsub();
  }, [currentUser]);

  // Subscribe to Christmas Gifts for current user
  useEffect(() => {
    if (!currentUser) return;
    const unsub = subscribeChristmasGifts(currentUser.uid, (data) => {
      setChristmasGifts(data);
    });
    return () => unsub();
  }, [currentUser]);

  // Příležitosti k dárkům (narozeniny, svátky…); null = ještě se načítají
  const [giftOccasions, setGiftOccasions] = useState<GiftOccasion[] | null>(null);
  useEffect(() => {
    setGiftOccasions(null);
    if (!currentUser || !hasGifts) return;
    return subscribeGiftOccasions(currentUser.uid, setGiftOccasions);
  }, [currentUser, hasGifts]);
  // Číslo u záložky: dárky k příležitostem, které teprve budou
  const upcomingGiftCount = useMemo(
    () => (currentUser && giftOccasions
      ? groupGifts(giftOccasions, christmasGifts, currentUser.uid, todayIso()).upcoming.reduce((n, u) => n + u.gifts.length, 0) : 0),
    [giftOccasions, christmasGifts, currentUser]
  );

  // Cukroví rodiny (jen když má člověk záložku – pravidla jinak čtení nepustí)
  useEffect(() => {
    if (!showCookies || !userProfile?.familyId) { setFamilyCookies([]); return; }
    return subscribeFamilyCookies(userProfile.familyId, setFamilyCookies);
  }, [showCookies, userProfile?.familyId]);

  // Subscribe to personal Calendar Events for current user
  useEffect(() => {
    if (!currentUser) return;
    setEventsSynced(false);
    const unsub = subscribeCalendarEvents(currentUser.uid, (data, fromServer) => {
      setCalendarEvents(data);
      if (fromServer) setEventsSynced(true);
    });
    return () => unsub();
  }, [currentUser]);

  // Rodinný kalendář: sdílené kopie událostí všech členů (vlastní slouží k porovnání při zrcadlení)
  const [familyCalendar, setFamilyCalendar] = useState<FamilyCalendarDoc[] | null>(null);
  useEffect(() => {
    if (!userProfile?.familyId) { setFamilyCalendar(null); return; }
    return subscribeFamilyCalendar(userProfile.familyId, setFamilyCalendar);
  }, [userProfile?.familyId]);

  const familyEvents = useMemo(
    () => (familyCalendar || [])
      .filter(d => d.ownerUid !== currentUser?.uid
        && (d.visibility !== 'private' || !!(currentUser && d.participants?.includes(currentUser.uid))))
      .map(familyDocToEvent),
    [familyCalendar, currentUser?.uid]
  );

  // Zrcadlení vlastních událostí do rodiny (s malým zpožděním, ať se nezapisuje při každém kliknutí)
  const familySyncRunning = useRef(false);
  useEffect(() => {
    // Až po načtení ze serveru: stará data z paměti zařízení by přepsala změny od označených členů
    if (!userProfile?.familyId || !familyCalendar || !eventsSynced) return;
    const t = setTimeout(() => {
      if (familySyncRunning.current) return;
      familySyncRunning.current = true;
      syncFamilyCalendar(calendarEvents, userProfile, familyCalendar)
        .catch(err => console.warn('Sdílení kalendáře s rodinou selhalo:', err))
        .finally(() => { familySyncRunning.current = false; });
    }, 3000);
    return () => clearTimeout(t);
  }, [calendarEvents, familyCalendar, userProfile, eventsSynced]);

  // Collect tasks from all projects to display deadlines in the calendar
  useEffect(() => {
    if (!currentUser || projects.length === 0) {
      setAllProjectTasks([]);
      return;
    }

    const unsubs: (() => void)[] = [];
    const tasksMap = new Map<string, Task[]>();

    projects.forEach((proj) => {
      const unsub = subscribeTasks(proj.id, (projTasks) => {
        tasksMap.set(proj.id, projTasks);
        const combined: Task[] = [];
        tasksMap.forEach((list) => combined.push(...list));
        setAllProjectTasks(combined);
      });
      unsubs.push(unsub);
    });

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [currentUser, projects]);

  // Subscribe to sections and tasks of selected project
  useEffect(() => {
    if (!selectedProject) {
      setSections([]);
      setTasks([]);
      return;
    }

    const unsubSections = subscribeSections(selectedProject.id, (data) => {
      setSections(data);
    });

    const unsubTasks = subscribeTasks(selectedProject.id, (data) => {
      setTasks(data);
    });

    return () => {
      unsubSections();
      unsubTasks();
    };
  }, [selectedProject?.id]);

  if (!currentUser) {
    return <AuthModal />;
  }

  const navigateToProjects = () => {
    setCurrentModule('projects');
    setSelectedProject(null);
  };

  const navigateToPlanner = () => {
    setCurrentModule('planner');
    setSelectedProject(null);
  };

  const navigateToFamily = () => {
    setCurrentModule('family');
    setSelectedProject(null);
  };

  const handleCreateFamily = async () => {
    if (!confirm('Založit rodinu? Stanete se jejím adminem. Škola i všechna vaše data zůstanou, jak jsou.')) return;
    setCreatingFamily(true);
    try {
      await createFamily();
      setAccountMenuOpen(false);
      navigateToFamily();
    } catch (err) {
      alert('Rodinu se nepodařilo založit: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setCreatingFamily(false);
    }
  };

  const navigateToChristmas = () => {
    setCurrentModule('christmas');
    setSelectedProject(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-800">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        {/* Mobil: 1. řádek logo + akce, 2. řádek záložky přes celou šířku. Od sm: vše v jednom řádku. */}
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 sm:py-0 sm:h-16 flex flex-wrap items-center justify-between gap-y-2">
          {/* Logo / Brand */}
          <div className="flex items-center">
            <div 
              onClick={navigateToProjects}
              className="flex items-center gap-2.5 cursor-pointer group"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-sm group-hover:shadow transition">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <span className="font-extrabold text-base tracking-tight text-slate-900 group-hover:text-blue-600 transition">
                  TaskFlow
                </span>
                <span className="text-[10px] font-semibold text-blue-600 ml-1.5 uppercase bg-blue-50 px-1.5 py-0.5 rounded">
                  v2.0
                </span>
              </div>
            </div>
          </div>

            {/* Module Switcher Tabs */}
            <nav className={`order-last sm:order-none w-full sm:w-auto sm:mr-auto sm:ml-8 grid ${({ 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4', 5: 'grid-cols-5' } as Record<number, string>)[tabCount] || 'grid-cols-3'} sm:flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl`}>
              <button
                onClick={navigateToProjects}
                className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-4 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer min-w-0 ${
                  currentModule === 'projects'
                    ? 'bg-white text-blue-600 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FolderKanban className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Projekty & Úkoly</span>
                <span className="sm:hidden">Projekty</span>
              </button>

              <button
                onClick={navigateToPlanner}
                className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-4 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer min-w-0 ${
                  currentModule === 'planner'
                    ? 'bg-white text-indigo-600 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5 text-indigo-600" />
                <span className="hidden sm:inline">Kalendář & Plánovač</span>
                <span className="sm:hidden">Kalendář</span>
              </button>

              {hasGifts && (
              <button
                onClick={navigateToChristmas}
                className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-4 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer min-w-0 ${
                  currentModule === 'christmas'
                    ? 'bg-white text-rose-600 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Gift className="w-3.5 h-3.5 text-rose-500" />
                <span>Dárky</span>
                {upcomingGiftCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 bg-rose-100 text-rose-700 text-[10px] rounded-full font-bold">
                    {upcomingGiftCount}
                  </span>
                )}
              </button>
              )}

              {showCookies && (
              <button
                onClick={() => { setCurrentModule('cookies'); setSelectedProject(null); }}
                className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-4 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer min-w-0 ${
                  currentModule === 'cookies'
                    ? 'bg-white text-orange-600 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Cookie className="w-3.5 h-3.5 text-orange-500" />
                <span>Cukroví</span>
              </button>
              )}

              {isFamily && (
                <button
                  onClick={navigateToFamily}
                  className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-4 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer min-w-0 ${
                    currentModule === 'family'
                      ? 'bg-white text-purple-600 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 text-purple-600" />
                  <span>Rodina</span>
                </button>
              )}
            </nav>

          {/* User profile & actions */}
          <div className="flex items-center gap-1.5 sm:gap-4">
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen(o => !o)}
                className="flex items-center gap-2.5 bg-slate-100/70 hover:bg-slate-200/70 p-1 sm:py-1.5 sm:px-3 rounded-full border border-slate-200/60 cursor-pointer"
                title={userProfile?.displayName || userProfile?.email || ''}
              >
                <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-bold uppercase">
                  {(userProfile?.displayName || userProfile?.email || 'U')[0]}
                </div>
                <span className="hidden sm:inline text-xs font-semibold text-slate-700 truncate max-w-[180px]">
                  {userProfile?.displayName || userProfile?.email}
                </span>
              </button>

              {accountMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setAccountMenuOpen(false)} />
                  <div className="absolute right-0 mt-2 w-72 z-50 bg-white rounded-xl border border-slate-200 shadow-lg p-4 space-y-3 text-sm">
                    <div>
                      <div className="font-bold text-slate-900 truncate">{userProfile?.displayName}</div>
                      <div className="text-xs text-slate-500">
                        {userProfile?.accountType === 'family' ? 'Rodinný účet' : 'Osobní účet'}
                        {userProfile?.familyRole === 'admin' && ' · admin rodiny'}
                        {userProfile?.familyRole === 'member' && ' · člen rodiny'}
                      </div>
                    </div>
                    {!userProfile?.familyId && userProfile?.familyRole !== 'member' && (
                      <div className="border-t border-slate-100 pt-3 space-y-2">
                        <p className="text-xs text-slate-500">
                          Založte rodinu: stanete se jejím adminem, budete moct vytvářet účty členům.
                          Škola i všechna vaše data zůstanou, jak jsou.
                        </p>
                        <button
                          type="button"
                          disabled={creatingFamily}
                          onClick={handleCreateFamily}
                          className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-lg disabled:opacity-50 cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" />
                          {creatingFamily ? 'Zakládám…' : 'Založit rodinu'}
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {pushStatus !== 'unsupported' && (
              <button
                onClick={handleTogglePush}
                disabled={pushBusy}
                title={pushStatus === 'enabled' ? 'Oznámení zapnutá (kliknutím vypnete)' : 'Zapnout oznámení na tomto zařízení'}
                className={`p-2 rounded-xl transition cursor-pointer disabled:opacity-50 ${
                  pushStatus === 'enabled'
                    ? 'text-blue-600 bg-blue-50 hover:bg-blue-100'
                    : 'text-slate-400 hover:text-blue-600 hover:bg-blue-50'
                }`}
              >
                {pushStatus === 'enabled' ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
              </button>
            )}

            <button
              onClick={logout}
              title="Odhlásit se"
              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {syncError && (
        <div className="bg-rose-50 border-b border-rose-200 text-rose-800 text-xs px-4 py-2 flex items-start justify-between gap-3">
          <span className="break-words">⚠️ {syncError}</span>
          <button onClick={() => setSyncError(null)} className="font-bold shrink-0 cursor-pointer" title="Skrýt">✕</button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col">
        {currentModule === 'family' && isFamily ? (
          <FamilyPanel />
        ) : currentModule === 'christmas' && hasGifts ? (
          <Gifts gifts={christmasGifts} occasions={giftOccasions} />
        ) : currentModule === 'cookies' && showCookies ? (
          <FamilyCookies cookies={familyCookies.filter(c => cookieSeasonOf(c) === cookieSeason)} />
        ) : currentModule === 'planner' ? (
          <PlannerCalendar
            events={calendarEvents}
            familyEvents={familyEvents}
            giftOccasions={hasGifts ? giftOccasions || [] : []}
            projectTasks={allProjectTasks}
            projects={projects}
          />
        ) : selectedProject ? (
          <ProjectDetail
            project={projects.find(p => p.id === selectedProject.id) || selectedProject}
            tasks={tasks}
            sections={sections}
            onBack={() => setSelectedProject(null)}
          />
        ) : (
          <Dashboard
            projects={projects}
            tasks={allProjectTasks}
            onSelectProject={(p) => setSelectedProject(p)}
          />
        )}
      </main>

      {/* Průvodce pro nové členy rodiny a novinky („Teď umíme i tohle!“) */}
      <RotationPrompt />
      {eventsSynced && <HolidayPrompts events={calendarEvents} family={family} />}
      {eventsSynced && <LibraryPrompts events={calendarEvents} onOpenCancel={(id) => {
        setCurrentModule('planner');
        setTimeout(() => window.dispatchEvent(new CustomEvent(PLANNER_SUBTAB_EVENT, { detail: 'planner' })), 50);
        setTimeout(() => window.dispatchEvent(new CustomEvent(OPEN_TUTORING_CANCEL_EVENT, { detail: id })), 150);
      }} />}
      <FamilyNotices
        familyCalendar={familyCalendar}
        onOpenPlanner={() => { setCurrentModule('planner'); setTimeout(() => window.dispatchEvent(new CustomEvent(PLANNER_SUBTAB_EVENT, { detail: 'planner' })), 50); }}
        onOpenProject={(id) => { setCurrentModule('projects'); setSelectedProject(projects.find(p => p.id === id) || null); }}
      />
      <MemberIntro familyLoaded={!!family} hasGifts={hasGifts} hasCookies={showCookies} hasSummaries={hasSummaries(userProfile, family)} familyName={family?.name} onGoTo={setCurrentModule} onBusyChange={setIntroBusy} />
      <FeedbackUpdates blocked={introBusy} onOpenFamily={() => setCurrentModule('family')} />

      <footer className="text-center text-[10px] text-slate-400 py-3">
        verze {__APP_VERSION__}
      </footer>
    </div>
  );
};

export default App;
