import React, { useEffect, useMemo, useState } from 'react';
import { Archive, ChevronDown, ChevronRight, Copy, Check, CornerDownLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { FamilyCookie } from '../types';
import { createFamilyCookie, subscribeFamilyCookies } from '../services/familyCookieService';
import { familyNameOf } from '../services/familyService';
import { cookieSeasonOf, currentCookieSeason } from '../data/cookieSeason';
import { COOKIE_STATUSES } from './FamilyCookies';

const statusLabel = (c: FamilyCookie) => {
  const s = COOKIE_STATUSES.find(x => x.id === c.status);
  return s ? `${s.emoji} ${s.label}` : c.status;
};

/** Admin: cukroví z minulých Vánoc (záložka Cukroví je mimo sezónu skrytá a každý rok začíná prázdná) */
export const CookieArchive: React.FC<{ familyId: string }> = ({ familyId }) => {
  const { userProfile } = useAuth();
  const [cookies, setCookies] = useState<FamilyCookie[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [taken, setTaken] = useState<Set<string>>(new Set());

  useEffect(() => subscribeFamilyCookies(familyId, setCookies), [familyId]);

  const current = currentCookieSeason();
  const seasons = useMemo(() => {
    const map = new Map<string, FamilyCookie[]>();
    for (const c of cookies) {
      const s = cookieSeasonOf(c);
      if (s === current) continue;
      if (!map.has(s)) map.set(s, []);
      map.get(s)!.push(c);
    }
    return [...map.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([season, list]) => ({ season, list: list.sort((a, b) => a.title.localeCompare(b.title, 'cs')) }));
  }, [cookies, current]);

  if (seasons.length === 0) return null;

  const copyText = async (season: string, list: FamilyCookie[]) => {
    const text = `Cukroví – Vánoce ${season}\n` + list.map(c => `• ${c.title} (${statusLabel(c)})${c.notes ? `\n  ${c.notes.replace(/\n/g, '\n  ')}` : ''}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(season);
      setTimeout(() => setCopied(null), 2500);
    } catch {
      alert(text);
    }
  };

  const takeBack = async (c: FamilyCookie) => {
    if (!userProfile) return;
    try {
      await createFamilyCookie({
        familyId,
        title: c.title,
        status: 'idea',
        notes: c.notes || '',
        createdBy: userProfile.uid,
        createdByName: familyNameOf(userProfile),
      });
      setTaken(t => new Set(t).add(c.id));
    } catch (err) {
      alert('Nepodařilo se: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-2">
      <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
        <Archive className="w-4 h-4 text-orange-500" /> Cukroví z minulých Vánoc
      </h2>
      <p className="text-xs text-slate-500">
        Záložka Cukroví se ukazuje od 1. 12. do konce vánočních prázdnin a každý rok začíná prázdná. Starší seznamy zůstávají uložené tady.
      </p>
      <ul className="divide-y divide-slate-100">
        {seasons.map(({ season, list }) => (
          <li key={season} className="py-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setOpen(open === season ? null : season)}
                className="flex-1 flex items-center gap-1.5 text-sm font-bold text-slate-800 text-left cursor-pointer"
              >
                {open === season ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                Vánoce {season} <span className="font-normal text-slate-400">({list.length})</span>
              </button>
              <button
                onClick={() => copyText(season, list)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {copied === season ? <><Check className="w-3.5 h-3.5 text-emerald-600" /> Zkopírováno</> : <><Copy className="w-3.5 h-3.5" /> Kopírovat jako text</>}
              </button>
            </div>
            {open === season && (
              <ul className="mt-2 space-y-1.5 pl-6">
                {list.map(c => (
                  <li key={c.id} className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm text-slate-800">
                        <strong>{c.title}</strong> <span className="text-xs text-slate-500">· {statusLabel(c)} · přidal(a) {c.createdByName}</span>
                      </div>
                      {c.notes && <p className="text-xs text-slate-600 whitespace-pre-wrap break-words">{c.notes}</p>}
                    </div>
                    {current && (
                      <button
                        onClick={() => takeBack(c)}
                        disabled={taken.has(c.id)}
                        title="Přidat do letošního seznamu (jako nápad)"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-orange-200 text-[11px] font-bold text-orange-700 hover:bg-orange-50 cursor-pointer disabled:opacity-50"
                      >
                        {taken.has(c.id) ? <><Check className="w-3.5 h-3.5" /> Přidáno</> : <><CornerDownLeft className="w-3.5 h-3.5" /> Do letoška</>}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};
