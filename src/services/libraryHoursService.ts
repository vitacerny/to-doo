// Otevírací doba Krajské knihovny Vysočiny (oddělení Volný výběr) – kde lze doučovat v knihovně.
//
// Zdroj: https://www.kkvysociny.cz/oteviraci-doba (hlavní obsah stránky, sloupec „Volné výběry“):
//  - běžná týdenní tabulka (Pondělí … Sobota),
//  - tabulky s výjimkami po dnech („Vánoční otevírací doba“: „Středa 23. 12.“ → 10-16 / Zavřeno),
//  - řádky textu o zavíracích dnech („9. 1. zavřeno“, „23. 12. – 3. 1. zavřeno“; pobočky a ZŠ se ignorují).
// Ve státní svátky má knihovna zavřeno, pokud stránka pro ten den výslovně neuvádí jinak.
//
// Čistě výpočetní modul (bez Reactu) – používá ho aplikace i serverový skript s upozorněními.

import { stateHolidayName } from '../data/schoolHolidays';

export interface OpenInterval { open: number; close: number } // minuty od půlnoci

export interface LibraryHours {
  weekly: Record<number, OpenInterval[]>; // 0 = neděle … 6 = sobota
  dates: Record<string, OpenInterval[]>;  // výjimky po dnech (YYYY-MM-DD), [] = zavřeno
  fetchedAt: string;
  source: 'live' | 'default';
}

const LIB_URL = 'https://www.kkvysociny.cz/oteviraci-doba';
export const LIBRARY_HOURS_CHANGED_EVENT = 'library_hours_changed';

/** Výchozí doba, když stránka není k dispozici: Po–Pá 10–18, So 8–12 */
export const DEFAULT_LIBRARY_HOURS: LibraryHours = {
  weekly: {
    0: [], 1: [{ open: 600, close: 1080 }], 2: [{ open: 600, close: 1080 }], 3: [{ open: 600, close: 1080 }],
    4: [{ open: 600, close: 1080 }], 5: [{ open: 600, close: 1080 }], 6: [{ open: 480, close: 720 }],
  },
  dates: {},
  fetchedAt: '',
  source: 'default',
};

const DAY_INDEX: Record<string, number> = {
  'neděle': 0, 'pondělí': 1, 'úterý': 2, 'středa': 3, 'čtvrtek': 4, 'pátek': 5, 'sobota': 6,
};

const pad = (n: number) => String(n).padStart(2, '0');
export const minToTime = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const timeToMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };

const cleanText = (html: string) => html
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&ndash;|&#8211;/gi, '–')
  .replace(/&amp;/gi, '&')
  .replace(/\s+/g, ' ')
  .trim();

/** „10-18“, „10:00 - 18:00“, „7:30-12:00 13:30-17:30“, „Zavřeno“ → intervaly ([] = zavřeno, null = nepoznáno) */
function parseIntervals(text: string): OpenInterval[] | null {
  if (/zavřen/i.test(text)) return [];
  const out: OpenInterval[] = [];
  for (const m of text.matchAll(/(\d{1,2})(?:[:.](\d{2}))?\s*[-–]\s*(\d{1,2})(?:[:.](\d{2}))?/g)) {
    const open = Number(m[1]) * 60 + Number(m[2] || 0);
    const close = Number(m[3]) * 60 + Number(m[4] || 0);
    if (close > open && close <= 24 * 60) out.push({ open, close });
  }
  return out.length ? out : null;
}

/** Doplní rok k „D. M.“ podle data stažení (řeší přelom roku) */
function isoFromDayMonth(day: number, month: number, year: number | undefined, ref: Date): string {
  let y = year ?? ref.getFullYear();
  if (year === undefined) {
    const refMonth = ref.getMonth() + 1;
    if (month < refMonth - 6) y += 1;
    else if (month > refMonth + 6) y -= 1;
  }
  return `${y}-${pad(month)}-${pad(day)}`;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Data ze řádku textu o zavření: rozsahy „23. 12. – 3. 1.“ i jednotlivé dny „9. 1., 16. 1.“ */
function datesFromText(text: string, ref: Date): string[] {
  const result: string[] = [];
  const D = String.raw`(\d{1,2})\.\s*(\d{1,2})\.(?:\s*(\d{4}))?`;
  let rest = text;
  for (const m of text.matchAll(new RegExp(`${D}\\s*[-–]\\s*${D}`, 'g'))) {
    const from = isoFromDayMonth(+m[1], +m[2], m[3] ? +m[3] : undefined, ref);
    let to = isoFromDayMonth(+m[4], +m[5], m[6] ? +m[6] : undefined, ref);
    if (to < from) to = isoFromDayMonth(+m[4], +m[5], Number(from.slice(0, 4)) + 1, ref);
    for (let d = from, i = 0; d <= to && i < 120; d = addDays(d, 1), i++) result.push(d);
    rest = rest.replace(m[0], ' ');
  }
  for (const m of rest.matchAll(new RegExp(D, 'g'))) {
    result.push(isoFromDayMonth(+m[1], +m[2], m[3] ? +m[3] : undefined, ref));
  }
  return result;
}

/** Přečte otevírací dobu Volného výběru ze stránky knihovny (null = stránka nemá očekávaný tvar) */
export function parseLibraryHoursHtml(html: string, fetchedAt: Date = new Date()): LibraryHours | null {
  // Jen hlavní obsah – horní lišta stránky má vlastní (zastaralou) tabulku
  const start = html.indexOf('Drobečková');
  const main = start >= 0 ? html.slice(start) : html;

  const weekly: Record<number, OpenInterval[]> = {};
  const dates: Record<string, OpenInterval[]> = {};

  for (const t of main.matchAll(/<table[\s\S]*?<\/table>/gi)) {
    const rows = [...t[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)].map(r =>
      [...r[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => cleanText(c[1]))
    );
    const headerIdx = rows.findIndex(r => r.some(c => /voln[ýé] výběr/i.test(c)));
    if (headerIdx < 0) continue;
    const col = rows[headerIdx].findIndex(c => /voln[ýé] výběr/i.test(c));
    for (const r of rows.slice(headerIdx + 1)) {
      const label = (r[0] || '').toLowerCase();
      const intervals = parseIntervals(r[col] || '');
      if (intervals === null) continue;
      const dm = label.match(/(\d{1,2})\.\s*(\d{1,2})\.(?:\s*(\d{4}))?/);
      if (dm) {
        dates[isoFromDayMonth(+dm[1], +dm[2], dm[3] ? +dm[3] : undefined, fetchedAt)] = intervals;
      } else {
        const day = Object.keys(DAY_INDEX).find(n => label.startsWith(n));
        if (day) weekly[DAY_INDEX[day]] = intervals;
      }
    }
  }

  if (Object.keys(weekly).length < 5) return null; // běžná tabulka nenalezena

  // Řádky textu o zavření knihovny (mimo tabulky); pobočky a školní knihovny se netýkají
  const text = main.replace(/<table[\s\S]*?<\/table>/gi, '\n');
  const footer = text.search(/Naše sociální sítě|Krajsk[ýá] knihovna Vysočiny\s*<\/|class="footer/i);
  const body = footer > 0 ? text.slice(0, footer) : text;
  for (const block of body.split(/<\/p>|<br\s*\/?>|<\/div>|<\/h\d>|<\/li>/i)) {
    const line = cleanText(block);
    if (!/zavřen/i.test(line) || line.length > 300) continue;
    if (/poboč|perknov|nuselsk|wolker|\bZŠ\b/i.test(line)) continue;
    for (const d of datesFromText(line, fetchedAt)) {
      if (!(d in dates)) dates[d] = [];
    }
  }

  for (let d = 0; d <= 6; d++) if (!weekly[d]) weekly[d] = [];
  return { weekly, dates, fetchedAt: fetchedAt.toISOString(), source: 'live' };
}

/** Otevírací intervaly v daný den */
export function libraryIntervalsFor(iso: string, hours: LibraryHours): OpenInterval[] {
  if (iso in hours.dates) return hours.dates[iso];
  if (stateHolidayName(iso)) return []; // ve státní svátek zavřeno
  return hours.weekly[new Date(iso + 'T12:00:00').getDay()] || [];
}

export interface LibraryConflict {
  closedAllDay: boolean;
  message: string; // „Knihovna má v pátek 25. 12. zavřeno (2. svátek vánoční).“
  hoursText: string; // „10:00–16:00“ nebo „zavřeno“
}

const DAY_NAMES = ['v neděli', 'v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu'];
const dateText = (iso: string) => {
  const d = new Date(iso + 'T12:00:00');
  return `${DAY_NAMES[d.getDay()]} ${d.getDate()}. ${d.getMonth() + 1}.`;
};

/** Jde v daný den a čas doučovat v knihovně? null = ano, jinak důvod */
export function libraryConflict(iso: string, startTime: string | undefined, endTime: string | undefined, hours: LibraryHours): LibraryConflict | null {
  const intervals = libraryIntervalsFor(iso, hours);
  const holiday = stateHolidayName(iso);
  if (intervals.length === 0) {
    return {
      closedAllDay: true,
      hoursText: 'zavřeno',
      message: `Knihovna má ${dateText(iso)} zavřeno${holiday ? ` (${holiday})` : ''}.`,
    };
  }
  if (!startTime) return null;
  const s = timeToMin(startTime);
  const e = endTime ? timeToMin(endTime) : s + 60;
  if (intervals.some(i => s >= i.open && e <= i.close)) return null;
  const hoursText = intervals.map(i => `${minToTime(i.open)}–${minToTime(i.close)}`).join(', ');
  return {
    closedAllDay: false,
    hoursText,
    message: `Knihovna má ${dateText(iso)} otevřeno jen ${hoursText}.`,
  };
}

// ---------- Mezipaměť v prohlížeči ----------
const CACHE_KEY = 'library_hours_v1';
let current: LibraryHours | null = null;
const listeners = new Set<() => void>();

export function getLibraryHours(): LibraryHours {
  if (current) return current;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CACHE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as LibraryHours;
      if (parsed?.weekly) current = parsed;
    }
  } catch { /* nedostupné */ }
  return current || DEFAULT_LIBRARY_HOURS;
}

export const subscribeLibraryHours = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

/** Stáhne aktuální otevírací dobu (nejvýš jednou za 6 hodin, pokud není force) */
export async function loadLibraryHours(force = false): Promise<LibraryHours> {
  const cached = getLibraryHours();
  if (!force && cached.source === 'live' && Date.now() - new Date(cached.fetchedAt).getTime() < 6 * 3600 * 1000) {
    return cached;
  }
  const urls = ['/api/knihovna', '/api-knihovna', LIB_URL];
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { Accept: 'text/html' } });
      if (!res.ok) continue;
      const html = await res.text();
      if (!/voln[ýé] výběr/i.test(html)) continue;
      const parsed = parseLibraryHoursHtml(html);
      if (!parsed) continue;
      current = parsed;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(parsed)); } catch { /* plné úložiště */ }
      listeners.forEach(l => l());
      try { window.dispatchEvent(new Event(LIBRARY_HOURS_CHANGED_EVENT)); } catch { /* mimo prohlížeč */ }
      return parsed;
    } catch { /* další zdroj */ }
  }
  return cached;
}
