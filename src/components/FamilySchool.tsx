import React, { useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, AlertCircle, Trash2, GraduationCap } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { FamilyTimetable, UserProfile } from '../types';
import { subscribeFamilyProfiles, familyNameOf } from '../services/familyService';
import {
  subscribeFamilyTimetables,
  saveFamilyTimetable,
  deleteFamilyTimetable,
  ensureBuiltInTimetable,
  activateFamilyTimetable,
  isTimetableActive
} from '../services/familyTimetableService';
import { applyProfileSchedule } from '../services/classTimetableService';
import { TIMETABLE_CHANGED_EVENT } from '../data/schoolTimetable';
import { ClassPicker } from './ClassPicker';
import { SchoolTimetableView } from './SchoolTimetable';

type Editing = { owner: UserProfile; existing?: FamilyTimetable } | 'choose-member' | null;

/**
 * Škola v rodině: každý člen má nejvýš jeden rozvrh (zakládá admin nebo člen sám),
 * všichni vidí všechny rozvrhy se suplováním, písemky a úkoly jen u svého.
 */
export const FamilySchool: React.FC = () => {
  const { userProfile } = useAuth();
  const familyId = userProfile!.familyId!;
  const me = userProfile!.uid;
  const isAdmin = userProfile?.familyRole === 'admin';

  const [timetables, setTimetables] = useState<FamilyTimetable[] | null>(null);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [selectedUid, setSelectedUid] = useState<string>(me);
  const [editing, setEditing] = useState<Editing>(null);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const u1 = subscribeFamilyTimetables(familyId, setTimetables);
    const u2 = subscribeFamilyProfiles(familyId, setProfiles);
    return () => { u1(); u2(); };
  }, [familyId]);

  // Původní účet (admin s ručně opsaným 8.A) má svůj rozvrh v rodině automaticky
  useEffect(() => {
    if (timetables && userProfile) {
      ensureBuiltInTimetable(userProfile, timetables).catch(err => console.warn('Rozvrh 8.A do rodiny:', err));
    }
  }, [timetables, userProfile]);

  // Po odchodu ze záložky vrátíme aktivní rozvrh přihlášeného (plánovač doučování s ním počítá)
  useEffect(() => () => { applyProfileSchedule(userProfile); }, [userProfile]);

  useEffect(() => {
    const onChange = () => setVersion(v => v + 1);
    window.addEventListener(TIMETABLE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(TIMETABLE_CHANGED_EVENT, onChange);
  }, []);

  // Jméno vždy podle aktuálního profilu (jméno v rodině), uložené jméno jen jako záloha
  const nameOf = (uid: string, fallback: string) => {
    const p = profiles.find(x => x.uid === uid);
    return p ? familyNameOf(p) : fallback;
  };
  const sorted = useMemo(
    () => [...(timetables || [])].sort((a, b) =>
      (a.ownerUid === me ? 0 : 1) - (b.ownerUid === me ? 0 : 1) || nameOf(a.ownerUid, a.ownerName).localeCompare(nameOf(b.ownerUid, b.ownerName), 'cs')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timetables, me, profiles]
  );
  const selected = sorted.find(t => t.ownerUid === selectedUid) || sorted[0];

  // Přepnutí aktivního rozvrhu na vybraného člena
  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setError(null);
    setActivating(true);
    activateFamilyTimetable(selected)
      .catch(err => !cancelled && setError(err instanceof Error ? err.message : String(err)))
      .finally(() => !cancelled && setActivating(false));
    return () => { cancelled = true; };
  }, [selected?.ownerUid, selected?.updatedAt, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const withTimetable = new Set((timetables || []).map(t => t.ownerUid));
  const candidates = isAdmin
    ? profiles.filter(p => !withTimetable.has(p.uid))
    : profiles.filter(p => p.uid === me && !withTimetable.has(me));

  const startAdd = () => {
    if (candidates.length === 1) setEditing({ owner: candidates[0] });
    else setEditing('choose-member');
  };

  if (editing === 'choose-member') {
    return (
      <div className="max-w-2xl mx-auto w-full p-4 sm:p-6">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-3">
          <h2 className="text-lg font-extrabold text-slate-900">Čí to bude rozvrh?</h2>
          <div className="flex flex-wrap gap-2">
            {candidates.map(p => (
              <button
                key={p.uid}
                type="button"
                onClick={() => setEditing({ owner: p })}
                className="px-3 py-2 rounded-lg border border-slate-300 hover:border-indigo-500 hover:bg-indigo-50 text-sm font-bold text-slate-700 cursor-pointer"
              >
                {familyNameOf(p)}{p.uid === me ? ' (já)' : ''}
              </button>
            ))}
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-sm font-semibold text-slate-600 cursor-pointer">
              Zrušit
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (editing) {
    const { owner, existing } = editing;
    return (
      <ClassPicker
        title={`Rozvrh – ${familyNameOf(owner)}`}
        initialClassId={existing?.classId ?? ''}
        initialGroups={existing?.groups ?? []}
        onCancel={() => setEditing(null)}
        onSave={async (cls, groups) => {
          await saveFamilyTimetable(familyId, owner, cls, groups, me);
          setSelectedUid(owner.uid);
        }}
      />
    );
  }

  const tabs = (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4 flex flex-wrap items-center gap-1.5">
      {sorted.map(t => (
        <button
          key={t.ownerUid}
          type="button"
          onClick={() => setSelectedUid(t.ownerUid)}
          className={`px-3 py-1.5 rounded-full border text-xs font-bold transition cursor-pointer ${
            selected?.ownerUid === t.ownerUid
              ? 'border-indigo-600 bg-indigo-600 text-white'
              : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
          }`}
        >
          {t.ownerUid === me ? 'Já' : nameOf(t.ownerUid, t.ownerName)} · {t.className}
        </button>
      ))}
      {candidates.length > 0 && (
        <button
          type="button"
          onClick={startAdd}
          className="flex items-center gap-1 px-3 py-1.5 rounded-full border border-dashed border-indigo-400 text-xs font-bold text-indigo-700 hover:bg-indigo-50 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> Přidat rozvrh
        </button>
      )}
      {selected && !selected.builtIn && (selected.ownerUid === me || isAdmin) && (
        <button
          type="button"
          onClick={() => {
            if (confirm(`Smazat rozvrh – ${nameOf(selected.ownerUid, selected.ownerName)}?`)) {
              deleteFamilyTimetable(selected.ownerUid).catch(err => alert('Smazání se nepodařilo: ' + err));
            }
          }}
          className="ml-auto flex items-center gap-1 px-2 py-1.5 text-xs text-slate-400 hover:text-rose-600 cursor-pointer"
          title="Smazat tento rozvrh"
        >
          <Trash2 className="w-3.5 h-3.5" /> Smazat rozvrh
        </button>
      )}
    </div>
  );

  if (!timetables) {
    return (
      <div className="max-w-7xl mx-auto w-full p-6 flex items-center justify-center gap-2 text-sm text-slate-500">
        <RefreshCw className="w-4 h-4 animate-spin" /> Načítám rozvrhy rodiny…
      </div>
    );
  }

  if (!selected) {
    return (
      <div className="max-w-2xl mx-auto w-full p-6">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 text-center space-y-3">
          <GraduationCap className="w-8 h-8 text-indigo-500 mx-auto" />
          <p className="text-sm text-slate-600">V rodině zatím nikdo nemá rozvrh.</p>
          {candidates.length > 0 && (
            <button
              type="button"
              onClick={startAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Přidat rozvrh
            </button>
          )}
        </div>
      </div>
    );
  }

  const ready = !activating && !error && isTimetableActive(selected);
  const canEdit = !selected.builtIn && (selected.ownerUid === me || isAdmin);
  const owner = profiles.find(p => p.uid === selected.ownerUid);

  return (
    <>
      {tabs}
      {error ? (
        <div className="max-w-7xl mx-auto w-full p-6 flex flex-col items-center gap-3 text-sm">
          <span className="flex items-center gap-2 text-red-600"><AlertCircle className="w-4 h-4" /> {error}</span>
          <button type="button" onClick={() => setAttempt(a => a + 1)} className="font-bold text-indigo-600 hover:underline cursor-pointer">
            Zkusit znovu
          </button>
        </div>
      ) : !ready ? (
        <div className="max-w-7xl mx-auto w-full p-6 flex items-center justify-center gap-2 text-sm text-slate-500">
          <RefreshCw className="w-4 h-4 animate-spin" /> Načítám rozvrh třídy {selected.className}…
        </div>
      ) : (
        <SchoolTimetableView
          key={`${selected.ownerUid}-${selected.updatedAt}-${version}`}
          readOnly={selected.ownerUid !== me}
          canEditRotation={selected.ownerUid === me || isAdmin}
          ownerLabel={selected.ownerUid === me ? undefined : nameOf(selected.ownerUid, selected.ownerName)}
          onChangeClass={canEdit && owner ? () => setEditing({ owner, existing: selected }) : undefined}
        />
      )}
    </>
  );
};
