import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { Repeat, X } from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { FamilyTimetable } from '../types';
import {
  RotationAnchor,
  RotationInfo,
  RotationTarget,
  getActiveRotation,
  getActiveRotationInfo,
  getActiveRotationTarget,
  rotationIndexFor,
  rotationInfoOf,
  setActiveRotation,
  weekStartOf
} from '../data/schoolTimetable';
import { buildTimetable, fetchClassTimetable, getCachedRaw, hasRotation } from '../services/classTimetableService';
import { saveFamilyRotation } from '../services/familyTimetableService';
import { DailySubstitutionResult, detectRotationFromChanges } from '../services/suplovaniService';

/** Uložení volby „co mám tento týden“ (profil, nebo sdílený rozvrh člena rodiny) */
function useSaveRotation() {
  const { updateMyProfile } = useAuth();
  return async (anchor: RotationAnchor, target: RotationTarget) => {
    if (JSON.stringify(getActiveRotationTarget()) === JSON.stringify(target)) setActiveRotation(anchor);
    if (target.kind === 'profile') await updateMyProfile({ schoolRotation: anchor });
    else await saveFamilyRotation(target.ownerUid, anchor);
  };
}

const RotationButtons: React.FC<{ info: RotationInfo; current?: number; onPick: (index: number) => void; busy?: boolean }> = ({ info, current, onPick, busy }) => (
  <div className="flex flex-wrap gap-2">
    {info.options.map(o => (
      <button
        key={o.index}
        type="button"
        disabled={busy}
        onClick={() => onPick(o.index)}
        className={`px-3 py-2 rounded-xl border text-sm font-bold cursor-pointer transition disabled:opacity-50 ${
          current === o.index
            ? 'bg-indigo-600 text-white border-indigo-600'
            : 'bg-white text-slate-800 border-slate-300 hover:bg-indigo-50 hover:border-indigo-300'
        }`}
      >
        {o.subjects.length ? o.subjects.join(', ') : `T${o.index + 1}`}
        <span className="ml-1.5 text-[10px] font-semibold opacity-70">T{o.index + 1}</span>
      </button>
    ))}
  </div>
);

/**
 * Pruh v rozvrhu: co má student v zobrazeném týdnu u střídaných hodin (T1/T2/T3),
 * s možností to opravit. Když to ještě neřekl, rovnou se zeptá.
 */
export const RotationBanner: React.FC<{ weekStart: Date; canEdit: boolean }> = ({ weekStart, canEdit }) => {
  const info = getActiveRotationInfo();
  const anchor = getActiveRotation();
  const target = getActiveRotationTarget();
  const save = useSaveRotation();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!info) return null;

  const idx = rotationIndexFor(weekStart, info.count);
  const isThisWeek = weekStartOf(weekStart) === weekStartOf(new Date());
  const weekWord = isThisWeek ? 'tento týden' : 'v tomto týdnu';
  const pick = async (index: number) => {
    if (!target) return;
    setBusy(true);
    try {
      await save({ weekStart: weekStartOf(weekStart), index }, target);
      setEditing(false);
    } catch (err) {
      alert('Uložení se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  if (idx === undefined || editing) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2.5">
        <div className="flex items-start gap-2.5">
          <Repeat className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-sm text-amber-900 flex-1">
            <div className="font-bold">Střídání hodin po týdnech ({info.when})</div>
            <div className="text-xs">
              {canEdit
                ? `Každý týden je tu jiný předmět. Co máš ${weekWord}? Další týdny už se dopočítají samy.`
                : 'Každý týden je tu jiný předmět. Co je v kterém týdnu, ještě nikdo nenastavil – zatím se ukazuje T1.'}
            </div>
          </div>
          {editing && (
            <button type="button" onClick={() => setEditing(false)} className="p-1 text-amber-700 hover:bg-amber-100 rounded cursor-pointer" title="Zavřít">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        {canEdit && <RotationButtons info={info} current={idx} onPick={pick} busy={busy} />}
      </div>
    );
  }

  const opt = info.options[idx];
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs bg-white border border-slate-200 rounded-2xl px-4 py-2.5">
      <Repeat className="w-4 h-4 text-indigo-600" />
      <span className="text-slate-600">Střídání ({info.when}) {weekWord}:</span>
      <span className="font-extrabold text-slate-900">{opt?.subjects.join(', ') || `T${idx + 1}`}</span>
      <span className="font-semibold text-slate-400">T{idx + 1}</span>
      {canEdit && (
        <button type="button" onClick={() => setEditing(true)} className="ml-auto font-bold text-indigo-600 hover:underline cursor-pointer">
          Nesedí? Změnit
        </button>
      )}
    </div>
  );
};

/**
 * Škola u střídaných hodin dává platný předmět jako „navíc“ – podle toho se střídání
 * samo srovná (i do budoucna). Bez změny se nic neukládá.
 */
export const RotationAutoDetect: React.FC<{ days?: DailySubstitutionResult[]; canEdit: boolean }> = ({ days, canEdit }) => {
  const save = useSaveRotation();
  useEffect(() => {
    if (!days?.length) return;
    const info = getActiveRotationInfo();
    const found = detectRotationFromChanges(days);
    const target = getActiveRotationTarget();
    if (!info || !found || !target) return;
    const [y, m, d] = found.weekStart.split('-').map(Number);
    if (rotationIndexFor(new Date(y, m - 1, d, 12), info.count) === found.index) return;
    if (canEdit) save(found, target).catch(err => console.warn('Uložení střídání selhalo:', err));
    else setActiveRotation(found);
  }, [days, canEdit]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
};

/**
 * Jednorázový dotaz po přihlášení: rozvrh má střídané hodiny T1/T2/T3
 * a student ještě neřekl, co má tento týden (i u dřív nahraných rozvrhů).
 */
export const RotationPrompt: React.FC = () => {
  const { userProfile } = useAuth();
  const save = useSaveRotation();
  const [need, setNeed] = useState<{ info: RotationInfo; target: RotationTarget; className: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(() => sessionStorage.getItem('rotation_prompt_closed') === '1');

  const uid = userProfile?.uid;
  const familyId = userProfile?.familyId;
  const classId = userProfile?.schoolClass?.id;
  const hasProfileRotation = !!userProfile?.schoolRotation;

  useEffect(() => {
    if (!uid || closed) return;
    let cancelled = false;
    const load = async (cid: string) => getCachedRaw(cid) || await fetchClassTimetable(cid).catch(() => null);
    (async () => {
      if (familyId) {
        const snap = await getDoc(doc(db, 'family_timetables', uid)).catch(() => null);
        const t = snap?.exists() ? (snap.data() as FamilyTimetable) : null;
        if (!t || t.builtIn || !t.classId || t.rotation) return;
        const raw = await load(t.classId);
        if (!raw || !hasRotation(raw) || cancelled) return;
        const info = rotationInfoOf(buildTimetable(raw, t.className, t.groups));
        if (info) setNeed({ info, target: { kind: 'family', ownerUid: uid }, className: t.className });
      } else if (userProfile?.schoolClass && !hasProfileRotation) {
        const raw = await load(userProfile.schoolClass.id);
        if (!raw || !hasRotation(raw) || cancelled) return;
        const info = rotationInfoOf(buildTimetable(raw, userProfile.schoolClass.name, userProfile.schoolGroups || []));
        if (info) setNeed({ info, target: { kind: 'profile' }, className: userProfile.schoolClass.name });
      }
    })();
    return () => { cancelled = true; };
  }, [uid, familyId, classId, hasProfileRotation, closed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!need || closed) return null;

  const close = () => {
    sessionStorage.setItem('rotation_prompt_closed', '1');
    setClosed(true);
  };
  const pick = async (index: number) => {
    setBusy(true);
    try {
      await save({ weekStart: weekStartOf(new Date()), index }, need.target);
      setNeed(null);
    } catch (err) {
      alert('Uložení se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-100 flex items-center justify-center shrink-0">
            <Repeat className="w-5 h-5 text-amber-600" />
          </div>
          <div>
            <div className="text-base font-extrabold text-slate-900">Co máš tento týden?</div>
            <div className="text-xs text-slate-600 mt-0.5">
              V rozvrhu {need.className} se v {need.info.when} střídají předměty po týdnech (T1, T2, T3 …).
              Vyber, co máš <strong>tento týden</strong>, další týdny se dopočítají samy. Kdyby to přestalo sedět
              (třeba po prázdninách), opravíš to v rozvrhu.
            </div>
          </div>
        </div>
        <RotationButtons info={need.info} onPick={pick} busy={busy} />
        <div className="text-right">
          <button type="button" onClick={close} className="text-xs font-semibold text-slate-500 hover:underline cursor-pointer">
            Teď ne
          </button>
        </div>
      </div>
    </div>
  );
};
