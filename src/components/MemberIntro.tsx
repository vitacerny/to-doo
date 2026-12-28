import React, { useEffect, useState } from 'react';
import { Sparkles, ChevronRight, ChevronLeft, X, Calendar, GraduationCap, Newspaper, Gift, Cookie, Users, Bell, PartyPopper, Smartphone } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LATEST_WHATS_NEW_ID, NewsContext, unseenWhatsNew } from '../data/whatsNew';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { FamilyTimetable } from '../types';
import { fetchClassTimetable, getCachedRaw, hasRotation } from '../services/classTimetableService';

/** Co o členovi víme pro výběr novinek (např. jestli má v rozvrhu střídané hodiny T1/T2/T3) */
type LoadedNewsContext = Omit<NewsContext, 'cookies' | 'gifts' | 'afternoonSchool'> & { timetable: boolean };
async function loadNewsContext(uid: string): Promise<LoadedNewsContext> {
  const ctx: LoadedNewsContext = { rotation: false, tutoring: false, timetable: false };
  try {
    const t = await getDocs(query(collection(db, 'calendar_events'), where('userId', '==', uid), where('category', '==', 'tutoring'), limit(1)));
    ctx.tutoring = !t.empty;
  } catch (err) {
    console.warn('Novinky: doučování člena se nepodařilo zjistit:', err);
  }
  try {
    const snap = await getDoc(doc(db, 'family_timetables', uid));
    const t = snap.exists() ? (snap.data() as FamilyTimetable) : null;
    ctx.timetable = !!t;
    if (t?.classId && !t.builtIn) {
      const raw = getCachedRaw(t.classId) || await fetchClassTimetable(t.classId).catch(() => null);
      ctx.rotation = !!raw && hasRotation(raw);
    }
  } catch (err) {
    console.warn('Novinky: rozvrh člena se nepodařilo zjistit:', err);
  }
  return ctx;
}
import { isIos, isStandalone } from '../services/pushService';

// Nabídka instalace (Android / Chrome / Edge) – zachytíme ji hned po startu aplikace
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferredInstall: InstallPromptEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstall = e as InstallPromptEvent;
  });
}

const isAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

/** Po průvodci: „Chceš mít to-doo na ploše?“ a případně návod */
const InstallOffer: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [guide, setGuide] = useState<React.ReactNode | null>(null);

  const yes = async () => {
    if (deferredInstall) {
      try {
        await deferredInstall.prompt();
        await deferredInstall.userChoice;
      } catch { /* nic */ }
      deferredInstall = null;
      onClose();
      return;
    }
    if (isIos()) {
      setGuide(
        <ol className="list-decimal pl-5 space-y-1.5">
          <li>Otevři tuhle stránku v <strong>Safari</strong> (v jiném prohlížeči to na iPhonu nejde).</li>
          <li>Dole klepni na tlačítko <strong>Sdílet</strong> (čtverec se šipkou nahoru).</li>
          <li>Sjeď níž a zvol <strong>„Přidat na plochu“</strong>, pak vpravo nahoře <strong>Přidat</strong>.</li>
          <li>Na ploše najdeš ikonu to-doo – odteď appku otevírej přes ni.</li>
        </ol>
      );
    } else if (isAndroid()) {
      setGuide(
        <ol className="list-decimal pl-5 space-y-1.5">
          <li>V prohlížeči (Chrome) klepni vpravo nahoře na <strong>⋮</strong>.</li>
          <li>Zvol <strong>„Přidat na plochu“</strong> nebo <strong>„Instalovat aplikaci“</strong> a potvrď.</li>
          <li>Na ploše najdeš ikonu to-doo – odteď appku otevírej přes ni.</li>
        </ol>
      );
    } else {
      setGuide(
        <ol className="list-decimal pl-5 space-y-1.5">
          <li>V Chromu nebo Edge klikni vpravo v adresním řádku na ikonu <strong>instalace</strong> (monitor se šipkou / ⊕).</li>
          <li>Případně v menu <strong>⋯ / ⋮</strong> zvol <strong>„Instalovat to-doo“</strong> (v Chromu pod „Uložit a sdílet“).</li>
          <li>Appka se pak otevírá ve vlastním okně a najdeš ji v nabídce Start.</li>
        </ol>
      );
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-[60] p-3 sm:p-5 flex justify-center pointer-events-none">
      <div className="pointer-events-auto bg-white max-w-md w-full rounded-2xl shadow-2xl border-2 border-indigo-200 p-5 space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-300">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 flex items-center justify-center shrink-0">
            <Smartphone className="w-6 h-6 text-indigo-600" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900">
            {guide ? 'Jak na to' : 'Chceš mít to-doo na ploše?'}
          </h3>
        </div>
        {guide ? (
          <>
            <div className="text-sm text-slate-600">{guide}</div>
            <button onClick={onClose} className="w-full py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer">
              Hotovo
            </button>
          </>
        ) : (
          <>
            <p className="text-sm text-slate-600">Otevřeš ho pak jedním klepnutím jako normální aplikaci (a na iPhonu ti budou chodit i oznámení).</p>
            <div className="flex gap-2">
              <button onClick={onClose} className="flex-1 py-2 rounded-xl border border-slate-200 text-slate-600 text-sm font-bold hover:bg-slate-50 cursor-pointer">
                Teď ne
              </button>
              <button onClick={yes} className="flex-1 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer">
                Ano
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export const PLANNER_SUBTAB_EVENT = 'todoo:planner-subtab';
export type AppModule = 'projects' | 'planner' | 'christmas' | 'cookies' | 'family';

interface Step {
  icon: React.ReactNode;
  title: string;
  text: string;
  module?: AppModule;
  subTab?: 'school' | 'planner' | 'summaries';
}

/**
 * Pro členy rodiny (ne admina):
 *  - po prvním přihlášení krátký průvodce aplikací (přepíná záložky a vysvětluje je),
 *  - později okno „Teď umíme i tohle!“ s novinkami, které ještě neviděli.
 */
export const MemberIntro: React.FC<{
  /** Bez načtené rodiny se neví, které záložky člen má – novinky počkají */
  familyLoaded: boolean;
  hasGifts: boolean;
  hasCookies: boolean;
  hasSummaries: boolean;
  familyName?: string;
  onGoTo: (m: AppModule) => void;
  /** Ukazuje (nebo ještě načítá) průvodce / novinky – další okna (např. „Vyřešeno“) mají počkat */
  onBusyChange?: (busy: boolean) => void;
}> = ({ familyLoaded, hasGifts, hasCookies, hasSummaries, familyName, onGoTo, onBusyChange }) => {
  const { userProfile, updateMyProfile } = useAuth();
  const [step, setStep] = useState(0);
  const [closed, setClosed] = useState(false);
  const [askInstall, setAskInstall] = useState(false);

  const isMember = userProfile?.familyRole === 'member';
  const showTour = isMember && !userProfile?.introSeen && !closed;
  // Novinky se ukážou, až víme, které se člena týkají
  const [newsCtx, setNewsCtx] = useState<LoadedNewsContext | null>(null);
  const wantsNews = isMember && !!userProfile?.introSeen && userProfile?.whatsNewSeen !== LATEST_WHATS_NEW_ID;
  useEffect(() => {
    if (!wantsNews || !userProfile?.uid || newsCtx) return;
    let cancelled = false;
    loadNewsContext(userProfile.uid).then(c => { if (!cancelled) setNewsCtx(c); });
    return () => { cancelled = true; };
  }, [wantsNews, userProfile?.uid, newsCtx]);
  const news = wantsNews && newsCtx && familyLoaded && !closed ? unseenWhatsNew(userProfile?.whatsNewSeen, {
    ...newsCtx,
    cookies: hasCookies,
    gifts: hasGifts,
    // odpolední souhrn opravdu chodí: souhrny schválené adminem a odpolední zapnutý s časem
    afternoonSchool: newsCtx.timetable && hasSummaries && !!userProfile?.summarySettings?.afternoon?.enabled
      && /^\d{1,2}:\d{2}$/.test(userProfile?.summarySettings?.afternoon?.time || ''),
  }) : [];

  const steps: Step[] = [
    {
      icon: <Sparkles className="w-6 h-6 text-indigo-600" />,
      title: `Vítej, ${userProfile?.displayName || ''}!`,
      text: `Jsi v rodině${familyName ? ` „${familyName}“` : ''}. Za minutku ti ukážu, co tu najdeš.`,
      module: 'planner',
    },
    {
      icon: <Calendar className="w-6 h-6 text-indigo-600" />,
      title: 'Kalendář',
      text: 'Tady si plánuješ události. U každé zvolíš, jestli ji uvidí všichni, nebo jen ty. Vidíš i události ostatních (s jejich jménem), měnit je ale nemůžeš. Tvoje události se nesmí překrývat.',
      module: 'planner',
      subTab: 'planner',
    },
    {
      icon: <GraduationCap className="w-6 h-6 text-indigo-600" />,
      title: 'Škola',
      text: 'Rozvrhy všech v rodině, i se suplováním z Bakalářů. Svůj rozvrh přidáš tlačítkem „Přidat rozvrh“ – vybereš třídu a skupiny. Písemky a úkoly vidíš jen u svého rozvrhu.',
      module: 'planner',
      subTab: 'school',
    },
    {
      icon: <Newspaper className="w-6 h-6 text-indigo-600" />,
      title: 'Souhrny',
      text: hasSummaries
        ? 'Ranní, hlavní a odpolední přehled dne. Souhrny máš povolené – tady si vybereš, které chceš a v kolik ti mají chodit.'
        : 'Ranní, hlavní a odpolední přehled dne. Zapneš je tlačítkem „Zapnout souhrny“, schválit je musí admin rodiny.',
      module: 'planner',
      subTab: 'summaries',
    },
    ...(hasGifts ? [{
      icon: <Gift className="w-6 h-6 text-rose-500" />,
      title: 'Dárky',
      text: 'Tvůj soukromý seznam dárků k narozeninám, svátkům, Vánocům i jiným příležitostem. Nikdo jiný ho nevidí – ani admin.',
      module: 'christmas' as AppModule,
    }] : []),
    ...(hasCookies ? [{
      icon: <Cookie className="w-6 h-6 text-orange-500" />,
      title: 'Cukroví',
      text: 'Společný seznam cukroví celé rodiny – co upečeme a jak jsme daleko. Přidávat a měnit ho můžeš ty i ostatní.',
      module: 'cookies' as AppModule,
    }] : []),
    {
      icon: <Users className="w-6 h-6 text-indigo-600" />,
      title: 'Rodina',
      text: 'Kód rodiny a všichni členové. Když zapomeneš heslo, zeptej se admina rodiny.',
      module: 'family',
    },
    {
      icon: <Bell className="w-6 h-6 text-indigo-600" />,
      title: 'Oznámení',
      text: 'Zvonečkem nahoře zapneš oznámení na tomhle zařízení. A to je vše – užij si to!',
      module: 'planner',
      subTab: 'planner',
    },
  ];

  const current = steps[Math.min(step, steps.length - 1)];

  // Přepnutí na záložku, o které krok mluví
  useEffect(() => {
    if (!showTour) return;
    if (current.module) onGoTo(current.module);
    if (current.subTab) {
      const sub = current.subTab;
      // podzáložky má Plánovač – počkáme, až se po přepnutí vykreslí
      setTimeout(() => window.dispatchEvent(new CustomEvent(PLANNER_SUBTAB_EVENT, { detail: sub })), 50);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, showTour]);

  const finishTour = () => {
    setClosed(true);
    if (!isStandalone()) setAskInstall(true);
    // novinky z doby před příchodem do rodiny nový člen vidět nepotřebuje
    // kdo měl Dárky už v průvodci, nepotřebuje o nich později zvláštní vysvětlení
    updateMyProfile({ introSeen: true, whatsNewSeen: LATEST_WHATS_NEW_ID, ...(hasGifts ? { giftsIntroSeen: true } : {}), ...(hasCookies ? { cookiesIntroSeen: true } : {}) })
      .catch(err => console.warn(err));
  };

  // Dárky povolené až po průvodci: jednou krátce vysvětlit, k čemu jsou
  const [giftsClosed, setGiftsClosed] = useState(false);
  const showGiftsIntro = isMember && hasGifts && !!userProfile?.introSeen && !userProfile?.giftsIntroSeen && !giftsClosed && !askInstall;
  const closeGiftsIntro = (open: boolean) => {
    setGiftsClosed(true);
    if (open) onGoTo('christmas');
    updateMyProfile({ giftsIntroSeen: true }).catch(err => console.warn(err));
  };

  // Cukroví zapnuté až po průvodci: jednou krátce vysvětlit (pokud to už neřekly novinky)
  const [cookiesClosed, setCookiesClosed] = useState(false);
  const showCookiesIntro = isMember && hasCookies && !!userProfile?.introSeen && !userProfile?.cookiesIntroSeen && !cookiesClosed && !askInstall;
  const closeCookiesIntro = (open: boolean) => {
    setCookiesClosed(true);
    if (open) onGoTo('cookies');
    updateMyProfile({ cookiesIntroSeen: true }).catch(err => console.warn(err));
  };

  const busy = !userProfile || askInstall || showTour || showGiftsIntro || showCookiesIntro
    || (wantsNews && !closed && (!newsCtx || !familyLoaded || news.length > 0));
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  const closeNews = () => {
    setClosed(true);
    const toldCookies = news.some(n => n.audience === 'cookies');
    if (toldCookies) setCookiesClosed(true);
    updateMyProfile({ whatsNewSeen: LATEST_WHATS_NEW_ID, ...(toldCookies ? { cookiesIntroSeen: true } : {}) }).catch(err => console.warn(err));
  };

  if (askInstall) return <InstallOffer onClose={() => setAskInstall(false)} />;

  if (showTour) {
    const last = step >= steps.length - 1;
    return (
      <div className="fixed inset-x-0 bottom-0 z-[60] p-3 sm:p-5 flex justify-center pointer-events-none">
        <div className="pointer-events-auto bg-white max-w-md w-full rounded-2xl shadow-2xl border-2 border-indigo-200 p-5 space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-indigo-50 flex items-center justify-center shrink-0">{current.icon}</div>
              <h3 className="text-base font-extrabold text-slate-900">{current.title}</h3>
            </div>
            <button onClick={finishTour} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer" title="Přeskočit průvodce">
              <X className="w-5 h-5" />
            </button>
          </div>
          <p className="text-sm text-slate-600">{current.text}</p>
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex gap-1">
              {steps.map((_, i) => (
                <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? 'w-5 bg-indigo-600' : 'w-1.5 bg-slate-300'}`} />
              ))}
            </div>
            <div className="flex gap-1.5">
              {step > 0 && (
                <button onClick={() => setStep(s => s - 1)} className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer" title="Zpět">
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={() => (last ? finishTour() : setStep(s => s + 1))}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer"
              >
                {last ? 'Hotovo' : 'Další'} {!last && <ChevronRight className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (news.length > 0) {
    return (
      <div className="fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white max-w-md w-full rounded-3xl shadow-2xl border border-slate-200 p-6 space-y-4 animate-in fade-in zoom-in-95 duration-200">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-50 flex items-center justify-center shrink-0">
              <PartyPopper className="w-6 h-6 text-amber-500" />
            </div>
            <h3 className="text-lg font-extrabold text-slate-900">Teď umíme i tohle!</h3>
          </div>
          <ul className="space-y-2 max-h-[50vh] overflow-y-auto">
            {news.flatMap(n => n.items).map((it, i) => (
              <li key={i} className="flex gap-2 text-sm text-slate-700">
                <Sparkles className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                <span>{it}</span>
              </li>
            ))}
          </ul>
          <button onClick={closeNews} className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer">
            Super, díky!
          </button>
        </div>
      </div>
    );
  }

  if (showCookiesIntro) {
    return (
      <div className="fixed inset-x-0 bottom-0 z-[60] p-3 sm:p-5 flex justify-center pointer-events-none">
        <div className="pointer-events-auto bg-white max-w-md w-full rounded-2xl shadow-2xl border-2 border-orange-200 p-5 space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-orange-50 flex items-center justify-center shrink-0">
              <Cookie className="w-6 h-6 text-orange-500" />
            </div>
            <h3 className="text-base font-extrabold text-slate-900">Máš novou záložku Cukroví</h3>
          </div>
          <p className="text-sm text-slate-600">
            Společný seznam cukroví celé rodiny – jaký druh upečeme a jestli je to zatím nápad, nebo už se peče či je hotovo. Vidí a mění ho všichni, komu ji admin zapnul.
          </p>
          <div className="flex gap-2">
            <button onClick={() => closeCookiesIntro(false)} className="flex-1 py-2 rounded-xl border border-slate-200 text-slate-600 text-sm font-bold hover:bg-slate-50 cursor-pointer">
              Rozumím
            </button>
            <button onClick={() => closeCookiesIntro(true)} className="flex-1 py-2 rounded-xl bg-orange-500 text-white text-sm font-bold hover:bg-orange-600 cursor-pointer">
              Ukázat Cukroví
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (showGiftsIntro) {
    return (
      <div className="fixed inset-x-0 bottom-0 z-[60] p-3 sm:p-5 flex justify-center pointer-events-none">
        <div className="pointer-events-auto bg-white max-w-md w-full rounded-2xl shadow-2xl border-2 border-rose-200 p-5 space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-rose-50 flex items-center justify-center shrink-0">
              <Gift className="w-6 h-6 text-rose-500" />
            </div>
            <h3 className="text-base font-extrabold text-slate-900">Máš novou záložku Dárky</h3>
          </div>
          <p className="text-sm text-slate-600">
            Tvůj soukromý seznam dárků k narozeninám, svátkům, Vánocům i jiným příležitostem – komu co dáš, za kolik a jestli je to zatím nápad, nebo už koupené a zabalené. Nikdo jiný ho nevidí, ani admin.
          </p>
          <div className="flex gap-2">
            <button onClick={() => closeGiftsIntro(false)} className="flex-1 py-2 rounded-xl border border-slate-200 text-slate-600 text-sm font-bold hover:bg-slate-50 cursor-pointer">
              Rozumím
            </button>
            <button onClick={() => closeGiftsIntro(true)} className="flex-1 py-2 rounded-xl bg-rose-500 text-white text-sm font-bold hover:bg-rose-600 cursor-pointer">
              Ukázat Dárky
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
