// Dárky podle příležitostí – čistá logika (bez databáze); používá ji appka i serverové připomínky.
//
// Opakovaná příležitost (narozeniny, svátek, Vánoce) má ročníky podle roku svého data, jednorázová má ročník 0.
// Ročník končí dnem oslavy (když není zadaný, tak samotným dnem, Vánoce 27. 12.); den poté je „proběhlý“
// a nadcházející je další rok.

import type { ChristmasGift, GiftOccasion } from '../types';

export const CHRISTMAS_ID = 'xmas';
export const christmasFor = (userId: string): GiftOccasion =>
  ({ id: CHRISTMAS_ID, userId, type: 'christmas', person: '', monthDay: '12-24', createdAt: '' });

const LEGACY_YEAR = 2026; // dárky bez příležitosti jsou z vánočního seznamu 2026
const utc = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86400000);
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export interface GiftInstance {
  key: string;
  occasion: GiftOccasion;
  year: number;
  date: string;         // samotný den (narozeniny…)
  celebration?: string; // den oslavy, když je jiný
  target: string;       // ke kterému dni mají být dárky připravené
  end: string;          // poslední den, kdy je příležitost aktuální
}

export const instanceKey = (occasionId: string, year: number) => `${occasionId}|${year}`;

export function instanceOf(o: GiftOccasion, year: number): GiftInstance {
  const md = o.monthDay === '02-29' && !isLeap(year) ? '02-28' : o.monthDay;
  const date = o.date || `${year}-${md}`;
  const c = o.celebrations?.[String(year)];
  const target = c || date;
  return {
    key: instanceKey(o.id, year), occasion: o, year, date, target,
    ...(c && c !== date ? { celebration: c } : {}),
    end: o.type === 'christmas' ? `${year}-12-27` : target,
  };
}

/** Nejbližší ročník, který ještě neskončil (jednorázová po termínu = null) */
export function currentInstance(o: GiftOccasion, today: string): GiftInstance | null {
  if (o.date) {
    const i = instanceOf(o, 0);
    return i.end >= today ? i : null;
  }
  const y = Number(today.slice(0, 4));
  for (let year = y - 1; year <= y + 2; year++) {
    const i = instanceOf(o, year);
    if (i.end >= today) return i;
  }
  return null;
}

/** Ke kterému ročníku patří den oslavy: k nejbližšímu výročí (oslava může být i začátkem dalšího roku) */
export function yearForCelebration(o: GiftOccasion, celebration: string): number {
  if (o.date) return 0;
  const y = Number(celebration.slice(0, 4));
  const dist = (year: number) => Math.abs(daysBetween(instanceOf({ ...o, celebrations: undefined }, year).date, celebration));
  return [y - 1, y, y + 1].reduce((best, year) => (dist(year) < dist(best) ? year : best));
}

/** Kam dárek patří; null = nápad bez termínu */
export function giftPlace(g: Pick<ChristmasGift, 'occasionId' | 'occasionYear'>): { occasionId: string; year: number } | null {
  if (g.occasionId === undefined) return { occasionId: CHRISTMAS_ID, year: LEGACY_YEAR };
  return g.occasionId ? { occasionId: g.occasionId, year: g.occasionYear ?? 0 } : null;
}

export interface GiftGroups {
  upcoming: { instance: GiftInstance; gifts: ChristmasGift[] }[];
  past: { instance: GiftInstance; gifts: ChristmasGift[] }[];
  ideas: ChristmasGift[];
}

export const isBought = (g: Pick<ChristmasGift, 'status'>) => g.status === 'bought' || g.status === 'wrapped';

export function groupGifts(occasions: GiftOccasion[], gifts: ChristmasGift[], userId: string, today: string): GiftGroups {
  const all = new Map([christmasFor(userId), ...occasions].map(o => [o.id, o]));
  const ideas: ChristmasGift[] = [];
  const byKey = new Map<string, { instance: GiftInstance; gifts: ChristmasGift[] }>();
  const add = (i: GiftInstance) => {
    if (!byKey.has(i.key)) byKey.set(i.key, { instance: i, gifts: [] });
    return byKey.get(i.key)!;
  };
  for (const o of all.values()) {
    const cur = o.deleted ? null : currentInstance(o, today);
    if (cur) add(cur);
  }
  for (const g of gifts) {
    const place = giftPlace(g);
    const o = place && all.get(place.occasionId);
    if (!place || !o) ideas.push(g); // bez termínu, nebo jeho příležitost už neexistuje
    else add(instanceOf(o, place.year)).gifts.push(g);
  }
  const list = [...byKey.values()];
  return {
    upcoming: list.filter(x => x.instance.end >= today).sort((a, b) => a.instance.target.localeCompare(b.instance.target)),
    past: list.filter(x => x.instance.end < today).sort((a, b) => b.instance.target.localeCompare(a.instance.target)),
    ideas,
  };
}

/** Je připraveno? Každý obdarovaný má aspoň jeden koupený dárek a nic nečeká na koupení (samotné nápady nevadí). */
export function giftsReady(gifts: Pick<ChristmasGift, 'recipient' | 'status'>[]): boolean {
  if (gifts.length === 0 || gifts.some(g => g.status === 'to_buy')) return false;
  const people = new Set(gifts.map(g => sameName(g.recipient)));
  return [...people].every(p => gifts.some(g => sameName(g.recipient) === p && isBought(g)));
}

export const sameName = (s: string) => (s || '').trim().toLocaleLowerCase('cs');

export function occasionTitle(o: GiftOccasion, year?: number): string {
  if (o.type === 'christmas') return `Vánoce${year ? ` ${year}` : ''}`;
  if (o.type === 'birthday') return `${o.person} – narozeniny`;
  if (o.type === 'nameday') return `${o.person} – svátek`;
  return `${o.title || 'Příležitost'}${o.person ? ` – ${o.person}` : ''}`;
}

export const OCCASION_EMOJI: Record<GiftOccasion['type'], string> = { birthday: '🎂', nameday: '💐', christmas: '🎄', other: '🎁' };

/** Popisky do vlastního kalendáře (den i oslava, bez dárků; Vánoce už tam jsou jako svátky) */
export function occasionLabels(occasions: GiftOccasion[], date: string): string[] {
  const y = Number(date.slice(0, 4));
  const out: string[] = [];
  for (const o of occasions) {
    if (o.deleted) continue;
    for (const year of o.date ? [0] : [y - 1, y, y + 1]) {
      const i = instanceOf(o, year);
      if (i.date === date) out.push(`${OCCASION_EMOJI[o.type]} ${occasionTitle(o)}`);
      if (i.celebration === date) out.push(`🎉 ${occasionTitle(o)} (oslava)`);
    }
  }
  return out;
}

/** Která připomínka má dnes přijít: 14 dní nebo 3 dny předem (s malou rezervou, když se nějaký běh vynechá) */
export function reminderStage(target: string, today: string): 14 | 3 | null {
  const left = daysBetween(today, target);
  if (left >= 12 && left <= 14) return 14;
  if (left >= 1 && left <= 3) return 3;
  return null;
}

export const inDaysText = (n: number) =>
  n <= 0 ? (n === 0 ? 'dnes' : 'právě probíhá') : n === 1 ? 'zítra' : `za ${n} ${n < 5 ? 'dny' : 'dní'}`;
