import {
  getActiveLesson,
  getActiveTimetable,
  getActiveClassName,
  getActiveCacheId,
  TimetableLesson,
  getUserGroupTokens,
  getUserSubjects,
  activeScheduleHasChanges,
  RotationAnchor,
  weekStartOf
} from '../data/schoolTimetable';

// class-event = akce celé třídy přes celý řádek tabulky („6. hod Obecná absence třídy“, „1. - 3. hod Přednáška“)
export type ChangeKind = 'cancel' | 'move' | 'swap' | 'merge' | 'change' | 'substitute' | 'extra' | 'class-event' | 'other';

export interface SchoolSubstitutionChange {
  period: number;
  periodTime: string;
  subject: string;
  group: string;
  room: string;
  changeType: string; // e.g. "odpadá", "supluje", "přesun", "změna učebny"
  substitute: string; // suplující učitel / poznámka
  originalTeacher: string; // původní učitel
  kind: ChangeKind; // klasifikace změny
  direction?: 'in' | 'out'; // '<<' = hodina přichází sem, '>>' = hodina odchází odsud
  linkedDate?: string; // u přesunu/výměny: datum protější hodiny (D.M.YYYY)
  linkedPeriod?: number; // u přesunu/výměny: protější hodina
  date?: string; // datum, kterého se změna týká (D.M.YYYY)
  periodTo?: number; // u akce celé třídy přes víc hodin: poslední hodina rozsahu („4. - 9. hod“)
}

export interface DailySubstitutionResult {
  date: string; // e.g. "20.11.2026"
  classChanges: SchoolSubstitutionChange[]; // Všechny změny pro 8.A
  userChanges: SchoolSubstitutionChange[];  // Filtrované změny pouze pro studenta (jeho skupiny)
  fetchTimestamp: string;
  source: 'live' | 'mock' | 'cached';
  error?: string;
}

export interface MultiDaySubstitutionResult {
  days: DailySubstitutionResult[];
  fetchTimestamp: string;
  source: 'live' | 'mock' | 'cached';
}

export type EffectiveLessonStatus = 'normal' | 'cancelled' | 'moved-out' | 'moved-in' | 'swapped-in' | 'changed' | 'class-event';

export interface EffectiveLesson {
  lesson: TimetableLesson;
  status: EffectiveLessonStatus;
  change?: SchoolSubstitutionChange;
  note?: string;
}

/**
 * Určí typ změny podle textu v tabulce Bakalářů
 */
function classifyChange(changeType: string): ChangeKind {
  const t = (changeType || '').toLowerCase();
  if (t.includes('navíc') || t.includes('navic')) return 'extra'; // hodina navíc (i místo odpadlé)
  if (t.includes('odpad') || t.includes('zrušeno')) return 'cancel';
  if (t.includes('přesun')) return 'move';
  if (t.includes('výměn')) return 'swap';
  if (t.includes('spoj')) return 'merge';
  if (t.includes('supl')) return 'substitute';
  if (t.includes('změn')) return 'change';
  return 'other';
}

/**
 * Zkontroluje, zda daná změna platí pro studenta (podle jeho rozvrhu):
 * - je-li uvedena skupina, musí některý její token odpovídat skupině studenta,
 * - jinak musí být předmět v jeho rozvrhu.
 */
export function isChangeForUser(change: SchoolSubstitutionChange): boolean {
  if (change.kind === 'class-event') return true; // týká se celé třídy
  // Hodina navíc bez skupiny (např. třídnická hodina TH) je pro celou třídu, i když předmět v rozvrhu není
  if (change.kind === 'extra' && !(change.group || '').trim()) return true;
  const tokens = (change.group || '')
    .split(/[\s,]+/)
    .map(t => t.trim())
    .filter(t => t && t.toLowerCase() !== getActiveClassName().toLowerCase());

  if (tokens.length > 0) {
    const userTokens = new Set(Array.from(getUserGroupTokens()).map(t => t.toLowerCase()));
    return tokens.some(t => userTokens.has(t.toLowerCase()));
  }

  const subject = (change.subject || '').trim().toLowerCase();
  return Array.from(getUserSubjects()).some(s => s.toLowerCase() === subject);
}

function cleanCellText(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Doplní rok k datu bez roku (D.M.) podle data stránky; řeší přelom prosinec/leden.
 */
function inferLinkedDate(day: number, month: number, pageDate: string): string | undefined {
  const parts = parseCzDateParts(normalizeCzDate(pageDate));
  if (!parts) return undefined;
  let year = parts.year;
  const pageMonth = parts.monthZeroIndexed + 1;
  if (month < pageMonth - 6) year += 1;
  else if (month > pageMonth + 6) year -= 1;
  return `${day}.${month}.${year}`;
}

/**
 * Parsuje HTML suplování z ghb.bakalari.cz/next/zmeny.aspx
 */
export function parseBakalariSuplovaniHtml(html: string): DailySubstitutionResult {
  // Datum
  const dateMatch = html.match(/id="DateEdit_I"[^>]*value="([^"]+)"/i) || html.match(/value="([^"]+)"[^>]*id="DateEdit_I"/i);
  const date = dateMatch ? dateMatch[1].trim() : '';
  const dateNorm = normalizeCzDate(date);

  // Nalezení bloku pro třídu uživatele (např. 8.A)
  const className = getActiveClassName().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const markerRegex = new RegExp(`<td[^>]*style="[^"]*width:22%[^"]*"[^>]*>\\s*${className}\\s*<\\/td>[\\s\\S]*?<table[^>]*class="inner"[^>]*>([\\s\\S]*?)<\\/table>`, 'i');
  const match = html.match(markerRegex);

  const classChanges: SchoolSubstitutionChange[] = [];

  if (match) {
    const tableHtml = match[1];
    const rowRegex = /<tr>([\s\S]*?)<\/tr>/gi;
    let rowMatch;

    while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
      const rowContent = rowMatch[1];
      const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
      const cells: string[] = [];
      let tdMatch;
      while ((tdMatch = tdRegex.exec(rowContent)) !== null) {
        cells.push(cleanCellText(tdMatch[1]));
      }

      // Akce celé třídy: jediná buňka přes celý řádek, např. „6. hod Obecná absence třídy“
      // nebo „1. - 3. hod Přednáška“ – platí pro každou hodinu z rozsahu
      if (cells.length === 1) {
        const ev = cells[0].match(/^(\d+)\.\s*(?:-\s*(\d+)\.\s*)?hod\.?\s+(.+)$/i);
        if (ev) {
          const from = parseInt(ev[1], 10);
          const to = ev[2] ? parseInt(ev[2], 10) : from;
          for (let p = from; p <= Math.min(to, 12); p++) {
            classChanges.push({
              period: p,
              periodTime: to > from ? `${from}. - ${to}. hod` : `${p}. hod`,
              ...(to > from ? { periodTo: to } : {}),
              subject: '',
              group: '',
              room: '',
              changeType: ev[3].trim(),
              substitute: '',
              originalTeacher: '',
              kind: 'class-event',
              date: dateNorm
            });
          }
        }
        continue;
      }

      if (cells.length >= 5) {
        const periodStr = cells[0] || '';
        const periodNumMatch = periodStr.match(/^(\d+)\./);
        const period = periodNumMatch ? parseInt(periodNumMatch[1], 10) : 0;

        const subject = cells[1] || '';
        const group = cells[2] || '';
        const room = cells[3] || '';
        const changeType = cells[4] || '';
        const substitute = cells[5] || '';
        const lastCol = cells[6] || '';

        const kind = classifyChange(changeType);
        let direction: 'in' | 'out' | undefined;
        if (changeType.includes('<<')) direction = 'in';
        else if (changeType.includes('>>')) direction = 'out';

        // Odkaz na protější hodinu: "z [D.M.] N. hod" / "na [D.M.] N. hod"
        const linkMatch = lastCol.match(/^(z|ze|na)\s+(?:(\d{1,2})\.\s*(\d{1,2})\.\s*)?(\d+)\.\s*hod/i);
        let linkedDate: string | undefined;
        let linkedPeriod: number | undefined;
        let originalTeacher = lastCol.replace(/[()]/g, '').trim();

        if ((kind === 'move' || kind === 'swap' || direction) && linkMatch) {
          if (!direction) direction = linkMatch[1].toLowerCase() === 'na' ? 'out' : 'in';
          linkedPeriod = parseInt(linkMatch[4], 10);
          linkedDate = linkMatch[2]
            ? inferLinkedDate(parseInt(linkMatch[2], 10), parseInt(linkMatch[3], 10), date)
            : dateNorm;
          originalTeacher = '';
        }

        const change: SchoolSubstitutionChange = {
          period,
          periodTime: periodStr,
          subject,
          group,
          room,
          changeType,
          substitute,
          originalTeacher,
          kind,
          date: dateNorm
        };
        if (direction) change.direction = direction;
        if (linkedDate) change.linkedDate = linkedDate;
        if (linkedPeriod !== undefined) change.linkedPeriod = linkedPeriod;
        classChanges.push(change);
      }
    }
  }

  const userChanges = classChanges.filter(isChangeForUser);

  return {
    date,
    classChanges,
    userChanges,
    fetchTimestamp: new Date().toISOString(),
    source: 'live'
  };
}

/**
 * Normalizuje datum z formátu "05.12.2026" nebo "5. 12. 2026" na "5.12.2026"
 */
export function normalizeCzDate(dateStr: string): string {
  return (dateStr || '').replace(/\s+/g, '').replace(/\b0+(\d)/g, '$1');
}

/**
 * Parsuje zakázaná data z kalendáře Bakalářů ('disabledDates':[new Date(2026,10,21,...), ...])
 */
function parseDisabledDates(html: string): Set<string> {
  const disabled = new Set<string>();
  const disMatch = html.match(/'disabledDates':\[(.*?)\]/);
  if (!disMatch) return disabled;

  const dateRegex = /new Date\((\d+),(\d+),(\d+)/g;
  let m;
  while ((m = dateRegex.exec(disMatch[1])) !== null) {
    const y = parseInt(m[1], 10);
    const monthZeroIndexed = parseInt(m[2], 10);
    const d = parseInt(m[3], 10);
    disabled.add(`${y}-${monthZeroIndexed}-${d}`);
  }
  return disabled;
}

/**
 * Vyparsuje DD.MM.YYYY na { day, monthZeroIndexed, year }
 */
function parseCzDateParts(dateStr: string): { day: number; monthZeroIndexed: number; year: number } | null {
  const m = (dateStr || '').trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  return {
    day: parseInt(m[1], 10),
    monthZeroIndexed: parseInt(m[2], 10) - 1,
    year: parseInt(m[3], 10)
  };
}

function czDateToTime(dateStr: string): number {
  const p = parseCzDateParts(normalizeCzDate(dateStr));
  return p ? Date.UTC(p.year, p.monthZeroIndexed, p.day) : 0;
}

function formatCzDateDdMmYyyy(date: Date): string {
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const y = date.getUTCFullYear();
  return `${d}.${m}.${y}`;
}

/**
 * Načte suplování pro konkrétní den (i minulý) pomocí ASP.NET postbacku na DateEdit
 */
async function fetchBakalariDatePost(
  baseUrl: string,
  initHtml: string,
  targetUtcDate: Date
): Promise<DailySubstitutionResult | null> {
  const vs = (initHtml.match(/name="__VIEWSTATE" id="__VIEWSTATE" value="([^"]+)"/) || [])[1];
  const gen = (initHtml.match(/name="__VIEWSTATEGENERATOR" id="__VIEWSTATEGENERATOR" value="([^"]+)"/) || [])[1] || '';
  const ev = (initHtml.match(/name="__EVENTVALIDATION" id="__EVENTVALIDATION" value="([^"]+)"/) || [])[1];

  if (!vs || !ev) return null;

  const dateStr = formatCzDateDdMmYyyy(targetUtcDate);
  const ts = targetUtcDate.getTime().toString();
  const stateJson = JSON.stringify({ rawValue: ts, useMinDateInsteadOfNull: false });

  const params = new URLSearchParams();
  params.append('__EVENTTARGET', 'DateEdit');
  params.append('__EVENTARGUMENT', '');
  params.append('__VIEWSTATE', vs);
  params.append('__VIEWSTATEGENERATOR', gen);
  params.append('__EVENTVALIDATION', ev);
  params.append('DateEdit', dateStr);
  params.append('DateEdit_State', stateJson);
  params.append('DateEdit$State', stateJson);
  params.append('DateEdit_Raw', ts);

  try {
    const res = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'text/html'
      },
      body: params.toString()
    });
    if (!res.ok) return null;
    const html = await res.text();
    if (!html || (!html.includes('zmeny-content') && !html.includes('changes-content') && !html.includes('Gymnázium Havlíčkův Brod'))) {
      return null;
    }
    const parsed = parseBakalariSuplovaniHtml(html);
    if (!parsed.date || normalizeCzDate(parsed.date) !== normalizeCzDate(dateStr)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// ---------- Mezipaměť posledních živých dat (sdílí rozvrh i plánovač doučování) ----------
// Mezipaměť je pro každou třídu + výběr skupin zvlášť ('' = výchozí 8.A, původní klíč)
const suplovaniCacheKey = () => {
  const id = getActiveCacheId();
  return id ? `suplovani_cache_v1_${id}` : 'suplovani_cache_v1';
};
export const SUPLOVANI_CHANGED_EVENT = 'suplovani_changed';

function saveSuplovaniCache(result: MultiDaySubstitutionResult): void {
  try {
    localStorage.setItem(suplovaniCacheKey(), JSON.stringify(result));
  } catch {
    // localStorage nemusí být dostupné
  }
  try {
    window.dispatchEvent(new Event(SUPLOVANI_CHANGED_EVENT));
  } catch {
    // mimo prohlížeč
  }
}

/** Vrátí naposledy úspěšně načtená živá data z Bakalářů (nebo null) */
export function getCachedSuplovani(): MultiDaySubstitutionResult | null {
  try {
    const raw = localStorage.getItem(suplovaniCacheKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MultiDaySubstitutionResult;
    return parsed && Array.isArray(parsed.days) ? parsed : null;
  } catch {
    return null;
  }
}

/** Stáří mezipaměti v minutách (Infinity, pokud není) */
export function getSuplovaniCacheAgeMinutes(): number {
  const cached = getCachedSuplovani();
  if (!cached?.fetchTimestamp) return Infinity;
  return (Date.now() - new Date(cached.fetchTimestamp).getTime()) / 60000;
}

/**
 * Pokusí se načíst aktuální suplování z GHB (včetně uplynulých dnů aktuálního týdne a dalších dostupných dnů dopředu)
 */
export async function fetchMultiDaySuplovani(): Promise<MultiDaySubstitutionResult> {
  // Škola aktivního rozvrhu změny nezveřejňuje (ZŠ Lučice) – nic nestahujeme
  if (!activeScheduleHasChanges()) {
    return { days: [], fetchTimestamp: new Date().toISOString(), source: 'cached' };
  }

  const directBakalariUrl = 'https://ghb.bakalari.cz/next/zmeny.aspx';
  const urlsToTry = [
    '/api-suplovani', // 1. Vite lokální proxy (plně funkční při `npm run dev`)
    '/api/suplovani', // 2. Vercel serverless proxy (produkce, podporuje i POST pro další dny)
    directBakalariUrl, // 3. Přímý fetch (pokud není blokován CORS)
    `https://corsproxy.io/?url=${encodeURIComponent(directBakalariUrl)}`, // 4. Veřejné proxy
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(directBakalariUrl)}`
  ];

  let workingUrl: string | null = null;
  let initHtml: string | null = null;

  for (const url of urlsToTry) {
    try {
      const res = await fetch(url, { headers: { 'Accept': 'text/html' } });
      if (res.ok) {
        const text = await res.text();
        if (text && (text.includes('zmeny-content') || text.includes('changes-content') || text.includes('zmeny.aspx') || text.includes('Gymnázium Havlíčkův Brod'))) {
          workingUrl = url;
          initHtml = text;
          break;
        }
      }
    } catch {
      // Zkusit další URL
    }
  }

  if (workingUrl && initHtml) {
    const todayResult = parseBakalariSuplovaniHtml(initHtml);
    const days: DailySubstitutionResult[] = [todayResult];
    const seenDates = new Set<string>([normalizeCzDate(todayResult.date)]);

    // Zkusíme načíst další dostupné dny dopředu (až 10 kalendářních dnů, max 5 školních dnů)
    const baseParts = parseCzDateParts(todayResult.date);
    const canPostFuture = !workingUrl.includes('corsproxy.io') && !workingUrl.includes('codetabs.com');

    if (baseParts && canPostFuture) {
      const disabledDates = parseDisabledDates(initHtml);
      const futureTargets: Date[] = [];

      for (let offset = 1; offset <= 10 && futureTargets.length < 5; offset++) {
        const candidate = new Date(Date.UTC(baseParts.year, baseParts.monthZeroIndexed, baseParts.day + offset));
        const dayOfWeek = candidate.getUTCDay();
        if (dayOfWeek === 0 || dayOfWeek === 6) continue; // Víkend přeskakujeme

        const key = `${candidate.getUTCFullYear()}-${candidate.getUTCMonth()}-${candidate.getUTCDate()}`;
        if (disabledDates.has(key)) continue;

        futureTargets.push(candidate);
      }

      // Pro zobrazení celého aktuálního týdne dočteme i uplynulé školní dny (pondělí až včera)
      const baseDate = new Date(Date.UTC(baseParts.year, baseParts.monthZeroIndexed, baseParts.day));
      const baseDow = baseDate.getUTCDay() || 7; // 1 = Po ... 7 = Ne
      const pastTargets: Date[] = [];
      for (let back = baseDow - 1; back >= 1; back--) {
        const candidate = new Date(Date.UTC(baseParts.year, baseParts.monthZeroIndexed, baseParts.day - back));
        const dow = candidate.getUTCDay();
        if (dow === 0 || dow === 6) continue;
        pastTargets.push(candidate);
      }

      const allTargets = [...pastTargets, ...futureTargets];
      if (allTargets.length > 0) {
        const results = await Promise.all(
          allTargets.map(target => fetchBakalariDatePost(workingUrl!, initHtml!, target))
        );

        for (const res of results) {
          if (res && res.date) {
            const norm = normalizeCzDate(res.date);
            if (!seenDates.has(norm)) {
              seenDates.add(norm);
              days.push(res);
            }
          }
        }
      }
    }

    // Bakaláři vrací jen aktuální týden a pár dní dopředu. Starší dny, které už máme uložené,
    // si ponecháme, aby byly změny vidět i v minulých týdnech (nejvýš rok zpátky).
    const earliestFetched = Math.min(...days.map(d => czDateToTime(d.date)).filter(t => t > 0));
    const keepFrom = Date.now() - 366 * 86400000;
    for (const old of getCachedSuplovani()?.days || []) {
      const t = czDateToTime(old.date);
      if (t > 0 && t < earliestFetched && t >= keepFrom && !seenDates.has(normalizeCzDate(old.date))) {
        seenDates.add(normalizeCzDate(old.date));
        days.push(old);
      }
    }

    // Dny seřadíme chronologicky
    days.sort((x, y) => czDateToTime(x.date) - czDateToTime(y.date));

    const liveResult: MultiDaySubstitutionResult = {
      days,
      fetchTimestamp: new Date().toISOString(),
      source: 'live'
    };
    saveSuplovaniCache(liveResult);
    return liveResult;
  }

  const cached = getCachedSuplovani();
  if (cached) {
    return { ...cached, source: 'cached' };
  }

  // Ukázková data jsou jen pro výchozí 8.A; jiná třída bez spojení prostě nemá změny
  if (getActiveCacheId()) {
    return { days: [], fetchTimestamp: new Date().toISOString(), source: 'mock' };
  }
  const fallback = await fetchLiveSuplovaniFallback();
  return {
    days: [fallback],
    fetchTimestamp: fallback.fetchTimestamp,
    source: fallback.source
  };
}

/**
 * Pokusí se načíst aktuální suplování z GHB (zpětná kompatibilita pro jeden den)
 */
export async function fetchLiveSuplovani(): Promise<DailySubstitutionResult> {
  const multi = await fetchMultiDaySuplovani();
  return multi.days[0];
}

function fetchLiveSuplovaniFallback(): DailySubstitutionResult {
  // 4. Fallback: Reálná data z dnešního dne (20. 11. 2026), kdy v 8.A reálně odpadá 5. hod MA (Bici) a 6. hod AJ (Fejt i Hart)
  return {
    date: '20.11.2026',
    classChanges: [
      {
        period: 5,
        periodTime: '5. hod 12:00 - 12:45',
        subject: 'MA',
        group: '',
        room: '',
        changeType: 'odpadá',
        substitute: '',
        originalTeacher: 'Bici',
        kind: 'cancel'
      },
      {
        period: 6,
        periodTime: '6. hod 12:55 - 13:40',
        subject: 'AJ',
        group: 'VV',
        room: '',
        changeType: 'odpadá',
        substitute: '',
        originalTeacher: 'Hart',
        kind: 'cancel'
      },
      {
        period: 6,
        periodTime: '6. hod 12:55 - 13:40',
        subject: 'AJ',
        group: 'HV',
        room: '',
        changeType: 'odpadá',
        substitute: '',
        originalTeacher: 'Fejt',
        kind: 'cancel'
      }
    ],
    userChanges: [
      {
        period: 5,
        periodTime: '5. hod 12:00 - 12:45',
        subject: 'MA',
        group: '',
        room: '',
        changeType: 'odpadá',
        substitute: '',
        originalTeacher: 'Bici',
        kind: 'cancel'
      },
      {
        period: 6,
        periodTime: '6. hod 12:55 - 13:40',
        subject: 'AJ',
        group: 'HV',
        room: '',
        changeType: 'odpadá',
        substitute: '',
        originalTeacher: 'Fejt',
        kind: 'cancel'
      }
    ],
    fetchTimestamp: new Date().toISOString(),
    source: 'cached'
  };
}

// ---------------------------------------------------------------------------
// Efektivní rozvrh dne (základní rozvrh + změny)
// ---------------------------------------------------------------------------

function sameSubject(a: string, b: string): boolean {
  return (a || '').trim().toUpperCase() === (b || '').trim().toUpperCase();
}

/** Najde v rozvrhu studenta hodinu daného předmětu (přednostně v daný den) – kvůli učiteli a skupině. */
function findBaseLessonForSubject(subject: string, date: Date): TimetableLesson | undefined {
  for (let p = 0; p <= 9; p++) {
    const l = getActiveLesson(date, p);
    if (l && sameSubject(l.subject, subject)) return l;
  }
  for (const day of Object.values(getActiveTimetable())) {
    for (const lessons of Object.values(day)) {
      const l = lessons.find(x => sameSubject(x.subject, subject));
      if (l) return l;
    }
  }
  return undefined;
}

function isOtherDay(ch: SchoolSubstitutionChange): boolean {
  return !!(ch.linkedDate && ch.date && ch.linkedDate !== ch.date);
}

/** "6. hod" nebo "1.12. 6. hod", pokud je protější hodina v jiný den */
function linkedLocation(ch: SchoolSubstitutionChange): string {
  const p = ch.linkedPeriod !== undefined ? `${ch.linkedPeriod}. hod` : '';
  return isOtherDay(ch) ? `${ch.linkedDate} ${p}` : p;
}

function fromHod(n: number | undefined): string {
  if (n === undefined) return '';
  return [2, 3, 4, 6, 7].includes(n) ? `ze ${n}. hod` : `z ${n}. hod`;
}

/**
 * Sestaví skutečný průběh dne: základní rozvrh upravený o změny studenta.
 */
export function getEffectiveDayLessons(
  date: Date,
  changes: SchoolSubstitutionChange[]
): Record<number, EffectiveLesson> {
  const result: Record<number, EffectiveLesson> = {};
  for (let p = 0; p <= 9; p++) {
    const base = getActiveLesson(date, p);
    if (base) result[p] = { lesson: { ...base }, status: 'normal' };
  }

  // 1) odpadnutí a odchod hodiny
  for (const ch of changes) {
    const cur = result[ch.period];
    if (!cur) continue;
    if (ch.kind === 'cancel') {
      // Střídané hodiny T1/T2/T3: škola ruší všechny tři a platnou dává jako „navíc“ –
      // zrušení jiného předmětu z trojice se tohohle týdne netýká
      if (cur.lesson.rotation && ch.subject && !sameSubject(ch.subject, cur.lesson.subject)) continue;
      result[ch.period] = { ...cur, status: 'cancelled', change: ch };
    } else if ((ch.kind === 'move' || ch.kind === 'swap') && ch.direction === 'out') {
      const loc = linkedLocation(ch);
      result[ch.period] = {
        ...cur,
        status: 'moved-out',
        change: ch,
        note: ch.kind === 'swap' ? `výměna na ${loc}` : `přesunuto na ${loc}`
      };
    }
  }

  // 2) příchod hodiny (přepíše cokoli, i prázdnou hodinu)
  for (const ch of changes) {
    if (ch.direction !== 'in' || (ch.kind !== 'move' && ch.kind !== 'swap')) continue;
    const base = findBaseLessonForSubject(ch.subject, date);
    const fromText = isOtherDay(ch) ? `z ${ch.linkedDate} ${ch.linkedPeriod}. hod` : fromHod(ch.linkedPeriod);
    result[ch.period] = {
      lesson: {
        subject: ch.subject,
        teacher: ch.substitute || base?.teacher || '',
        room: ch.room || '',
        group: base?.group || getActiveClassName()
      },
      status: ch.kind === 'swap' ? 'swapped-in' : 'moved-in',
      change: ch,
      note: ch.kind === 'swap' ? `výměna ${fromText}` : fromText
    };
  }

  // 3) spojení, změna, suplování a ostatní
  for (const ch of changes) {
    if (ch.kind === 'cancel' || ch.kind === 'move' || ch.kind === 'swap' || ch.kind === 'class-event') continue;
    const cur = result[ch.period];
    // hodina „navíc“ obsadí i odpadlou hodinu (škola tak řeší střídání T1/T2/T3)
    if (cur && !(cur.status === 'cancelled' && ch.kind === 'extra')) {
      if (cur.status === 'cancelled') continue;
      result[ch.period] = {
        lesson: {
          ...cur.lesson,
          subject: ch.subject || cur.lesson.subject,
          teacher: ch.substitute || cur.lesson.teacher,
          room: ch.room || cur.lesson.room
        },
        status: cur.status === 'moved-in' || cur.status === 'swapped-in' ? cur.status : 'changed',
        change: ch,
        note: cur.note
      };
    } else {
      const base = findBaseLessonForSubject(ch.subject, date);
      result[ch.period] = {
        lesson: {
          subject: ch.subject,
          teacher: ch.substitute || base?.teacher || '',
          room: ch.room || base?.room || '',
          group: base?.group || getActiveClassName()
        },
        status: 'changed',
        change: ch
      };
    }
  }

  // 4) akce celé třídy (Obecná absence třídy, přednáška …) – místo hodiny zelený blok s textem akce
  for (const ch of changes) {
    if (ch.kind !== 'class-event') continue;
    const cur = result[ch.period];
    result[ch.period] = {
      lesson: cur?.lesson || { subject: '', teacher: '', room: '', group: getActiveClassName() },
      status: 'class-event',
      change: ch,
      note: ch.changeType
    };
  }

  return result;
}

/**
 * Střídání T1/T2/T3 podle změn: škola každý týden dá všechny tři předměty odpadnout
 * a platný zapíše jako „navíc“. Vrátí, co třída měla v nejnovějším takovém týdnu (null = nic).
 */
export function detectRotationFromChanges(days: DailySubstitutionResult[]): RotationAnchor | null {
  const tt = getActiveTimetable();
  let best: { date: Date; index: number } | null = null;
  for (const d of days) {
    const [dd, mm, yy] = normalizeCzDate(d.date).split('.').map(Number);
    if (!dd || !mm || !yy) continue;
    const date = new Date(yy, mm - 1, dd, 12);
    for (const ch of d.classChanges || []) {
      if (ch.kind !== 'extra') continue;
      const rot = (tt[date.getDay()]?.[ch.period] || []).find(l => l.rotation && sameSubject(l.subject, ch.subject));
      if (rot && (!best || date > best.date)) best = { date, index: rot.rotation!.index };
    }
  }
  return best ? { weekStart: weekStartOf(best.date), index: best.index } : null;
}

/**
 * Změny studenta pro daný den. Pokud den nebyl načten, doplní se příchozí hodiny
 * z odchozích přesunů/výměn jiných dní, které na tento den odkazují.
 */
export function getChangesForDate(
  dateNorm: string,
  days: DailySubstitutionResult[]
): SchoolSubstitutionChange[] {
  const found = days.find(d => normalizeCzDate(d.date) === dateNorm);
  if (found) return found.userChanges;

  const synthesized: SchoolSubstitutionChange[] = [];
  for (const d of days) {
    for (const ch of d.userChanges) {
      if (ch.direction !== 'out' || (ch.kind !== 'move' && ch.kind !== 'swap')) continue;
      if (ch.linkedDate !== dateNorm || ch.linkedPeriod === undefined) continue;
      synthesized.push({
        period: ch.linkedPeriod,
        periodTime: '',
        subject: ch.subject,
        group: ch.group,
        room: '',
        changeType: ch.kind === 'swap' ? 'výměna <<' : 'přesun <<',
        substitute: '',
        originalTeacher: '',
        kind: ch.kind,
        direction: 'in',
        linkedDate: ch.date || normalizeCzDate(d.date),
        linkedPeriod: ch.period,
        date: dateNorm
      });
    }
  }
  return synthesized;
}

/**
 * Změny pro přehled: odchozí řádek se skryje, pokud je ve stejný den odpovídající příchozí řádek.
 */
/** Akce celé třídy znamená, že se v té hodině vůbec neučí („Výuka zrušena“) */
export const isTeachingCancelledEvent = (ch?: SchoolSubstitutionChange) =>
  ch?.kind === 'class-event' && /zrušen|odpad/i.test(ch.changeType);

/** Hodina, ve které žák není ve škole (odpadla, přesunuta pryč, výuka zrušena) */
export const isNoLessonPeriod = (eff: EffectiveLesson) =>
  eff.status === 'cancelled' || eff.status === 'moved-out' ||
  (eff.status === 'class-event' && isTeachingCancelledEvent(eff.change));

/** Popisek hodiny u změny: „3. hod“ nebo u akce přes víc hodin „4. - 9. hod“ */
export const changePeriodLabel = (ch: SchoolSubstitutionChange) =>
  ch.periodTo && ch.periodTo > ch.period ? `${ch.period}. - ${ch.periodTo}. hod` : `${ch.period}. hod`;

export function getDisplayChanges(changes: SchoolSubstitutionChange[]): SchoolSubstitutionChange[] {
  // akce celé třídy přes víc hodin = jeden řádek („4. - 9. hod Výuka zrušena“)
  changes = changes.filter(ch => !(ch.kind === 'class-event' && ch.periodTo && changes.some(o =>
    o !== ch && o.kind === 'class-event' && o.changeType === ch.changeType && o.periodTo === ch.periodTo && o.period < ch.period)));
  return changes.filter(out => {
    if (out.direction !== 'out') return true;
    if (isOtherDay(out)) return true;
    return !changes.some(inn =>
      inn.direction === 'in' &&
      sameSubject(inn.subject, out.subject) &&
      inn.linkedPeriod === out.period &&
      out.linkedPeriod === inn.period
    );
  });
}

/** Lidsky čitelný popis změny (česky) */
export function describeChange(ch: SchoolSubstitutionChange): string {
  const subj = ch.subject;
  const otherDay = isOtherDay(ch);
  const lp = ch.linkedPeriod;
  const linked = `${otherDay ? `${ch.linkedDate} ` : ''}${lp}. hod`;

  switch (ch.kind) {
    case 'cancel':
      return `${subj} odpadá`;
    case 'move': {
      if (lp === undefined) return `${subj} přesun`;
      if (ch.direction === 'out') {
        return otherDay
          ? `${subj} přesun z ${ch.period}. hod na ${linked}`
          : `${subj} přesun z ${ch.period}. na ${lp}. hod`;
      }
      return otherDay
        ? `${subj} přesun z ${linked} na ${ch.period}. hod`
        : `${subj} přesun z ${lp}. na ${ch.period}. hod`;
    }
    case 'swap': {
      if (lp === undefined) return `${subj} výměna`;
      if (ch.direction === 'out') return `${subj} výměna: z ${ch.period}. hod na ${linked}`;
      const from = otherDay ? `z ${linked}` : fromHod(lp);
      return `${subj} výměna: ${from} na ${ch.period}. hod`;
    }
    case 'merge':
      return `${subj} spojeno${ch.substitute ? ` (${ch.substitute})` : ''}`;
    case 'substitute':
      return `${subj} suplování${ch.substitute ? ` (${ch.substitute})` : ''}`;
    case 'change': {
      const parts: string[] = [];
      if (ch.room) parts.push(`učebna ${ch.room}`);
      if (ch.substitute) parts.push(`učitel ${ch.substitute}`);
      return `${subj} změna${parts.length ? ` – ${parts.join(', ')}` : ''}`;
    }
    default:
      return `${subj} ${ch.changeType}`.trim();
  }
}
