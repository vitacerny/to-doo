// Sezóna Cukroví: záložka je vidět od 1. 12. do konce vánočních prázdnin (podle MŠMT).
// Sezóna se jmenuje podle roku prosince ('2026' = Vánoce 2026). Starší cukroví se nemaže –
// zůstává uložené jako archiv (admin ho vidí v záložce Rodina).

import { christmasBreakEnd, todayIso } from './schoolHolidays';
import { FamilyCookie } from '../types';

/** Probíhající sezóna, nebo null (mimo 1. 12. – konec vánočních prázdnin) */
export function currentCookieSeason(today = todayIso()): string | null {
  const [y, m] = today.split('-').map(Number);
  if (m === 12) return String(y);
  if (today <= christmasBreakEnd(y - 1)) return String(y - 1);
  return null;
}

/** Do které sezóny cukroví patří (starší záznamy bez sezóny podle data vytvoření) */
export function cookieSeasonOf(c: Pick<FamilyCookie, 'season' | 'createdAt'>): string {
  if (c.season) return c.season;
  const [y, m] = (c.createdAt || todayIso()).slice(0, 10).split('-').map(Number);
  return String(m >= 7 ? y : y - 1);
}

/** Sezóna pro nově přidané cukroví */
export const seasonForNew = () => currentCookieSeason() || cookieSeasonOf({ createdAt: new Date().toISOString() });
