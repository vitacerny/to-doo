import type { RotationAnchor } from '../data/schoolTimetable';
export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  // osobní = můj účet (rozvrh 8.A, změny z Bakalářů, odjezd domů); rodinný = bez školního rozvrhu.
  // Starší účty bez hodnoty se berou jako osobní.
  accountType?: AccountType;
  // Třída pro rozvrh a suplování (jen osobní účet):
  //   chybí (undefined) = původní účet s ručně opsaným rozvrhem 8.A,
  //   null = nový osobní účet, který ještě třídu nezvolil.
  schoolClass?: SchoolClassRef | null;
  schoolRotation?: RotationAnchor; // co má student tento týden u střídaných hodin T1/T2/T3
  schoolGroups?: string[]; // zkratky skupin z rozvrhu Bakalářů (semináře, jazyky, TV …)
  // Rodina (jen rodinný účet): admin = kdo rodinu založil, member = účet, který admin vytvořil
  familyId?: string; // = kód rodiny (id dokumentu v kolekci families)
  familyRole?: 'admin' | 'member';
  username?: string; // přihlašovací jméno člena rodiny
  introSeen?: boolean; // člen rodiny už prošel úvodním průvodcem
  familyDisplayName?: string; // jméno, pod kterým ho vidí rodina (např. domácí forma); v účtu zůstává displayName
  giftsIntroSeen?: boolean; // člen už ví, k čemu je záložka Dárky (v průvodci nebo po pozdějším povolení)
  cookiesIntroSeen?: boolean; // člen už ví, k čemu je záložka Cukroví
  whatsNewSeen?: string; // id poslední viděné novinky („Teď umíme i tohle!“)
  // Člen rodiny: které souhrny chce a v kolik (admin má pevné časy podle svého dne)
  summarySettings?: SummarySettings;
  // Prázdniny: jak to má s doučováním (platí pro všechna jeho doučování)
  tutoringHolidayMode?: TutoringHolidayMode;
  // Rozhodnutí před konkrétními prázdninami: 'idBloku|tutoring' nebo 'idBloku|idSérie' -> keep / cancel
  holidayDecisions?: Record<string, 'keep' | 'cancel'>;
  firstLoginAt?: string; // člen rodiny: první přihlášení do appky (ISO); chybí = ještě se nepřihlásil
  lastActiveAt?: string; // člen rodiny: kdy naposledy otevřel appku (ISO, s přesností asi na hodinu)
  librarySnooze?: Record<string, string>; // okno „knihovna má zavřeno“ odložené do zítřka: id hodiny → den odložení (platí na všech zařízeních)
  // Jarní prázdniny účtu bez rodiny ('2026-2027' -> začátek týdne); v rodině je volí admin
  springBreak?: Record<string, string>;
}

// never = o prázdninách nikdy (hodiny ze série se zruší), sometimes = před prázdninami se zeptá,
// often = co nejčastěji (hodiny zůstanou)
export type TutoringHolidayMode = 'never' | 'sometimes' | 'often';

export interface Family {
  id: string; // kód rodiny, např. 'K7P2QX' (zadává se při přihlášení člena)
  name: string;
  adminUid: string;
  createdAt: string;
  giftsMembers?: string[]; // členové, kterým admin zapnul záložku Dárky (admin ji má vždy)
  summariesMembers?: string[]; // členové se zapnutými souhrny dne (admin je má vždy)
  cookiesMembers?: string[]; // členové, kterým admin zapnul záložku Cukroví (výchozí nikdo)
  cookiesAdminOff?: boolean; // admin si záložku Cukroví vypnul (jinak ji má)
  springBreak?: Record<string, string>; // jarní prázdniny rodiny: '2026-2027' -> začátek týdne (volí admin)
}

// Zpětná vazba člena rodiny adminovi (kolekce family_feedback)
export type FeedbackKind = 'idea' | 'bug';
export type FeedbackPriority = 1 | 2 | 3; // 1 = nejvyšší (u chyby „Hoří to“)
// Zpráva ve vlákně zpětné vazby: otázka admina, odpověď člena, nebo vysvětlení admina, proč se nic měnit nebude
export interface FeedbackMessage {
  by: 'admin' | 'member';
  type: 'question' | 'answer' | 'explanation';
  text: string;
  at: string;
}
// Co se má členovi ukázat dole v záložce Rodina (vysvětlení / vyřešeno). Zmizí týden po `at`;
// když člen appku za ten týden neotevřel, tak 24 h od prvního otevření (`firstSeenAt`).
export interface FeedbackMemberNotice {
  type: 'explanation' | 'resolved';
  at: string;
  firstSeenAt?: string;
  popupShown?: boolean; // okno „Vyřešeno“ už člen viděl
}
export interface FamilyFeedback {
  id: string;
  familyId: string;
  adminUid: string;
  fromUid: string;
  fromName: string;
  kind: FeedbackKind;
  priority?: FeedbackPriority; // nastaví autor; starší položky ji nemají (řadí se jako střední)
  order?: number; // ruční pořadí od admina (přetažením); stejné měřítko jako čas odeslání v ms
  text: string;
  createdAt: string;
  done: boolean; // admin označil jako vyřešené
  doneAt?: string; // kdy to vyřešil (podle toho se řadí seznam vyřešených)
  rejected?: boolean; // admin vysvětlil, proč se to dělat nebude (done = true)
  thread?: FeedbackMessage[];
  awaitingAnswer?: boolean; // admin položil otázku a člen ještě neodpověděl
  resolutionNote?: string; // co se změnilo (admin při označení jako vyřešené, nepovinné)
  memberNotice?: FeedbackMemberNotice;
  memberReaction?: 'fixed' | 'unchanged' | 'other'; // člen po vyřešení: už v pořádku / nic se nezměnilo / jiný problém
  reactionAt?: string;
  reopenedByMember?: boolean; // člen hlásí „Nic se nezměnilo“ – vráceno mezi nevyřešené
  relatedTo?: string; // „Jiný problém“: navazuje na tuto zpětnou vazbu
}

export type SummaryType = 'morning' | 'main' | 'afternoon';
export type SummarySettings = Partial<Record<SummaryType, { enabled: boolean; time: string }>>;

// Žádost člena o zapnutí souhrnů (kolekce summary_requests, id = uid člena) – schvaluje admin
export interface SummaryRequest {
  uid: string;
  familyId: string;
  adminUid: string; // admin rodiny – podle něj si admin žádosti načte
  displayName: string;
  createdAt: string;
}

// Rozvrh člena rodiny (kolekce family_timetables, id dokumentu = uid člena; každý má nejvýš jeden)
export interface FamilyTimetable {
  ownerUid: string;
  ownerName: string;
  familyId: string;
  builtIn?: boolean; // ručně opsaný rozvrh 8.A původního účtu (admin)
  classId?: string;
  className: string;
  groups: string[];
  rotation?: RotationAnchor; // střídané hodiny T1/T2/T3: co má člen v daném týdnu
  createdBy: string;
  updatedAt: string;
}

// Přihlašovací údaje člena – čte je jen admin rodiny (families/{id}/members/{uid})
export interface FamilyMemberSecret {
  uid: string;
  username: string;
  displayName: string;
  password: string;
  createdAt: string;
}

export type AccountType = 'personal' | 'family';

export interface SchoolClassRef {
  id: string; // id třídy ve veřejném rozvrhu Bakalářů (např. '13')
  name: string; // např. '8.A'
}

export interface Project {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  members: string[]; // list of user uids
  done?: boolean; // zakladatel projekt uzavřel (v přehledu je mezi „Hotové“)
  doneAt?: string;
  createdAt: string;
}

export interface Section {
  id: string;
  projectId: string;
  name: string;
  order: number;
}

export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface Task {
  id: string;
  projectId: string;
  sectionId: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  deadline?: string; // YYYY-MM-DD
  assigneeId?: string; // první řešitel (starší úkoly mají jen tohle pole)
  assigneeIds?: string[]; // kdo úkol dělá (vzal si ho sám, nebo mu ho někdo přidělil)
  createdBy?: string; // kdo úkol založil – jen ten ho smí smazat (starší úkoly bez záznamu maže zakladatel projektu)
  multiAssign?: boolean; // úkol si může vzít víc lidí (jinak jen jeden)
  order: number;
  subtasks: Subtask[];
  createdAt: string;
  updatedAt: string;
}

// Cukroví: společný seznam celé rodiny (kolekce family_cookies)
export type CookieStatus = 'idea' | 'ingredients' | 'baking' | 'baked';

export interface FamilyCookie {
  id: string;
  familyId: string;
  title: string;            // druh cukroví (např. Vanilkové rohlíčky)
  status: CookieStatus;     // Nápad, Suroviny máme, Pečeme, Upečeno
  notes?: string;           // recept, odkaz, kolik plechů …
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  season?: string;          // Vánoce kterého roku ('2026'); starší záznamy ho nemají (podle createdAt)
}

export type GiftStatus = 'idea' | 'to_buy' | 'bought' | 'wrapped';

export interface ChristmasGift {
  id: string;
  userId: string;
  recipient: string;        // Komu (např. Máma, Petr, Babička)
  title: string;            // Co za dárek (např. Knížka, Svetr)
  price?: number;           // Orientační / reálná cena v Kč
  status: GiftStatus;       // Nápad, Koupit, Koupeno, Zabaleno
  link?: string;            // Odkaz na e-shop
  notes?: string;           // Poznámka / velikost / barva
  // Ke které příležitosti dárek patří (viz services/giftOccasions.ts):
  // '' = nápad bez termínu, chybí = starší dárek z doby jen vánočního seznamu (Vánoce 2026)
  occasionId?: string;
  occasionYear?: number;    // ročník opakované příležitosti; 0 = jednorázová
  createdAt: string;
}

export type GiftOccasionType = 'birthday' | 'nameday' | 'christmas' | 'other';

// Příležitost k dárkům (kolekce gift_occasions, vidí ji jen vlastník). Vánoce má každý automaticky (nejsou v databázi).
export interface GiftOccasion {
  id: string;
  userId: string;
  type: GiftOccasionType;
  person: string;           // koho se týká (u 'other' může být prázdné)
  title?: string;           // název u 'other' (svatba, výročí…)
  monthDay?: string;        // MM-DD: opakuje se každý rok (narozeniny, svátek)
  date?: string;            // YYYY-MM-DD: jednorázová
  celebrations?: Record<string, string>; // den oslavy podle ročníku ('0' u jednorázové)
  deleted?: boolean;        // smazaná, ale zůstává kvůli proběhlým dárkům
  createdAt: string;
}

// 'unavailable' = blok "Nemůžu": čas, kdy nesmí být naplánováno doučování (např. musím být doma)
export type EventCategory = 'event' | 'task' | 'meeting' | 'tutoring' | 'reminder' | 'personal' | 'unavailable';

export type TutoringType = 'private' | 'company'; // soukromé / firma
export type TutoringPlace = 'library' | 'office' | 'cafe'; // knihovna / kancl / kavárna (jen jednorázová nouzovka)
export const TUTORING_PLACE_LABEL: Record<TutoringPlace, string> = { library: 'Knihovna', office: 'Kancl', cafe: 'Kavárna' };
export type TutoringGoal = 'exam' | 'continuous'; // přijímačkové / průběžné

export type TutoringStatus = 
  | 'unprepared'                 // "nepřipraveno"
  | 'prepared'                   // "připraveno"
  | 'unrecorded'                 // "nezapsáno" (firma po skončení hodiny)
  | 'recorded'                   // "zapsáno" (firma)
  | 'late_excused_unrecorded'    // "omluveno pozdě - nezapsáno" (firma)
  | 'late_excused_recorded'      // "omluveno pozdě - zapsáno" (firma)
  | 'unpaid'                     // "nezaplaceno" (soukromé po skončení hodiny)
  | 'paid';                      // "zaplaceno" (soukromé)

export interface TutoringDetails {
  studentColor: string; // např. "modrá", "červená", "zelená"
  type: TutoringType;
  place: TutoringPlace;
  subject: string; // "M", "ČJ", nebo vlastní
  goal?: TutoringGoal; // přijímačkové / průběžné
  sequencePattern?: string[]; // např. ["M", "ČJ"] pro střídání
  sequenceIndex?: number; // pořadí v sérii (0, 1, 2...)
  status?: TutoringStatus; // stav lekce (nepřipraveno, připraveno, ...)
  preparedNote?: string; // co mám připraveno (povinné min. 3 znaky při přepnutí na 'prepared')
  targetPreparationNote?: string; // co si chci připravit (volitelné u stavu 'unprepared')
}

export interface PendingCompensation {
  id: string;
  userId: string;
  studentColor: string;
  originalDate: string;
  originalSubject: string;
  type: TutoringType;
  place: TutoringPlace;
  goal?: TutoringGoal;
  sequencePattern?: string[];
  recurringSeriesId?: string;
  cancelledAt: string;
  pendingUpload?: boolean; // jen lokálně: ještě nepotvrzeno databází
}

export interface CalendarEvent {
  id: string;
  userId: string;
  title: string;
  description?: string;
  date: string; // YYYY-MM-DD
  startTime?: string; // HH:mm (např. "09:30")
  endTime?: string; // HH:mm (např. "11:00")
  color: string; // 'blue' | 'indigo' | 'purple' | 'emerald' | 'amber' | 'rose'
  category: EventCategory;
  tutoring?: TutoringDetails;
  recurringSeriesId?: string; // ID série opakování
  skipHolidays?: boolean; // „O prázdninách nikdy“ – termíny série o prázdninách a svátcích se ruší
  isDone?: boolean;
  createdAt: string;
  updatedAt?: string; // ISO čas poslední ruční změny – při synchronizaci mezi zařízeními vyhrává novější verze
  pendingUpload?: boolean; // jen lokálně: vytvořeno na tomto zařízení a ještě nepotvrzeno databází
  // Viditelnost v rodině: 'family' (výchozí, i u starších událostí) / 'private' = jen pro mě.
  // Doučování vidí rodina vždy, ale jen jako obsazený čas a místo.
  visibility?: EventVisibility;
  // Koho z rodiny se akce týká (uid). Chybí = jen autora (starší události, doučování, „Nemůžu“).
  participants?: string[];
  // Označení, kteří akci potvrdili v okně upozornění – smí ji upravovat (viz services/eventAccess.ts).
  editors?: string[];
  // jen lokálně: událost jiného člena rodiny (měnit ji smí jen ten, kdo ji potvrdil)
  familyOwnerName?: string;
  sharedSource?: { docId: string; eventId: string; title: string }; // jen lokálně: odkud událost pochází
}

// Upozornění pro člena rodiny, kterého někdo označil u akce (kolekce family_notices).
// V appce se ukáže při nejbližším otevření, push pošle serverový běh (pushed).
// Co se s úkolem stalo: vzal si ho / vrátil ho / přidělil ho adresátovi
export type TaskNoticeAction = 'claimed' | 'released' | 'assigned';

export interface FamilyNotice {
  id: string;
  familyId: string;
  toUid: string;
  fromUid: string;
  fromName: string;
  // 'event' (výchozí) = označení u akce v kalendáři, 'task' = úkol v projektu
  kind?: 'event' | 'task' | 'feedback';
  // u zpětné vazby: členovi od admina (question / explanation / resolved), adminovi od člena (new / answer / unchanged)
  feedbackType?: 'question' | 'explanation' | 'resolved' | 'new' | 'answer' | 'unchanged';
  feedbackId?: string;
  title: string;
  date?: string; // u akce
  lastDate?: string; // u opakované akce poslední termín
  eventId?: string; // u jednorázové akce: id v calendar_events
  seriesId?: string; // u opakované akce: id série
  projectId?: string; // u úkolu
  projectName?: string;
  taskAction?: TaskNoticeAction;
  startTime?: string;
  endTime?: string;
  recurring?: boolean;
  changed?: boolean; // přidán k už existující akci
  createdAt: string;
  seen: boolean;
  pushed: boolean;
}

export type EventVisibility = 'family' | 'private';

// Sdílená kopie události pro rodinu (kolekce family_calendar, id = `${ownerUid}_${eventId}`).
// Zapisuje ji jen vlastník; u doučování obsahuje jen čas a místo.
export interface FamilyCalendarEntry {
  familyId: string;
  ownerUid: string;
  ownerName: string;
  eventId: string;
  kind: 'event' | 'busy';
  date: string;
  startTime?: string;
  endTime?: string;
  title?: string;
  description?: string;
  color?: string;
  category?: EventCategory;
  isDone?: boolean;
  place?: TutoringPlace; // jen u 'busy' (doučování)
  participants?: string[]; // koho se akce týká
  editors?: string[]; // kdo z označených akci potvrdil a smí ji upravovat
  recurringSeriesId?: string; // jen u akcí s označenými členy
  visibility?: EventVisibility; // 'private' = uvidí jen označení
}

export type SchoolEventItemType = 'exam' | 'oral_exam' | 'homework'; // písemka | zkoušení | domácí úkol

export type StudyIntensity = 'none' | 'commute_school' | 'home'; // není potřeba | v autobuse/ve škole | doma

export interface SchoolLessonEvent {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD
  period: number; // 0 - 9
  subject: string; // MA, CJ, AJ...
  type: SchoolEventItemType; // 'exam' | 'oral_exam' | 'homework'
  studyIntensity?: StudyIntensity; // jak moc se učit (pro písemku)
  title: string; // Popis / látka / téma
  note?: string; // Doplňující poznámka
  isDone?: boolean; // Splněno / naučeno / odevzdáno
  createdAt: string;
  updatedAt?: string; // poslední změna – novější verze vyhrává při synchronizaci
  pendingUpload?: boolean; // jen lokálně: ještě nepotvrzeno databází
}

export type SummaryLevel = 'red' | 'yellow' | 'green' | 'info'; // info = odjezd domů

export interface SummaryItem {
  level: SummaryLevel;
  kind: 'exam' | 'tutoring' | 'event' | 'departure';
  time?: string;
  text: string;
}

// Souhrn dne (ranní / hlavní / odpolední) – připravuje GitHub Action, kolekce daily_summaries
export interface DailySummary {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD
  type: 'morning' | 'main' | 'afternoon';
  items: SummaryItem[];
  createdAt: string;
}


