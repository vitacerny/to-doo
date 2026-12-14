import React, { useEffect, useState } from 'react';
import { GraduationCap, RefreshCw, Check, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SchoolClassRef } from '../types';
import {
  fetchClassList,
  fetchClassTimetable,
  getGroupQuestions,
  GroupQuestion,
  isLuciceClass,
  LUCICE_CLASSES,
  SchoolKey
} from '../services/classTimetableService';

const SCHOOLS: { key: SchoolKey; label: string; note: string }[] = [
  { key: 'ghb', label: 'GHB', note: 'Gymnázium – rozvrh i suplování z Bakalářů' },
  { key: 'lucice', label: 'ZŠ Lučice', note: '1. – 5. třída, stálý rozvrh (bez změn)' },
];

/**
 * Volba třídy a skupin – podle ní se načte rozvrh a suplování z Bakalářů.
 * Skupiny se vybírají formou otázek: skupiny ve stejné hodině jsou alternativy
 * („SCM1, nebo SCM2?“, „který seminář v bloku G?“).
 * Bez onSave se volba uloží do profilu přihlášeného (osobní účet mimo rodinu).
 */
export const ClassPicker: React.FC<{
  onCancel?: () => void;
  onSave?: (cls: SchoolClassRef, groups: string[]) => Promise<void>;
  initialClassId?: string;
  initialGroups?: string[];
  title?: string;
}> = ({ onCancel, onSave, initialClassId, initialGroups, title }) => {
  const { userProfile, saveSchoolClass } = useAuth();
  const [classes, setClasses] = useState<SchoolClassRef[] | null>(null);
  const [classId, setClassId] = useState<string>(initialClassId ?? userProfile?.schoolClass?.id ?? '');
  // Škola se volí jako první; u existující volby se odvodí z id třídy
  const [school, setSchool] = useState<SchoolKey | null>(() => (classId ? (isLuciceClass(classId) ? 'lucice' : 'ghb') : null));
  const [questions, setQuestions] = useState<GroupQuestion[] | null>(null);
  const [groups, setGroups] = useState<Set<string>>(new Set(initialGroups ?? userProfile?.schoolGroups ?? []));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadClasses = () => {
    if (!school) return;
    setError(null);
    if (school === 'lucice') {
      setClasses(LUCICE_CLASSES);
      return;
    }
    setLoading(true);
    fetchClassList()
      .then(setClasses)
      .catch(err => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadClasses, [school]);

  const pickSchool = (key: SchoolKey) => {
    if (key === school) return;
    setSchool(key);
    setClasses(null);
    setClassId('');
    setGroups(new Set());
  };

  // Po výběru třídy stáhneme její rozvrh, abychom se mohli zeptat na skupiny
  useEffect(() => {
    if (!classId) {
      setQuestions(null);
      return;
    }
    let cancelled = false;
    setError(null);
    setLoading(true);
    setQuestions(null);
    fetchClassTimetable(classId)
      .then(raw => {
        if (cancelled) return;
        const qs = getGroupQuestions(raw);
        setQuestions(qs);
        // při změně třídy zahodíme skupiny, které v ní nejsou
        const known = new Set(qs.flatMap(q => q.options.map(o => o.group)));
        setGroups(prev => new Set([...prev].filter(g => known.has(g))));
      })
      .catch(err => !cancelled && setError(err instanceof Error ? err.message : String(err)))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [classId]);

  /** Vybere v otázce jednu možnost (nebo žádnou) */
  const choose = (q: GroupQuestion, group: string | null) =>
    setGroups(prev => {
      const next = new Set(prev);
      q.options.forEach(o => next.delete(o.group));
      if (group) next.add(group);
      return next;
    });

  const handleSave = async () => {
    const cls = classes?.find(c => c.id === classId);
    if (!cls) return;
    setSaving(true);
    try {
      const chosen = [...groups].sort();
      if (onSave) await onSave(cls, chosen);
      else await saveSchoolClass(cls, chosen);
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
            <h2 className="text-lg font-extrabold text-slate-900">{title || 'Zvolte svou třídu'}</h2>
            <p className="text-xs text-slate-500">Vyber školu a třídu – podle ní se načte rozvrh (u GHB i změny v rozvrhu z Bakalářů).</p>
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
          <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">Škola</label>
          <div className="grid grid-cols-2 gap-2">
            {SCHOOLS.map(sc => (
              <button
                key={sc.key}
                type="button"
                onClick={() => pickSchool(sc.key)}
                className={`text-left px-3 py-2.5 rounded-xl border transition cursor-pointer ${
                  school === sc.key ? 'border-indigo-600 bg-indigo-50' : 'border-slate-300 hover:border-slate-400'
                }`}
              >
                <div className={`text-sm font-extrabold ${school === sc.key ? 'text-indigo-700' : 'text-slate-800'}`}>{sc.label}</div>
                <div className="text-[11px] text-slate-500">{sc.note}</div>
              </button>
            ))}
          </div>
        </div>

        {school && (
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
        )}

        {classId && isLuciceClass(classId) && (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            {loading && <RefreshCw className="w-4 h-4 animate-spin" />}
            {loading ? 'Načítám rozvrh ze stránek školy…' : questions ? 'Rozvrh je načtený, stačí uložit.' : ''}
          </div>
        )}

        {classId && !isLuciceClass(classId) && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider">Skupiny</label>
              <p className="text-xs text-slate-500">
                Hodiny celé třídy jsou v rozvrhu vždy. U každé otázky vyberte, kam chodíte.
              </p>
            </div>
            {questions ? (
              questions.length === 0 ? (
                <p className="text-sm text-slate-500">Třída nemá žádné skupiny.</p>
              ) : (
                <div className="space-y-2.5 max-h-[28rem] overflow-y-auto pr-1">
                  {questions.map(q => {
                    const selected = q.options.find(o => groups.has(o.group))?.group ?? null;
                    return (
                      <div key={q.key} className="border border-slate-200 rounded-xl p-3">
                        <div className="text-[11px] font-semibold text-slate-500 mb-1.5">{q.when}</div>
                        {q.single ? (
                          <label className="flex items-center gap-2 text-sm cursor-pointer">
                            <input
                              type="checkbox"
                              checked={!!selected}
                              onChange={e => choose(q, e.target.checked ? q.options[0].group : null)}
                            />
                            <span>
                              Chodím na <strong>{q.options[0].subjects.join(', ')}</strong>{' '}
                              <span className="text-slate-500">({q.options[0].label})</span>
                            </span>
                          </label>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {q.options.map(o => (
                              <button
                                key={o.group}
                                type="button"
                                onClick={() => choose(q, o.group)}
                                title={o.label}
                                className={`px-2.5 py-1.5 rounded-lg border text-xs transition cursor-pointer ${
                                  selected === o.group
                                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700 font-bold'
                                    : 'border-slate-300 text-slate-700 hover:border-slate-400'
                                }`}
                              >
                                <span className="font-bold">{o.group}</span>{' '}
                                <span className="text-slate-500">{o.subjects.join('/')}</span>
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => choose(q, null)}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs transition cursor-pointer ${
                                selected === null
                                  ? 'border-slate-500 bg-slate-100 text-slate-700 font-bold'
                                  : 'border-slate-200 text-slate-500 hover:border-slate-400'
                              }`}
                            >
                              nic z toho
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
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
            disabled={!classId || !questions || saving}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-lg disabled:opacity-50 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            {saving ? 'Ukládám…' : 'Uložit rozvrh'}
          </button>
        </div>
      </div>
    </div>
  );
};
