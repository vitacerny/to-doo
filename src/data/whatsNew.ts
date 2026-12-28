// Novinky pro členy rodiny („Teď umíme i tohle!“). Ukážou se po otevření aplikace členům (ne adminovi),
// kteří je ještě neviděli. Nejnovější položka je PRVNÍ; id musí být jedinečné a už se nemění.
// Při každé změně, která reálně něco změní i pro členy, sem přidej novou položku na začátek.
// Týká-li se novinka jen některých členů, nastav `audience` (komu se ukáže); ostatní ji přeskočí.

export interface WhatsNewEntry {
  id: string;
  date: string; // YYYY-MM-DD
  items: string[];
  audience?: NewsAudience; // chybí = všem členům
}

// Komu se novinka ukáže:
//   'rotation' = členům, jejichž rozvrh má hodiny střídané po týdnech (T1/T2/T3)
//   'cookies'  = členům, kterým admin zapnul záložku Cukroví
//   'gifts'    = členům, kterým admin zapnul záložku Dárky
//   'tutoring' = členům, kteří mají v plánovači doučování
//   'afternoonSchool' = členům, kterým opravdu chodí odpolední souhrn (schválené souhrny + zapnutý odpolední)
//                       a mají rozvrh v záložce Škola
export type NewsAudience = 'rotation' | 'cookies' | 'gifts' | 'tutoring' | 'afternoonSchool';

/** Co o členovi víme pro výběr novinek */
export interface NewsContext {
  rotation: boolean;
  cookies: boolean;
  gifts: boolean;
  tutoring: boolean;
  afternoonSchool: boolean;
}

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    id: '2026-12-28-darky-prilezitosti',
    date: '2026-12-28',
    audience: 'gifts',
    items: [
      "Dárky už nejsou jen na Vánoce: přidáš si narozeniny, svátek nebo cokoli jiného, klidně i bez dárku, a den oslavy doplníš později. Narozeniny a svátky se opakují každý rok a vidíš je i ve svém kalendáři.",
      "Nápady bez termínu si zapíšeš zvlášť a použiješ je, až se budou hodit.",
      "Po oslavě se příležitost sama přesune mezi Proběhlé. U nekoupených dárků vybereš, jestli je dát do nápadů, nebo zahodit.",
      "14 a 3 dny předem ti přijde připomínka, když ještě nemáš všechno koupené (se zapnutým zvonečkem).",
    ],
  },
  {
    id: '2026-12-28-hotove-projekty',
    date: '2026-12-28',
    items: [
      "Hotový projekt teď může ten, kdo ho založil, uzavřít tlačítkem „Označit projekt jako hotový“. Přesune se dolů mezi Hotové a jde kdykoli vrátit.",
      "Na kartě projektu hned vidíš, kolik úkolů už je splněných.",
    ],
  },
  {
    id: '2026-12-28-mazani-ukolu',
    date: '2026-12-28',
    items: [
      "Projekt nebo úkol teď může smazat jen ten, kdo ho založil. Upravovat úkoly můžou dál všichni z projektu. Starší úkoly maže ten, kdo založil projekt.",
    ],
  },
  {
    id: '2026-12-28-predani-akce',
    date: '2026-12-28',
    items: [
      "Když tě někdo označí u akce, po potvrzení okna s upozorněním ji můžeš sám upravit nebo zrušit – klikni na ni v kalendáři. Platí to pro nově založené akce.",
      "Když založíš akci jen pro ostatní, upravuješ ji ty, dokud ji někdo z nich nepotvrdí. Akci, která se týká i tebe, můžeš měnit pořád.",
      "Okno s upozorněním na akci se po jejím skončení už neukáže.",
    ],
  },
  {
    id: '2026-12-20-souhrn-tv-chemie',
    date: '2026-12-20',
    audience: 'afternoonSchool',
    items: [
      "Když máš druhý den tělocvik nebo chemii, odpolední souhrn ti to připomene – podle aktuálního rozvrhu i se suplováním.",
    ],
  },
  {
    id: '2026-12-20-prepinac-tydnu',
    date: '2026-12-20',
    items: [
      "V rozvrhu je přepínač týdnů teď hned nad tabulkou, ne až nad suplováním. U suplování se místo výčtu dnů ukazuje jen, do kdy platí.",
    ],
  },
  {
    id: '2026-12-20-cukrovi-sezona',
    date: '2026-12-20',
    audience: 'cookies',
    items: [
      "Záložka Cukroví je sezónní: po vánočních prázdninách zmizí a 1. 12. se zase objeví – s novým, prázdným seznamem. Letošní seznam se neztratí, admin ho má uložený.",
    ],
  },
  {
    id: '2026-12-20-odpovedi-na-zpetnou-vazbu',
    date: '2026-12-20',
    items: [
      "Admin ti teď může na zpětnou vazbu odpovědět – zeptat se na podrobnosti (odpovíš mu přímo v záložce Rodina dole), nebo vysvětlit, proč se něco měnit nebude. Přijde ti k tomu upozornění.",
      "Když admin tvou zpětnou vazbu vyřeší, appka ti to oznámí i s tím, co se změnilo. Pak to prosím vyzkoušej a v záložce Rodina dej vědět: Už v pořádku, Nic se nezměnilo, nebo Jiný problém.",
    ],
  },
  {
    id: '2026-12-21-priorita-zpetne-vazby',
    date: '2026-12-21',
    items: [
      "U zpětné vazby adminovi teď vybereš, jak moc to spěchá – u chyby „Hoří to“, „Nepříjemné“ nebo „Dá se vydržet“, u nápadu „Moc by se hodilo“, „Bylo by fajn“ nebo „Jen nápad“.",
    ],
  },
  {
    id: '2026-12-21-knihovna',
    date: '2026-12-21',
    audience: 'tutoring',
    items: [
      "Plánovač zná otevírací dobu knihovny (Volný výběr) i se svátky, Vánoci a zavíracími dny – doučování do knihovny v době, kdy má zavřeno, už nejde naplánovat.",
      "Když tvoje doučování v knihovně padne do doby, kdy má zavřeno, appka se tě až 14 dní předem zeptá, co s ním: zrušit, přesunout do kanclu (jen firemní), nebo jednorázově do kavárny. S oznámeními zapnutými přijde i upozornění na telefon.",
    ],
  },
  {
    id: '2026-12-21-rozvrh-navic',
    date: '2026-12-21',
    items: [
      "Hodina navíc pro celou třídu (např. třídnická hodina místo odpadlé) se v rozvrhu ukáže místo odpadlé hodiny.",
      "„Výuka zrušena“ na víc hodin je v rozvrhu jeden blok a ve změnách jeden řádek (např. „4. - 9. hod Výuka zrušena“); odjezd domů a doučování počítají s dřívějším koncem školy.",
    ],
  },
  {
    id: '2026-12-20-rozvrh-volno',
    date: '2026-12-20',
    items: [
      "V rozvrhu je o prázdninách a státních svátcích místo hodin jeden velký blok „Prázdniny“.",
      "Akce celé třídy ze změn v rozvrhu (např. „Obecná absence třídy“ nebo přednáška) se teď v rozvrhu ukážou jako zelený blok místo dané hodiny.",
    ],
  },
  {
    id: '2026-12-19-prazdniny',
    date: '2026-12-19',
    items: [
      "Prázdniny a státní svátky jsou teď vidět v kalendáři i v rozvrhu (jarní prázdniny podle týdne, který vybral admin rodiny).",
      "U opakované akce můžeš zaškrtnout „O prázdninách nikdy“. Když by akce bez toho vyšla na prázdniny, appka se pár dní předem zeptá, jak to bude.",
      "Kdo má doučování, jednou si vybere, jak to s ním má o prázdninách: nikdy, někdy (zeptá se před každými prázdninami), nebo co nejčastěji. Změnit to jde ve formuláři doučování.",
    ],
  },
  {
    id: '2026-12-19-ukoly',
    date: '2026-12-19',
    items: [
      "Úkoly v projektech si teď můžeš sám vzít tlačítkem „Vezmu si to“ (a když to nestihneš, zase vrátit). U úkolu jde nastavit, že ho může dělat víc lidí. Autor projektu dostane upozornění, když si někdo úkol vezme, a ty ho dostaneš, když ti někdo úkol přidělí.",
      "Opraveno: při přidávání lidí do projektu byla nabídka prázdná. Teď v ní uvidíš všechny z rodiny.",
    ],
  },
  {
    id: '2026-12-19-cukrovi',
    date: '2026-12-19',
    audience: 'cookies',
    items: [
      "Nová záložka Cukroví: společný seznam celé rodiny – přidáš druh cukroví a označíš, jak jste s ním daleko (Nápad → Suroviny máme → Pečeme → Upečeno). Vidí a mění ho všichni, komu ji admin zapnul.",
    ],
  },
  {
    id: '2026-12-17-navic',
    date: '2026-12-17',
    audience: 'rotation',
    items: [
      "Hodiny „navíc“ ze změn v rozvrhu se teď v rozvrhu správně ukážou (i místo odpadlé hodiny). U střídaných hodin T1/T2/T3 si appka podle nich sama zjistí, co je tento týden.",
    ],
  },
  {
    id: '2026-12-15-ucastnici',
    date: '2026-12-15',
    items: [
      "U akce v kalendáři teď označíš, koho se týká – sebe máš předvoleného, můžeš přidat další členy rodiny (i víc najednou). Označení dostanou upozornění (push, nebo při dalším otevření appky) a akci uvidí ve svém kalendáři i v souhrnech.",
    ],
  },
  {
    id: '2026-12-15-stridani',
    date: '2026-12-15',
    audience: 'rotation',
    items: [
      "Hodiny, které se střídají po týdnech (T1/T2/T3 – např. jeden týden fyzika, další chemie, pak biologie), už se nenabízejí jako skupiny. Appka se jednou zeptá, co máš tento týden, a další týdny dopočítá sama – v rozvrhu to jde kdykoliv opravit.",
    ],
  },
  {
    id: '2026-12-14-lucice',
    date: '2026-12-14',
    items: [
      "Při přidávání rozvrhu teď vybíráš i školu – kromě GHB i ZŠ Lučice (1. – 5. třída, bez změn v rozvrhu).",
    ],
  },
  {
    id: '2026-12-14-souhrny',
    date: '2026-12-14',
    items: [
      "Souhrny si teď zapínáš každý zvlášť (ranní, hlavní, odpolední) a sám si volíš, v kolik ti přijdou. Najedeš na ⓘ a uvidíš, co který souhrn dělá.",
    ],
  },
  {
    id: '2026-12-14-zpetna-vazba',
    date: '2026-12-14',
    items: [
      "V záložce Rodina můžeš poslat adminovi zpětnou vazbu – nápad na zlepšení nebo chybu k opravě.",
    ],
  },
  {
    id: '2026-12-14-jen-moje',
    date: '2026-12-14',
    items: [
      "V kalendáři je tlačítko „Zobrazit jen moje“ – schová události ostatních členů rodiny.",
    ],
  },
  {
    id: '2026-12-14-serie',
    date: '2026-12-14',
    items: [
      "Opakovanou událost teď zrušíš najednou: otevři ji a klikni na „Zrušit opakování“ (smaže tento a všechny další termíny).",
    ],
  },
  {
    id: '2026-12-13-rodina',
    date: '2026-12-13',
    items: [
      'U doučování v kalendáři teď vidíš, koho se týká a kde je (Knihovna / Kancl).',
      'Tvoje vlastní události se už nemůžou překrývat – události různých členů rodiny ano.',
      'Souhrny dne si můžeš zapnout v Plánovači → Souhrny (schvaluje admin).',
    ],
  },
];

export const LATEST_WHATS_NEW_ID = WHATS_NEW[0]?.id;

/** Novinky, které člen ještě neviděl (bez záznamu jen ta poslední) a které se ho týkají */
export function unseenWhatsNew(seenId: string | undefined, ctx: NewsContext): WhatsNewEntry[] {
  if (!WHATS_NEW.length || seenId === LATEST_WHATS_NEW_ID) return [];
  const idx = seenId ? WHATS_NEW.findIndex(e => e.id === seenId) : -1;
  const unseen = idx === -1 ? WHATS_NEW.slice(0, 1) : WHATS_NEW.slice(0, idx);
  return unseen.filter(e => !e.audience || ctx[e.audience]);
}

