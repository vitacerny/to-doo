import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { LogIn, UserPlus, Sparkles, User, Users } from 'lucide-react';
import { AccountType } from '../types';

const NEED_TYPE = 'Zvolte prosím, jestli je účet osobní, nebo rodinný.';

/** Povinná volba typu účtu při zakládání (osobní = se školním rozvrhem, rodinný = bez něj) */
const AccountTypePicker: React.FC<{ value: AccountType | null; onChange: (t: AccountType) => void }> = ({ value, onChange }) => (
  <div>
    <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
      Typ účtu
    </label>
    <div className="grid grid-cols-2 gap-2">
      {([
        { key: 'personal', icon: <User className="w-4 h-4" />, label: 'Osobní', hint: 'se školním rozvrhem' },
        { key: 'family', icon: <Users className="w-4 h-4" />, label: 'Rodinný', hint: 'bez školního rozvrhu' },
      ] as const).map(opt => (
        <button
          key={opt.key}
          type="button"
          onClick={() => onChange(opt.key)}
          aria-pressed={value === opt.key}
          className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-lg border text-sm font-semibold transition cursor-pointer ${
            value === opt.key
              ? 'border-blue-600 bg-blue-50 text-blue-700'
              : 'border-slate-300 text-slate-600 hover:border-slate-400'
          }`}
        >
          <span className="flex items-center gap-1.5">{opt.icon}{opt.label}</span>
          <span className="text-[11px] font-normal text-slate-500">{opt.hint}</span>
        </button>
      ))}
    </div>
  </div>
);

export const AuthModal: React.FC = () => {
  const { login, register, loginAsGuest, loginAsFamilyMember } = useAuth();
  const [loginMode, setLoginMode] = useState<'email' | 'family'>('email');
  const [familyCode, setFamilyCode] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberPassword, setMemberPassword] = useState('');
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [guestName, setGuestName] = useState('');
  const [accountType, setAccountType] = useState<AccountType | null>(null);
  const [guestAccountType, setGuestAccountType] = useState<AccountType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (isRegister) {
        if (!name.trim()) throw new Error('Vyplňte prosím své jméno.');
        if (!accountType) throw new Error(NEED_TYPE);
        await register(email, password, name.trim(), accountType);
      } else {
        await login(email, password);
      }
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Nastala chyba při přihlašování.');
    } finally {
      setLoading(false);
    }
  };

  const handleFamilyLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await loginAsFamilyMember(familyCode, memberName, memberPassword);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Přihlášení do rodiny se nepodařilo.');
    } finally {
      setLoading(false);
    }
  };

  const handleGuestLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestName.trim()) {
      setError('Zadejte prosím své jméno.');
      return;
    }
    if (!guestAccountType) {
      setError(NEED_TYPE);
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await loginAsGuest(guestName.trim(), guestAccountType);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Chyba při přihlášení jako host.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-6 text-white text-center">
          <div className="inline-flex items-center justify-center p-3 bg-white/10 rounded-xl mb-3">
            <Sparkles className="w-8 h-8 text-white" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">Project & Task Manager</h2>
          <p className="text-blue-100 text-sm mt-1">Jednoduchá a moderní týmová správa úkolů</p>
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-600 rounded-lg text-sm">
              {error}
            </div>
          )}

          {/* Přepínač: běžný účet (e-mail) / člen rodiny (kód rodiny + jméno) */}
          <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl mb-4">
            {([
              { key: 'email', label: 'Přihlášení e-mailem', icon: <LogIn className="w-3.5 h-3.5" /> },
              { key: 'family', label: 'Člen rodiny', icon: <Users className="w-3.5 h-3.5" /> },
            ] as const).map(m => (
              <button
                key={m.key}
                type="button"
                onClick={() => { setLoginMode(m.key); setError(null); }}
                className={`flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                  loginMode === m.key ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.icon}{m.label}
              </button>
            ))}
          </div>

          {loginMode === 'family' ? (
            <form onSubmit={handleFamilyLogin} className="space-y-4">
              <p className="text-xs text-slate-500">
                Kód rodiny, jméno a heslo vám dá admin vaší rodiny.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Kód rodiny
                </label>
                <input
                  type="text"
                  required
                  value={familyCode}
                  onChange={(e) => setFamilyCode(e.target.value.toUpperCase())}
                  placeholder="např. K7P2QX"
                  autoCapitalize="characters"
                  autoComplete="off"
                  className="w-full px-3.5 py-2 text-sm font-mono tracking-widest border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Jméno
                </label>
                <input
                  type="text"
                  required
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="např. anicka"
                  autoCapitalize="none"
                  autoComplete="username"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Heslo
                </label>
                <input
                  type="password"
                  required
                  value={memberPassword}
                  onChange={(e) => setMemberPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg shadow-sm hover:shadow transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Users className="w-4 h-4" />
                {loading ? 'Přihlašuji...' : 'Přihlásit se do rodiny'}
              </button>
            </form>
          ) : (<>
          {/* Email / Password Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {isRegister && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Celé Jméno
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="např. Jan Novák"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
            )}

            {isRegister && <AccountTypePicker value={accountType} onChange={setAccountType} />}

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                E-mail
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vas@email.cz"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Heslo
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg shadow-sm hover:shadow transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isRegister ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
              {loading ? 'Zpracovávám...' : isRegister ? 'Vytvořit účet' : 'Přihlásit se'}
            </button>
          </form>

          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={() => {
                setIsRegister(!isRegister);
                setError(null);
              }}
              className="text-xs text-blue-600 hover:underline cursor-pointer"
            >
              {isRegister
                ? 'Již máte účet? Přihlaste se zde'
                : 'Nemáte ještě účet? Zaregistrujte se'}
            </button>
          </div>
          </>)}

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200"></div>
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-2 text-slate-400 font-medium">nebo rychlý testovací vstup</span>
            </div>
          </div>

          {/* Quick guest login */}
          <form onSubmit={handleGuestLogin} className="space-y-3">
            <div>
              <input
                type="text"
                placeholder="Zadejte jméno (např. Petr Svoboda)"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-400"
              />
            </div>
            <AccountTypePicker value={guestAccountType} onChange={setGuestAccountType} />
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-lg text-sm transition cursor-pointer"
            >
              Vstoupit jako host / tester
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
