import React, { useEffect, useState } from 'react';
import { GraduationCap, RefreshCw, Check, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SchoolClassRef } from '../types';
import {
  fetchClassList,
  fetchClassTimetable,
  getGroupOptions,
  ClassGroupOption
} from '../services/classTimetableService';

/**
 * Volba třídy (a skupin) pro osobní účet – podle ní se načte rozvrh a suplování z Bakalářů.
 * Nový osobní účet ji musí projít, než uvidí rozvrh.
 */
export const ClassPicker: React.FC<{ onCancel?: () => void }> = ({ onCancel }) => {
  const { userProfile, saveSchoolClass } = useAuth();
  const [classes, setClasses] = useState<SchoolClassRef[] | null>(null);
  const [classId, setClassId] = useState<string>(userProfile?.schoolClass?.id || '');
  const [groupOptions, setGroupOptions] = useState<ClassGroupOption[] | null>(null);
  const [groups, setGroups] = useState<Set<string>>(new Set(userProfile?.schoolGroups || []));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadClasses = () => {
    setError(null);
    setLoading(true);
    fetchClassList()
      .then(setClasses)
      .catch(err => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  };
  useEffect(loadClasses, []);

  // Po výběru třídy stáhneme její rozvrh, abychom mohli nabídnout skupiny
  useEffect(() => {
    if (!classId) {
      setGroupOptions(null);
      return;
    }
    let cancelled = false;
    setError(null);
    setLoading(true);
    setGroupOptions(null);
    fetchClassTimetable(classId)
      .then(raw => {
        if (cancelled) return;
        const opts = getGroupOptions(raw);
        setGroupOptions(opts);
        // při změně třídy zahodíme skupiny, které v ní nejsou
        setGroups(prev => new Set([...prev].filter(g => opts.some(o => o.group === g))));
      })
      .catch(err => !cancelled && setError(err instanceof Error ? err.message : String(err)))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [classId]);

  const toggleGroup = (g: string) =>
    setGroups(prev => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g); else next.add(g);
      return next;
    });

  const handleSave = async () => {
    const cls = classes?.find(c => c.id === classId);
    if (!cls) return;
    setSaving(true);
    try {
      await saveSchoolClass(cls, [...groups].sort());
      onCancel?.();
    } catch (err) {
      setError('Uložení se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto w-full p-4 sm:p-6">
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Zvolte svou třídu</h2>
            <p className="text-xs text-slate-500">Podle ní se načte rozvrh a změny v rozvrhu (suplování) z Bakalářů.</p>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span className="flex-1">{error}</span>
            {!classes && (
              <button type="button" onClick={loadClasses} className="text-xs font-bold underline cursor-pointer">
                Zkusit znovu
              </button>
            )}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">Třída</label>
          {classes ? (
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
              {classes.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setClassId(c.id)}
                  className={`px-2 py-2 rounded-lg border text-sm font-bold transition cursor-pointer ${
                    classId === c.id
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                      : 'border-slate-300 text-slate-700 hover:border-slate-400'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm text-slate-500">
              {loading && <RefreshCw className="w-4 h-4 animate-spin" />}
              {loading ? 'Načítám seznam tříd z Bakalářů…' : 'Seznam tříd není k dispozici.'}
            </div>
          )}
        </div>

        {classId && (
          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
              Skupiny, do kterých chodíte
            </label>
            <p className="text-xs text-slate-500 mb-2">
              Hodiny celé třídy jsou v rozvrhu vždy. Zaškrtněte semináře, jazyky a další skupiny, které máte vy.
            </p>
            {groupOptions ? (
              groupOptions.length === 0 ? (
                <p className="text-sm text-slate-500">Třída nemá žádné skupiny.</p>
              ) : (
                <div className="grid sm:grid-cols-2 gap-1.5 max-h-80 overflow-y-auto pr-1">
                  {groupOptions.map(o => (
                    <label
                      key={o.group}
                      className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-sm cursor-pointer transition ${
                        groups.has(o.group) ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={groups.has(o.group)}
                        onChange={() => toggleGroup(o.group)}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="font-bold text-slate-800">{o.subjects.join(', ')}</span>{' '}
                        <span className="text-slate-500">· {o.label}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )
            ) : (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                {loading && <RefreshCw className="w-4 h-4 animate-spin" />}
                {loading ? 'Načítám rozvrh třídy…' : ''}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Zrušit
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={!classId || !groupOptions || saving}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-lg disabled:opacity-50 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            {saving ? 'Ukládám…' : 'Uložit a zobrazit rozvrh'}
          </button>
        </div>
      </div>
    </div>
  );
};
