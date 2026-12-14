import React, { useEffect, useState } from 'react';
import { MessageSquarePlus, Lightbulb, Bug, Send, Check, Trash2, Inbox, RotateCcw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Family, FamilyFeedback, FeedbackKind } from '../types';
import { sendFeedback, subscribeFeedbackForAdmin, setFeedbackDone, deleteFeedback } from '../services/familyService';

const KINDS: { kind: FeedbackKind; label: string; icon: React.ReactNode; placeholder: string }[] = [
  { kind: 'idea', label: 'Nápad na zlepšení', icon: <Lightbulb className="w-4 h-4 text-amber-500" />, placeholder: 'Co by se hodilo, aby appka uměla?' },
  { kind: 'bug', label: 'Opravit chybu', icon: <Bug className="w-4 h-4 text-rose-500" />, placeholder: 'Co nefunguje? Kde to bylo a co jsi dělal(a)?' },
];

/** Člen: tlačítko „Poslat zpětnou vazbu“ → Nápad / Chyba → text → odeslat adminovi */
export const FeedbackSender: React.FC<{ family: Family | null }> = ({ family }) => {
  const { userProfile } = useAuth();
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const reset = () => { setOpen(false); setKind(null); setText(''); };

  const send = async () => {
    if (!userProfile || !family || !kind || text.trim().length < 3) return;
    setBusy(true);
    try {
      await sendFeedback(userProfile, family.adminUid, kind, text);
      reset();
      setSent(true);
      setTimeout(() => setSent(false), 4000);
    } catch (err) {
      alert('Odeslání se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  const cfg = KINDS.find(k => k.kind === kind);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-3">
      {!open ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm text-slate-600">Máš nápad nebo něco nefunguje? Dej vědět adminovi rodiny.</div>
          <button
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer"
          >
            <MessageSquarePlus className="w-4 h-4" /> Poslat zpětnou vazbu
          </button>
          {sent && <div className="w-full text-xs font-semibold text-emerald-700 flex items-center gap-1"><Check className="w-3.5 h-3.5" /> Odesláno, díky!</div>}
        </div>
      ) : !kind ? (
        <div className="space-y-2">
          <div className="text-sm font-bold text-slate-800">Co chceš poslat?</div>
          <div className="grid grid-cols-2 gap-2">
            {KINDS.map(k => (
              <button
                key={k.kind}
                onClick={() => setKind(k.kind)}
                className="flex items-center justify-center gap-2 px-3 py-3 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50 text-sm font-bold text-slate-700 cursor-pointer"
              >
                {k.icon} {k.label}
              </button>
            ))}
          </div>
          <button onClick={reset} className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">Zrušit</button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="text-sm font-bold text-slate-800 flex items-center gap-2">{cfg?.icon} {cfg?.label}</div>
          <textarea
            autoFocus
            rows={4}
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder={cfg?.placeholder}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <div className="flex justify-between gap-2">
            <button onClick={() => setKind(null)} className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">Zpět</button>
            <button
              onClick={send}
              disabled={busy || text.trim().length < 3}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" /> Odeslat adminovi
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/** Admin: přijatá zpětná vazba dole v záložce Rodina */
export const FeedbackInbox: React.FC = () => {
  const { userProfile } = useAuth();
  const [items, setItems] = useState<FamilyFeedback[]>([]);

  useEffect(() => {
    if (!userProfile) return;
    return subscribeFeedbackForAdmin(userProfile.uid, setItems);
  }, [userProfile]);

  const open = items.filter(i => !i.done);
  const done = items.filter(i => i.done);
  const fail = (err: unknown) => alert('Změna se nepodařila: ' + (err instanceof Error ? err.message : String(err)));

  const Row: React.FC<{ fb: FamilyFeedback }> = ({ fb }) => {
    const cfg = KINDS.find(k => k.kind === fb.kind);
    return (
      <li className={`py-2.5 flex items-start gap-2.5 ${fb.done ? 'opacity-60' : ''}`}>
        <span className="mt-0.5">{cfg?.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-slate-500">
            <strong className="text-slate-700">{fb.fromName}</strong> · {cfg?.label} · {new Date(fb.createdAt).toLocaleDateString('cs-CZ')}
          </div>
          <p className={`text-sm text-slate-800 whitespace-pre-wrap break-words ${fb.done ? 'line-through' : ''}`}>{fb.text}</p>
        </div>
        <button
          onClick={() => setFeedbackDone(fb.id, !fb.done).catch(fail)}
          className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 cursor-pointer"
          title={fb.done ? 'Vrátit mezi nevyřešené' : 'Označit jako vyřešené'}
        >
          {fb.done ? <RotateCcw className="w-4 h-4" /> : <Check className="w-4 h-4" />}
        </button>
        <button
          onClick={() => window.confirm('Smazat tuto zpětnou vazbu?') && deleteFeedback(fb.id).catch(fail)}
          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
          title="Smazat"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </li>
    );
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-2">
      <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
        <Inbox className="w-4 h-4 text-indigo-600" /> Zpětná vazba od členů {open.length > 0 && `(${open.length} nevyřešené)`}
      </h2>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400">Zatím nic nepřišlo. Členové můžou posílat nápady a chyby tady v záložce Rodina.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {[...open, ...done].map(fb => <Row key={fb.id} fb={fb} />)}
        </ul>
      )}
    </div>
  );
};
