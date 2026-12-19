import React, { useMemo, useState } from 'react';
import { CookieStatus, FamilyCookie } from '../types';
import { useAuth } from '../context/AuthContext';
import { familyNameOf } from '../services/familyService';
import { createFamilyCookie, updateFamilyCookie, deleteFamilyCookie } from '../services/familyCookieService';
import { Cookie, Plus, Trash2, Search, Filter, Lightbulb, ShoppingBasket, Flame, CheckCircle2, Edit2, X, Users } from 'lucide-react';

// Stavy cukroví v pořadí, jak jdou za sebou
export const COOKIE_STATUSES: { id: CookieStatus; label: string; emoji: string; color: string; bg: string; icon: typeof Cookie }[] = [
  { id: 'idea', label: 'Nápad', emoji: '💡', color: 'text-amber-700', bg: 'bg-amber-50 border-amber-200', icon: Lightbulb },
  { id: 'ingredients', label: 'Suroviny máme', emoji: '🧺', color: 'text-blue-700', bg: 'bg-blue-50 border-blue-200', icon: ShoppingBasket },
  { id: 'baking', label: 'Pečeme', emoji: '🔥', color: 'text-orange-700', bg: 'bg-orange-50 border-orange-200', icon: Flame },
  { id: 'baked', label: 'Upečeno', emoji: '✅', color: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200', icon: CheckCircle2 },
];
const statusInfo = (s: CookieStatus) => COOKIE_STATUSES.find(x => x.id === s) || COOKIE_STATUSES[0];

/** Záložka Cukroví: společný seznam celé rodiny – druh cukroví a jak jsme s ním daleko. */
export const FamilyCookies: React.FC<{ cookies: FamilyCookie[] }> = ({ cookies }) => {
  const { userProfile } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | CookieStatus>('all');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<FamilyCookie | null>(null);
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<CookieStatus>('idea');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const counts = useMemo(() => {
    const c: Record<CookieStatus, number> = { idea: 0, ingredients: 0, baking: 0, baked: 0 };
    cookies.forEach(k => { c[k.status in c ? k.status : 'idea']++; });
    return c;
  }, [cookies]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cookies.filter(k =>
      (filterStatus === 'all' || k.status === filterStatus) &&
      (!q || k.title.toLowerCase().includes(q) || (k.notes || '').toLowerCase().includes(q)));
  }, [cookies, searchQuery, filterStatus]);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setStatus('idea');
    setNotes('');
    setIsModalOpen(true);
  };

  const openEdit = (k: FamilyCookie) => {
    setEditing(k);
    setTitle(k.title);
    setStatus(k.status);
    setNotes(k.notes || '');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !userProfile?.familyId) return;
    setSaving(true);
    try {
      if (editing) {
        await updateFamilyCookie(editing.id, { title: title.trim(), status, notes: notes.trim() });
      } else {
        await createFamilyCookie({
          familyId: userProfile.familyId,
          title: title.trim(),
          status,
          notes: notes.trim(),
          createdBy: userProfile.uid,
          createdByName: familyNameOf(userProfile),
        });
      }
      setIsModalOpen(false);
    } catch (err) {
      console.error('Chyba při ukládání cukroví:', err);
      alert('Cukroví se nepodařilo uložit: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (k: FamilyCookie) => {
    if (!window.confirm(`Opravdu smazat „${k.title}“? Zmizí celé rodině.`)) return;
    try {
      await deleteFamilyCookie(k.id);
    } catch (err) {
      alert('Smazání se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  const quickStatus = (k: FamilyCookie, s: CookieStatus) =>
    updateFamilyCookie(k.id, { status: s }).catch(err => alert('Změna se nepodařila: ' + (err instanceof Error ? err.message : String(err))));

  return (
    <div className="max-w-7xl mx-auto w-full p-4 sm:p-6">
      {/* Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-amber-600 via-orange-600 to-rose-700 p-6 sm:p-8 text-white shadow-xl mb-6">
        <div className="relative z-10 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-xs font-semibold backdrop-blur-md mb-3">
            <Users className="w-3.5 h-3.5" />
            Společné pro celou rodinu
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl flex items-center gap-3">
            <span>Vánoční cukroví</span>
            <Cookie className="w-8 h-8 text-amber-200" />
          </h1>
          <p className="mt-2 text-orange-100 text-sm sm:text-base leading-relaxed">
            Co letos upečeme a jak jsme s tím daleko. Seznam vidí a mění všichni z rodiny, kdo má tuhle záložku.
          </p>
          <div className="mt-5">
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white text-orange-700 font-bold text-sm shadow-md hover:bg-orange-50 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Přidat cukroví
            </button>
          </div>
        </div>
        <div className="absolute right-4 -bottom-6 opacity-15 pointer-events-none text-9xl">🍪</div>
      </div>

      {/* Počty podle stavu (klik = filtr) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-6">
        {COOKIE_STATUSES.map(s => {
          const Icon = s.icon;
          const active = filterStatus === s.id;
          return (
            <button
              key={s.id}
              onClick={() => setFilterStatus(active ? 'all' : s.id)}
              className={`text-left bg-white p-4 rounded-2xl border shadow-sm flex items-center gap-3 transition cursor-pointer ${active ? 'border-orange-400 ring-2 ring-orange-200' : 'border-slate-200/80 hover:border-slate-300'}`}
            >
              <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${s.bg} ${s.color}`}>
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <div className="text-2xl font-extrabold text-slate-800">
                  {counts[s.id]}{s.id === 'baked' && cookies.length > 0 && <span className="text-sm text-slate-400 font-bold"> / {cookies.length}</span>}
                </div>
                <div className="text-xs text-slate-500 font-medium">{s.label}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Hledání a filtr */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Hledat druh cukroví nebo poznámku..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full text-xs pl-9 pr-4 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500 bg-slate-50"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <Filter className="w-4 h-4 text-slate-400" />
            <select
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value as 'all' | CookieStatus)}
              className="text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
              <option value="all">Všechny stavy</option>
              {COOKIE_STATUSES.map(s => <option key={s.id} value={s.id}>Jen {s.label}</option>)}
            </select>
          </div>
          <button
            onClick={openCreate}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white rounded-xl shadow transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nové cukroví
          </button>
        </div>
      </div>

      {/* Seznam */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-slate-200/80 p-8 shadow-sm">
          <Cookie className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-700">
            {cookies.length === 0 ? 'Zatím žádné cukroví' : 'Žádné cukroví neodpovídá filtrům'}
          </h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            {cookies.length === 0
              ? 'Přidejte první druh, který letos chcete péct.'
              : 'Zkuste upravit vyhledávání nebo filtr.'}
          </p>
          {cookies.length === 0 && (
            <div className="mt-5 flex justify-center">
              <button
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white font-medium rounded-xl text-xs transition cursor-pointer shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Přidat první cukroví
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map(k => {
            const info = statusInfo(k.status);
            return (
              <div key={k.id} className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3 mb-1.5">
                    <h3 className={`font-bold text-base ${k.status === 'baked' ? 'text-slate-500' : 'text-slate-800'}`}>{k.title}</h3>
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => openEdit(k)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition cursor-pointer" title="Upravit">
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => handleDelete(k)} className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer" title="Smazat">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {k.notes && <p className="text-xs text-slate-500 mb-3 whitespace-pre-line line-clamp-3">{k.notes}</p>}
                </div>
                <div className="pt-3 border-t border-slate-100 mt-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400 truncate">přidal(a) {k.createdByName}</span>
                  <select
                    value={k.status}
                    onChange={e => quickStatus(k, e.target.value as CookieStatus)}
                    className={`text-xs font-semibold px-2.5 py-1 rounded-lg border focus:outline-none cursor-pointer ${info.bg} ${info.color}`}
                  >
                    {COOKIE_STATUSES.map(s => <option key={s.id} value={s.id}>{s.emoji} {s.label}</option>)}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Přidání / úprava */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <Cookie className="w-5 h-5 text-orange-600" />
                {editing ? 'Upravit cukroví' : 'Nové cukroví'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Druh cukroví *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  maxLength={80}
                  placeholder="např. Vanilkové rohlíčky, Linecké..."
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  className="w-full text-sm px-3.5 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Stav</label>
                <div className="grid grid-cols-2 gap-2">
                  {COOKIE_STATUSES.map(s => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStatus(s.id)}
                      className={`px-3 py-2 rounded-lg border text-xs font-semibold text-left cursor-pointer transition ${status === s.id ? `${s.bg} ${s.color} ring-2 ring-orange-300` : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                    >
                      {s.emoji} {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Poznámka (recept, odkaz, kolik plechů…)</label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  className="w-full text-sm px-3.5 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 cursor-pointer">
                  Zrušit
                </button>
                <button
                  type="submit"
                  disabled={saving || !title.trim()}
                  className="px-5 py-2 text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white rounded-lg shadow disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Ukládám...' : editing ? 'Uložit změny' : 'Přidat cukroví'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
