import React, { useEffect, useMemo, useState } from 'react';
import { Users, UserPlus, Eye, EyeOff, Crown, KeyRound, Pencil, Check, X, RefreshCw, Copy, Gift, Cookie, Newspaper, BellRing, LogIn, CircleDashed } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { FeedbackInbox, FeedbackSender } from './FamilyFeedback';
import { CookieArchive } from './CookieArchive';
import { Family, FamilyMemberSecret, SummaryRequest, UserProfile } from '../types';
import {
  subscribeFamily,
  subscribeFamilyProfiles,
  subscribeMemberSecrets,
  createFamilyMember,
  renameFamily,
  setMemberGifts,
  setMemberCookies,
  hasCookies,
  setMemberSummaries,
  familyNameOf,
  syncFamilyNameToTimetable,
  subscribeSummaryRequests,
  usernameSlug
} from '../services/familyService';

// Adresa appky do textu s přihlášením (z localhostu se pošle ostrá adresa)
const APP_URL = /localhost|127\.0\.0\.1/.test(window.location.hostname)
  ? 'https://to-doo-six.vercel.app'
  : window.location.origin;

const inputCls =
  'w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent';

const randomPassword = () => {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), b => chars[b % chars.length]).join('');
};

/**
 * Záložka Rodina: admin vidí kód rodiny, členy i jejich hesla a přidává nové členy.
 * Člen vidí, kdo je v rodině.
 */
export const FamilyPanel: React.FC = () => {
  const { userProfile } = useAuth();
  const familyId = userProfile?.familyId;
  const isAdmin = userProfile?.familyRole === 'admin';

  const [family, setFamily] = useState<Family | null>(null);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [secrets, setSecrets] = useState<FamilyMemberSecret[]>([]);
  const [requests, setRequests] = useState<SummaryRequest[]>([]);

  useEffect(() => {
    if (!familyId) return;
    const unsubs = [subscribeFamily(familyId, setFamily), subscribeFamilyProfiles(familyId, setProfiles)];
    if (isAdmin) unsubs.push(subscribeMemberSecrets(familyId, setSecrets));
    if (isAdmin && userProfile) unsubs.push(subscribeSummaryRequests(userProfile.uid, setRequests));
    return () => unsubs.forEach(u => u());
  }, [familyId, isAdmin, userProfile?.uid]);

  const members = useMemo(() => {
    const list = [...profiles];
    // admin nahoře, pak podle jména
    return list.sort((a, b) =>
      (a.familyRole === 'admin' ? 0 : 1) - (b.familyRole === 'admin' ? 0 : 1) ||
      familyNameOf(a).localeCompare(familyNameOf(b), 'cs'));
  }, [profiles]);
  const secretByUid = useMemo(() => new Map(secrets.map(s => [s.uid, s])), [secrets]);

  if (!familyId) {
    return (
      <div className="max-w-3xl mx-auto w-full p-6 flex items-center justify-center gap-2 text-sm text-slate-500">
        <RefreshCw className="w-4 h-4 animate-spin" /> Zakládám vaši rodinu…
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto w-full p-4 sm:p-6 space-y-5">
      <FamilyHeader family={family} familyId={familyId} isAdmin={isAdmin} />

      {isAdmin && requests.filter(r => r.familyId === familyId).length > 0 && (
        <div className="bg-amber-50 rounded-2xl border border-amber-200 shadow-sm p-4 space-y-2">
          <h2 className="text-sm font-extrabold text-amber-900 flex items-center gap-2">
            <BellRing className="w-4 h-4" /> Žádosti o zapnutí souhrnů
          </h2>
          {requests.filter(r => r.familyId === familyId).map(r => (
            <div key={r.uid} className="flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-slate-800">{r.displayName}</span>
              <div className="flex gap-1.5">
                <button
                  onClick={() => setMemberSummaries(familyId, r.uid, true).catch(err => alert('Schválení se nepodařilo: ' + err))}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
                >
                  Schválit
                </button>
                <button
                  onClick={() => setMemberSummaries(familyId, r.uid, false).catch(err => alert('Zamítnutí se nepodařilo: ' + err))}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-600 text-xs font-bold hover:bg-white cursor-pointer"
                >
                  Zamítnout
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-3">
        <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Users className="w-4 h-4 text-indigo-600" /> Členové rodiny ({members.length})
          {isAdmin && (() => {
            const never = members.filter(m => m.familyRole === 'member' && !m.firstLoginAt).length;
            return never > 0 ? (
              <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">
                {never === 1 ? '1 se ještě nepřihlásil' : `${never} se ještě nepřihlásili`}
              </span>
            ) : null;
          })()}
        </h2>
        <ul className="divide-y divide-slate-100">
          {members.map(m => (
            <MemberRow
              key={m.uid}
              member={m}
              secret={isAdmin ? secretByUid.get(m.uid) : undefined}
              familyCode={familyId}
              isMe={m.uid === userProfile?.uid}
              gifts={m.familyRole === 'admin' || !!family?.giftsMembers?.includes(m.uid)}
              onToggleGifts={isAdmin && m.familyRole !== 'admin'
                ? (on) => setMemberGifts(familyId, m.uid, on).catch(err => alert('Změna se nepodařila: ' + err))
                : undefined}
              cookies={hasCookies(m, family)}
              onToggleCookies={isAdmin && family
                ? (on) => setMemberCookies(family, m.uid, on).catch(err => alert('Změna se nepodařila: ' + err))
                : undefined}
              summaries={m.familyRole === 'admin' || !!family?.summariesMembers?.includes(m.uid)}
              onToggleSummaries={isAdmin && m.familyRole !== 'admin'
                ? (on) => setMemberSummaries(familyId, m.uid, on).catch(err => alert('Změna se nepodařila: ' + err))
                : undefined}
            />
          ))}
        </ul>
        {!isAdmin && (
          <p className="text-xs text-slate-500">Když zapomenete heslo, zeptejte se admina rodiny.</p>
        )}
      </div>

      {isAdmin && <AddMemberForm familyId={familyId} />}

      {isAdmin && <CookieArchive familyId={familyId} />}

      {isAdmin ? <FeedbackInbox family={family} /> : <FeedbackSender family={family} />}
    </div>
  );
};

const FamilyHeader: React.FC<{ family: Family | null; familyId: string; isAdmin: boolean }> = ({ family, familyId, isAdmin }) => {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [copied, setCopied] = useState(false);

  const save = async () => {
    if (name.trim()) await renameFamily(familyId, name.trim());
    setEditing(false);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(familyId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // schránka nemusí být dostupná
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 shrink-0 rounded-xl bg-gradient-to-tr from-indigo-600 to-purple-600 text-white flex items-center justify-center">
          <Users className="w-5 h-5" />
        </div>
        {editing ? (
          <div className="flex items-center gap-1.5">
            <input value={name} onChange={e => setName(e.target.value)} className={inputCls} autoFocus />
            <button onClick={save} className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg cursor-pointer" title="Uložit"><Check className="w-4 h-4" /></button>
            <button onClick={() => setEditing(false)} className="p-2 text-slate-400 hover:bg-slate-100 rounded-lg cursor-pointer" title="Zrušit"><X className="w-4 h-4" /></button>
          </div>
        ) : (
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold text-slate-900 flex items-center gap-2 truncate">
              {family?.name || 'Rodina'}
              {isAdmin && (
                <button
                  onClick={() => { setName(family?.name || ''); setEditing(true); }}
                  className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                  title="Přejmenovat rodinu"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
            </h1>
            <p className="text-xs text-slate-500">{isAdmin ? 'Jste admin této rodiny.' : 'Jste členem této rodiny.'}</p>
          </div>
        )}
      </div>

      {/* kód rodiny vidí všichni členové */}
      <div className="text-left sm:text-right">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Kód rodiny pro přihlášení</div>
          <button
            onClick={copyCode}
            className="mt-0.5 inline-flex items-center gap-2 font-mono text-lg font-extrabold tracking-widest text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-1 rounded-lg cursor-pointer"
            title="Zkopírovat kód"
          >
            {familyId}
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          </button>
        </div>
    </div>
  );
};

/** Admin: jestli se člen už do appky přihlásil a kdy ji naposledy otevřel */
const LoginStatus: React.FC<{ member: UserProfile }> = ({ member }) => {
  if (!member.firstLoginAt) {
    return (
      <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-full">
        <CircleDashed className="w-3 h-3" /> Ještě se nikdy nepřihlásil(a)
      </div>
    );
  }
  const last = new Date(member.lastActiveAt || member.firstLoginAt);
  const dayDiff = Math.round((new Date(new Date().toDateString()).getTime() - new Date(last.toDateString()).getTime()) / 86400000);
  const time = `${last.getHours()}:${String(last.getMinutes()).padStart(2, '0')}`;
  const when = dayDiff <= 0 ? `dnes ${time}` : dayDiff === 1 ? `včera ${time}` : `${last.getDate()}. ${last.getMonth() + 1}.${last.getFullYear() !== new Date().getFullYear() ? ` ${last.getFullYear()}` : ''}`;
  return (
    <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full" title={`Poprvé přihlášen(a) ${new Date(member.firstLoginAt).toLocaleString('cs-CZ')}`}>
      <LogIn className="w-3 h-3" /> Přihlášen(a) · naposledy v appce {when}
    </div>
  );
};

const MemberRow: React.FC<{
  member: UserProfile;
  secret?: FamilyMemberSecret;
  familyCode: string;
  isMe: boolean;
  gifts: boolean;
  onToggleGifts?: (on: boolean) => void;
  cookies: boolean;
  onToggleCookies?: (on: boolean) => void;
  summaries: boolean;
  onToggleSummaries?: (on: boolean) => void;
}> = ({ member, secret, familyCode, isMe, gifts, onToggleGifts, cookies, onToggleCookies, summaries, onToggleSummaries }) => {
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  // Admin: jméno, pod kterým ho vidí rodina (v účtu zůstává původní)
  const { updateMyProfile } = useAuth();
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const saveFamilyName = async () => {
    const name = nameDraft.trim();
    const value = name && name !== member.displayName ? name : '';
    try {
      await updateMyProfile({ familyDisplayName: value });
      await syncFamilyNameToTimetable(member.uid, value || member.displayName);
      setRenaming(false);
    } catch (err) {
      alert('Přejmenování se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  // Text s přihlašovacími údaji k poslání (např. na WhatsApp)
  const copyLogin = async () => {
    if (!secret) return;
    const text = [
      `Ahoj! Tady je přihlášení do naší rodinné appky to-doo: ${APP_URL}`,
      'Otevři odkaz, zvol „Člen rodiny“ a zadej:',
      `Kód rodiny: ${familyCode}`,
      `Přihlašovací jméno: ${secret.username}`,
      `Heslo: ${secret.password}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('Zkopíruj si text (Ctrl+C):', text);
    }
  };
  return (
    <li className="py-3 space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-xs font-bold uppercase shrink-0">
        {(familyNameOf(member) || '?')[0]}
      </div>
      <div className="min-w-0 flex-1">
        {renaming ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={e => { e.preventDefault(); saveFamilyName(); }}
          >
            <input
              autoFocus
              value={nameDraft}
              onChange={e => setNameDraft(e.target.value)}
              placeholder={member.displayName}
              maxLength={40}
              className="px-2 py-1 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 w-40"
            />
            <button type="submit" className="p-1 text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer" title="Uložit"><Check className="w-4 h-4" /></button>
            <button type="button" onClick={() => setRenaming(false)} className="p-1 text-slate-400 hover:bg-slate-100 rounded cursor-pointer" title="Zrušit"><X className="w-4 h-4" /></button>
          </form>
        ) : (
        <div className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
          {familyNameOf(member)}
          {isMe && member.familyRole === 'admin' && (
            <button
              onClick={() => { setNameDraft(familyNameOf(member)); setRenaming(true); }}
              className="p-0.5 text-slate-400 hover:text-indigo-600 cursor-pointer"
              title="Změnit jméno, pod kterým tě vidí rodina"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          {member.familyRole === 'admin' && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 rounded-full">
              <Crown className="w-3 h-3" /> admin
            </span>
          )}
          {isMe && <span className="text-[10px] font-semibold text-slate-400">(vy)</span>}
        </div>
        )}
        {isMe && member.familyRole === 'admin' && member.familyDisplayName && member.familyDisplayName !== member.displayName && (
          <div className="text-xs text-slate-500">rodina tě vidí takhle, v účtu jsi „{member.displayName}“</div>
        )}
        {member.username && <div className="text-xs text-slate-500">jméno pro přihlášení: <span className="font-mono">{member.username}</span></div>}
        {secret && member.familyRole === 'member' && <LoginStatus member={member} />}
      </div>
      {secret && (
        <div className="flex items-center gap-1.5 text-xs pl-11 sm:pl-0">
          <KeyRound className="w-3.5 h-3.5 text-slate-400" />
          <span className="font-mono text-slate-700 min-w-[5rem]">{showPassword ? secret.password : '••••••••'}</span>
          <button
            onClick={() => setShowPassword(v => !v)}
            className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
            title={showPassword ? 'Skrýt heslo' : 'Zobrazit heslo'}
          >
            {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={copyLogin}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition ${
              copied ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-slate-200 text-slate-600 hover:border-indigo-300 hover:text-indigo-700'
            }`}
            title="Zkopíruje text s odkazem na appku, kódem rodiny, jménem a heslem – stačí ho vložit do WhatsAppu"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Zkopírováno' : 'Kopírovat přihlášení'}
          </button>
        </div>
      )}
      </div>
      {(onToggleGifts || onToggleCookies || onToggleSummaries) && (
      <div className="flex flex-wrap items-center gap-1.5 pl-11">
        {onToggleGifts && (
          <label
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold cursor-pointer select-none transition ${gifts ? 'bg-indigo-50 border-indigo-300 text-indigo-800' : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'}`}
            title="Záložka Vánoční dárky"
          >
            <input type="checkbox" className="accent-indigo-600" checked={gifts} onChange={e => onToggleGifts(e.target.checked)} />
            <Gift className="w-3.5 h-3.5 text-rose-500" /> Dárky
          </label>
        )}
        {onToggleCookies && (
          <label
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold cursor-pointer select-none transition ${cookies ? 'bg-indigo-50 border-indigo-300 text-indigo-800' : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'}`}
            title={(member.familyRole === 'admin' ? 'Záložka Cukroví (společná pro rodinu) – můžeš si ji vypnout' : 'Záložka Cukroví (společná pro rodinu)') + '. Je vidět od 1. 12. do konce vánočních prázdnin.'}
          >
            <input type="checkbox" className="accent-indigo-600" checked={cookies} onChange={e => onToggleCookies(e.target.checked)} />
            <Cookie className="w-3.5 h-3.5 text-orange-500" /> Cukroví
          </label>
        )}
        {onToggleSummaries && (
          <label
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold cursor-pointer select-none transition ${summaries ? 'bg-indigo-50 border-indigo-300 text-indigo-800' : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'}`}
            title="Souhrny dne (ranní, hlavní, odpolední)"
          >
            <input type="checkbox" className="accent-indigo-600" checked={summaries} onChange={e => onToggleSummaries(e.target.checked)} />
            <Newspaper className="w-3.5 h-3.5 text-indigo-500" /> Souhrny
          </label>
        )}
      </div>
      )}
    </li>
  );
};

const AddMemberForm: React.FC<{ familyId: string }> = ({ familyId }) => {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [password, setPassword] = useState(randomPassword);
  const [giftsEnabled, setGiftsEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const effectiveUsername = usernameTouched ? username : usernameSlug(displayName);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setDone(null);
    setBusy(true);
    try {
      await createFamilyMember(familyId, effectiveUsername, displayName.trim(), password, giftsEnabled);
      setDone(`${displayName.trim()} se přihlásí kódem ${familyId}, jménem „${usernameSlug(effectiveUsername)}“ a heslem „${password}“.`);
      setDisplayName('');
      setUsername('');
      setUsernameTouched(false);
      setPassword(randomPassword());
      setGiftsEnabled(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-3">
      <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
        <UserPlus className="w-4 h-4 text-indigo-600" /> Přidat člena rodiny
      </h2>
      {error && <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{error}</div>}
      {done && <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-sm">Účet je vytvořený. {done}</div>}
      <div className="grid sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Jméno</label>
          <input required value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="např. Anička" className={inputCls} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Jméno pro přihlášení</label>
          <input
            required
            value={effectiveUsername}
            onChange={e => { setUsername(e.target.value); setUsernameTouched(true); }}
            placeholder="anicka"
            autoCapitalize="none"
            className={`${inputCls} font-mono`}
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Heslo</label>
          <div className="flex gap-1">
            <input required minLength={6} value={password} onChange={e => setPassword(e.target.value)} className={`${inputCls} font-mono`} />
            <button
              type="button"
              onClick={() => setPassword(randomPassword())}
              className="px-2 text-slate-400 hover:text-indigo-600 cursor-pointer"
              title="Vygenerovat jiné heslo"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
        <input type="checkbox" checked={giftsEnabled} onChange={e => setGiftsEnabled(e.target.checked)} />
        <Gift className="w-4 h-4 text-rose-500" /> Může používat záložku Vánoční dárky
      </label>
      <p className="text-xs text-slate-500">Heslo uvidíte v seznamu členů. Člen si ho sám změnit nemůže, když ho zapomene, zeptá se vás.</p>
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={busy}
          className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-lg disabled:opacity-50 cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          {busy ? 'Vytvářím…' : 'Vytvořit účet člena'}
        </button>
      </div>
    </form>
  );
};
