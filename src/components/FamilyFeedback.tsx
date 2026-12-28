import React, { useEffect, useRef, useState } from 'react';
import { MessageSquarePlus, Lightbulb, Bug, Send, Check, Trash2, Inbox, RotateCcw, NotebookPen, CheckCheck, Plus, GripVertical, ArrowLeftRight, MessageCircle, PartyPopper, HelpCircle, Info, ChevronDown, ChevronUp } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Family, FamilyFeedback, FeedbackKind, FeedbackPriority } from '../types';
import { sendFeedback, subscribeFeedbackForAdmin, setFeedbackDone, setFeedbackPriority, updateFeedback, deleteFeedback, backfillFeedbackDoneAt } from '../services/familyService';
import { compareOpenFeedback, feedbackDropPatch } from '../services/feedbackOrder';
import { askQuestion, rejectWithExplanation, resolveFeedback, reopenFeedback, subscribeMyFeedback, answerQuestion, markNoticeSeen, markPopupShown, reactToResolution, noticeActive, isFromMember } from '../services/feedbackFlow';
import { markNoticesSeen, subscribeMyNotices } from '../services/familyNoticeService';

const KINDS: { kind: FeedbackKind; label: string; icon: React.ReactNode; placeholder: string }[] = [
  { kind: 'idea', label: 'Nápad na zlepšení', icon: <Lightbulb className="w-4 h-4 text-amber-500" />, placeholder: 'Co by se hodilo, aby appka uměla?' },
  { kind: 'bug', label: 'Opravit chybu', icon: <Bug className="w-4 h-4 text-rose-500" />, placeholder: 'Co nefunguje? Kde to bylo a co jsi dělal(a)?' },
];

// Priorita nastavená autorem (1 = nejvyšší)
const PRIORITIES: Record<FeedbackKind, { p: FeedbackPriority; label: string }[]> = {
  bug: [{ p: 1, label: 'Hoří to' }, { p: 2, label: 'Nepříjemné' }, { p: 3, label: 'Dá se vydržet' }],
  idea: [{ p: 1, label: 'Moc by se hodilo' }, { p: 2, label: 'Bylo by fajn' }, { p: 3, label: 'Jen nápad' }],
};
const PRIORITY_STYLE: Record<FeedbackPriority, { on: string; chip: string }> = {
  1: { on: 'border-rose-400 bg-rose-50 text-rose-800', chip: 'bg-rose-50 border-rose-200 text-rose-700' },
  2: { on: 'border-amber-400 bg-amber-50 text-amber-800', chip: 'bg-amber-50 border-amber-200 text-amber-700' },
  3: { on: 'border-slate-400 bg-slate-100 text-slate-700', chip: 'bg-slate-50 border-slate-200 text-slate-600' },
};
const priorityLabel = (fb: FamilyFeedback) => fb.priority ? PRIORITIES[fb.kind].find(x => x.p === fb.priority)?.label : undefined;

/** Vlákno: otázky a vysvětlení admina, odpovědi člena, poznámka k vyřešení */
const Thread: React.FC<{ fb: FamilyFeedback; adminView: boolean }> = ({ fb, adminView }) => {
  const msgs = fb.thread || [];
  if (msgs.length === 0 && !fb.resolutionNote) return null;
  const who = (by: 'admin' | 'member') => by === 'admin' ? (adminView ? 'Ty' : 'Admin') : (adminView ? fb.fromName : 'Ty');
  return (
    <div className="mt-1.5 space-y-1">
      {msgs.map((m, i) => (
        <div
          key={i}
          className={`text-xs rounded-lg px-2.5 py-1.5 whitespace-pre-wrap break-words ${
            m.type === 'explanation' ? 'bg-slate-100 text-slate-700'
            : m.by === 'admin' ? 'bg-indigo-50 text-indigo-900 mr-6' : 'bg-emerald-50 text-emerald-900 ml-6'}`}
        >
          <strong>{m.type === 'explanation' ? 'Proč se to nezmění' : m.type === 'question' ? `Otázka (${who(m.by)})` : `Odpověď (${who(m.by)})`}:</strong> {m.text}
        </div>
      ))}
      {fb.resolutionNote && (
        <div className="text-xs rounded-lg px-2.5 py-1.5 bg-emerald-50 text-emerald-900 whitespace-pre-wrap break-words">
          <strong>Co se změnilo:</strong> {fb.resolutionNote}
        </div>
      )}
    </div>
  );
};

const PriorityPicker: React.FC<{ kind: FeedbackKind; value: FeedbackPriority | null; onChange: (p: FeedbackPriority) => void }> = ({ kind, value, onChange }) => (
  <div className="flex flex-wrap items-center gap-1.5">
    <span className="text-xs font-bold text-slate-600">Jak moc to spěchá?</span>
    {PRIORITIES[kind].map(o => (
      <button
        key={o.p}
        type="button"
        onClick={() => onChange(o.p)}
        className={`px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${value === o.p ? PRIORITY_STYLE[o.p].on : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
      >
        {o.label}
      </button>
    ))}
  </div>
);

/** Admin: štítek priority u položky – kliknutím jde priorita změnit */
const PriorityChip: React.FC<{ fb: FamilyFeedback; editable: boolean }> = ({ fb, editable }) => {
  const [open, setOpen] = useState(false);
  const label = priorityLabel(fb);
  if (!editable) {
    return label && fb.priority ? <span className={`ml-1 px-1.5 py-px rounded-full border text-[10px] font-bold ${PRIORITY_STYLE[fb.priority].chip}`}>{label}</span> : null;
  }
  if (open) {
    return (
      <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
        {PRIORITIES[fb.kind].map(o => (
          <button
            key={o.p}
            onClick={() => {
              setOpen(false);
              if (o.p !== fb.priority) setFeedbackPriority(fb.id, o.p).catch(err => alert('Změna se nepodařila: ' + (err instanceof Error ? err.message : String(err))));
            }}
            className={`px-1.5 py-px rounded-full border text-[10px] font-bold cursor-pointer ${fb.priority === o.p ? PRIORITY_STYLE[o.p].on : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
          >
            {o.label}
          </button>
        ))}
        <button onClick={() => setOpen(false)} className="px-1 text-[10px] font-bold text-slate-400 hover:text-slate-700 cursor-pointer">✕</button>
      </span>
    );
  }
  return (
    <button
      onClick={() => setOpen(true)}
      title="Změnit prioritu"
      className={`ml-1 px-1.5 py-px rounded-full border text-[10px] font-bold cursor-pointer hover:ring-2 hover:ring-indigo-200 ${fb.priority ? PRIORITY_STYLE[fb.priority].chip : 'border-dashed border-slate-300 text-slate-400'}`}
    >
      {label || '+ priorita'}
    </button>
  );
};

/** Člen: tlačítko „Poslat zpětnou vazbu“ → Nápad / Chyba → text → odeslat adminovi */
export const FeedbackSender: React.FC<{ family: Family | null }> = ({ family }) => {
  const { userProfile } = useAuth();
  const [related, setRelated] = useState<FamilyFeedback | null>(null);
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [priority, setPriority] = useState<FeedbackPriority | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const reset = () => { setOpen(false); setKind(null); setText(''); setPriority(null); setRelated(null); };

  const send = async () => {
    if (!userProfile || !family || !kind || !priority || text.trim().length < 3) return;
    setBusy(true);
    try {
      await sendFeedback(userProfile, family.adminUid, kind, text, priority, related?.id);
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
    <div className="space-y-4">
    <MyFeedbackBox onOtherProblem={(fb) => { setRelated(fb); setKind(null); setOpen(true); }} />
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-3">
      {related && open && (
        <div className="text-xs text-slate-500 bg-slate-50 rounded-lg px-2.5 py-1.5">
          Navazuje na: <span className="italic">{related.text.length > 120 ? related.text.slice(0, 120) + '…' : related.text}</span>
        </div>
      )}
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
          <PriorityPicker kind={kind} value={priority} onChange={setPriority} />
          <div className="flex justify-between gap-2">
            <button onClick={() => { setKind(null); setPriority(null); }} className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">Zpět</button>
            <button
              onClick={send}
              disabled={busy || !priority || text.trim().length < 3}
              title={!priority ? 'Vyber, jak moc to spěchá' : undefined}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" /> Odeslat adminovi
            </button>
          </div>
        </div>
      )}
    </div>
    </div>
  );
};

/** Člen: odpovědi admina na jeho zpětnou vazbu (otázky, vysvětlení, vyřešené k vyzkoušení) */
const MyFeedbackBox: React.FC<{ onOtherProblem: (fb: FamilyFeedback) => void }> = ({ onOtherProblem }) => {
  const { userProfile } = useAuth();
  const uid = userProfile?.uid;
  const [items, setItems] = useState<FamilyFeedback[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => { if (uid) return subscribeMyFeedback(uid, setItems); }, [uid]);
  // Viděl to tady – push k tomu už posílat nemusíme
  useEffect(() => {
    if (!uid) return;
    return subscribeMyNotices(uid, list => {
      const ids = list.filter(n => n.kind === 'feedback').map(n => n.id);
      if (ids.length) markNoticesSeen(ids).catch(() => {});
    });
  }, [uid]);

  const active = items.filter(fb => fb.awaitingAnswer || noticeActive(fb));
  if (active.length === 0) return null;

  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try { await fn(); } catch (err) { fail(err); } finally { setBusy(null); }
  };

  return (
    <div className="bg-white rounded-2xl border border-indigo-200 shadow-sm p-5 space-y-3">
      <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
        <MessageCircle className="w-4 h-4 text-indigo-600" /> Odpovědi na tvou zpětnou vazbu
      </h2>
      <ul className="space-y-3">
        {active.map(fb => {
          const cfg = KINDS.find(k => k.kind === fb.kind);
          const resolved = fb.done && !fb.rejected && fb.memberNotice?.type === 'resolved';
          return (
            <li key={fb.id} className="rounded-xl border border-slate-200 p-3 space-y-1.5">
              <div className="text-xs font-bold flex items-center gap-1.5">
                {fb.awaitingAnswer ? <><HelpCircle className="w-3.5 h-3.5 text-indigo-600" /><span className="text-indigo-700">Admin se ptá</span></>
                  : resolved ? <><PartyPopper className="w-3.5 h-3.5 text-emerald-600" /><span className="text-emerald-700">Vyřešeno – zkus to prosím</span></>
                  : <><Info className="w-3.5 h-3.5 text-slate-500" /><span className="text-slate-600">Tohle se měnit nebude</span></>}
                <span className="font-normal text-slate-400">· {cfg?.label} · {new Date(fb.createdAt).toLocaleDateString('cs-CZ')}</span>
              </div>
              <p className="text-sm text-slate-800 whitespace-pre-wrap break-words">{fb.text}</p>
              <Thread fb={fb} adminView={false} />
              {fb.awaitingAnswer && (
                <div className="flex gap-2 items-start pt-1">
                  <textarea
                    rows={2}
                    value={answers[fb.id] || ''}
                    onChange={e => setAnswers(a => ({ ...a, [fb.id]: e.target.value }))}
                    placeholder="Tvoje odpověď…"
                    className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    disabled={busy === fb.id || (answers[fb.id] || '').trim().length < 1}
                    onClick={() => run(fb.id, async () => { await answerQuestion(fb, answers[fb.id]); setAnswers(a => ({ ...a, [fb.id]: '' })); })}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" /> Odpovědět
                  </button>
                </div>
              )}
              {resolved && !fb.awaitingAnswer && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button disabled={busy === fb.id} onClick={() => run(fb.id, () => reactToResolution(fb, 'fixed'))}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer disabled:opacity-50">Už v pořádku</button>
                  <button disabled={busy === fb.id} onClick={() => run(fb.id, () => reactToResolution(fb, 'unchanged'))}
                    className="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-bold hover:bg-rose-50 cursor-pointer disabled:opacity-50">Nic se nezměnilo</button>
                  <button disabled={busy === fb.id} onClick={() => run(fb.id, async () => { await reactToResolution(fb, 'other'); onOtherProblem(fb); })}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer disabled:opacity-50">Jiný problém</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

/**
 * Člen (kdekoliv v appce): zaznamená první zobrazení odpovědí admina (od něj běží 24 h)
 * a ukáže okno „Vyřešeno“ – až po průvodci a novinkách (blocked).
 */
export const FeedbackUpdates: React.FC<{ blocked: boolean; onOpenFamily: () => void }> = ({ blocked, onOpenFamily }) => {
  const { userProfile } = useAuth();
  const uid = userProfile?.familyRole === 'member' ? userProfile.uid : null;
  const [items, setItems] = useState<FamilyFeedback[]>([]);
  const [noticeIds, setNoticeIds] = useState<Record<string, string[]>>({});
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const marking = useRef(new Set<string>());

  useEffect(() => { if (!uid) { setItems([]); return; } return subscribeMyFeedback(uid, setItems); }, [uid]);
  useEffect(() => {
    if (!uid) return;
    return subscribeMyNotices(uid, list => {
      const map: Record<string, string[]> = {};
      list.filter(n => n.kind === 'feedback' && n.feedbackId).forEach(n => { (map[n.feedbackId!] ||= []).push(n.id); });
      setNoticeIds(map);
    });
  }, [uid]);

  useEffect(() => {
    items.filter(fb => fb.memberNotice && !fb.memberNotice.firstSeenAt && !marking.current.has(fb.id)).forEach(fb => {
      marking.current.add(fb.id);
      markNoticeSeen(fb).catch(err => console.warn('Záznam zobrazení selhal:', err));
    });
  }, [items]);

  const fb = items.find(i => i.done && !i.rejected && i.memberNotice?.type === 'resolved' && !i.memberNotice.popupShown && noticeActive(i) && !closed.has(i.id));
  if (!uid || blocked || !fb) return null;

  const close = (open: boolean) => {
    setClosed(c => new Set(c).add(fb.id));
    markPopupShown(fb).catch(err => console.warn(err));
    const ids = noticeIds[fb.id];
    if (ids?.length) markNoticesSeen(ids).catch(() => {});
    if (open) onOpenFamily();
  };

  return (
    <div className="fixed inset-0 z-[74] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl p-5 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-100 flex items-center justify-center shrink-0">
            <PartyPopper className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="text-base font-extrabold text-slate-900">Vyřešeno! Zkus to prosím</div>
        </div>
        <div className="text-xs text-slate-500">Tvoje {fb.kind === 'bug' ? 'hlášení chyby' : 'nápad'} ze dne {new Date(fb.createdAt).toLocaleDateString('cs-CZ')}:</div>
        <p className="text-sm text-slate-800 whitespace-pre-wrap break-words bg-slate-50 rounded-xl px-3 py-2">{fb.text}</p>
        {fb.resolutionNote && (
          <p className="text-sm text-emerald-900 whitespace-pre-wrap break-words bg-emerald-50 rounded-xl px-3 py-2"><strong>Co se změnilo:</strong> {fb.resolutionNote}</p>
        )}
        <p className="text-xs text-slate-500">Až to vyzkoušíš, dej vědět v záložce Rodina dole: Už v pořádku / Nic se nezměnilo / Jiný problém.</p>
        <div className="flex justify-end gap-2">
          <button onClick={() => close(true)} className="px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">Otevřít Rodinu</button>
          <button onClick={() => close(false)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 cursor-pointer">Vyzkouším to</button>
        </div>
      </div>
    </div>
  );
};

// Nevyřešené: chyby před nápady, pak priorita (nejvyšší nahoře), pak ruční pořadí / od nejstarší
const byPriority = compareOpenFeedback;

const fail = (err: unknown) => alert('Změna se nepodařila: ' + (err instanceof Error ? err.message : String(err)));

/** Admin: vlastní poznámka sám sobě (Nápad / Chyba) – uloží se jako zpětná vazba od sebe */
const SelfNoteForm: React.FC<{ family: Family | null }> = ({ family }) => {
  const { userProfile } = useAuth();
  const [kind, setKind] = useState<FeedbackKind>('idea');
  const [text, setText] = useState('');
  const [priority, setPriority] = useState<FeedbackPriority | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !family || !priority || text.trim().length < 3) return;
    setBusy(true);
    try {
      await sendFeedback(userProfile, family.adminUid, kind, text, priority);
      setText('');
      setPriority(null);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="space-y-2 pt-1">
      <div className="flex gap-1.5">
        {KINDS.map(k => (
          <button
            key={k.kind}
            type="button"
            onClick={() => { setKind(k.kind); setPriority(null); }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${kind === k.kind ? 'border-indigo-400 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
          >
            {k.icon} {k.label}
          </button>
        ))}
      </div>
      <PriorityPicker kind={kind} value={priority} onChange={setPriority} />
      <div className="flex gap-2 items-start">
        <textarea
          rows={2}
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={kind === 'bug' ? 'Co je potřeba opravit?' : 'Co by se hodilo přidat nebo vylepšit?'}
          className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          type="submit"
          disabled={busy || !priority || text.trim().length < 3}
          title={!priority ? 'Vyber, jak moc to spěchá' : undefined}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4" /> Přidat
        </button>
      </div>
    </form>
  );
};

/**
 * Admin: zpětná vazba dole v záložce Rodina, ve třech seznamech –
 * od členů (nahoře), vlastní poznámky (uprostřed), vyřešené (dole, od nejnovějších).
 */
export const FeedbackInbox: React.FC<{ family: Family | null }> = ({ family }) => {
  const { userProfile } = useAuth();
  const [items, setItems] = useState<FamilyFeedback[]>([]);

  useEffect(() => {
    if (!userProfile) return;
    return subscribeFeedbackForAdmin(userProfile.uid, setItems);
  }, [userProfile]);

  // Admin seznam právě vidí – push k tomu už není potřeba. Karta na pozadí se nepočítá,
  // jinak by záložka zapomenutá na počítači umlčela oznámení na telefonu.
  const adminUid = userProfile?.uid;
  useEffect(() => {
    if (!adminUid) return;
    let ids: string[] = [];
    const mark = () => {
      if (!ids.length || document.visibilityState !== 'visible') return;
      const seen = ids;
      ids = [];
      markNoticesSeen(seen).catch(() => {});
    };
    const unsub = subscribeMyNotices(adminUid, list => {
      ids = list.filter(n => n.kind === 'feedback').map(n => n.id);
      mark();
    });
    document.addEventListener('visibilitychange', mark);
    return () => { unsub(); document.removeEventListener('visibilitychange', mark); };
  }, [adminUid]);

  // Starším vyřešeným chybí datum vyřešení – doplní se jednou jako „teď“
  const backfilled = useRef(new Set<string>());
  useEffect(() => {
    items.filter(i => i.done && !i.doneAt && !backfilled.current.has(i.id)).forEach(i => {
      backfilled.current.add(i.id);
      backfillFeedbackDoneAt(i.id).catch(err => console.warn('Doplnění data vyřešení selhalo:', err));
    });
  }, [items]);

  const me = userProfile?.uid;
  const fromMembers = items.filter(i => !i.done && i.fromUid !== me).sort(byPriority);
  const mine = items.filter(i => !i.done && i.fromUid === me).sort(byPriority);
  // Vyřešené od naposledy vyřešených (bez data vyřešení = právě teď, než se doplní)
  const doneKey = (i: FamilyFeedback) => i.doneAt || '9999';
  const done = items.filter(i => i.done).sort((a, b) => doneKey(b).localeCompare(doneKey(a)) || b.createdAt.localeCompare(a.createdAt));

  // Každý seznam ukazuje jen prvních pár položek, zbytek jde rozbalit
  const VISIBLE = 3;
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const visible = (key: string, list: FamilyFeedback[]) => {
    if (expanded[key] || list.length <= VISIBLE) return list;
    // otevřený panel (odpověď / vyřešení) nesmí zmizet v zabalené části
    const idx = panel ? list.findIndex(i => i.id === panel.id) : -1;
    return idx >= VISIBLE ? list.slice(0, idx + 1) : list.slice(0, VISIBLE);
  };
  const toggleMore = (key: string, list: FamilyFeedback[]) => list.length > VISIBLE && (
    <button
      onClick={() => setExpanded(e => ({ ...e, [key]: !e[key] }))}
      className="w-full flex items-center justify-center gap-1 pt-2 text-xs font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
    >
      {expanded[key]
        ? <><ChevronUp className="w-3.5 h-3.5" /> Skrýt</>
        : <><ChevronDown className="w-3.5 h-3.5" /> Zobrazit další ({list.length - visible(key, list).length})</>}
    </button>
  );

  // Panel pod položkou: vyřešení s poznámkou, otázka členovi, nebo vysvětlení (zamítnutí)
  const [panel, setPanel] = useState<{ id: string; mode: 'resolve' | 'question' | 'explain' } | null>(null);
  const [panelText, setPanelText] = useState('');
  const [panelBusy, setPanelBusy] = useState(false);
  const openPanel = (id: string, mode: 'resolve' | 'question' | 'explain') => { setPanel({ id, mode }); setPanelText(''); };
  const submitPanel = async (fb: FamilyFeedback) => {
    if (!panel || !userProfile) return;
    const t = panelText.trim();
    if (panel.mode !== 'resolve' && t.length < 2) return;
    setPanelBusy(true);
    try {
      if (panel.mode === 'resolve') await resolveFeedback(userProfile, fb, t);
      else if (panel.mode === 'question') await askQuestion(userProfile, fb, t);
      else await rejectWithExplanation(userProfile, fb, t);
      setPanel(null);
      setPanelText('');
    } catch (err) {
      fail(err);
    } finally {
      setPanelBusy(false);
    }
  };
  const panelFor = (fb: FamilyFeedback) => {
    if (panel?.id !== fb.id) return null;
    const mode = panel.mode;
    const name = fb.fromName || 'člen';
    return (
      <div className="mt-2 rounded-xl border border-indigo-200 bg-indigo-50/50 p-2.5 space-y-2">
        {mode === 'resolve' ? (
          <div className="text-xs font-bold text-emerald-800">Co se změnilo? <span className="font-normal text-slate-500">(nepovinné – {name} to uvidí v okně „Vyřešeno“ a dostane upozornění)</span></div>
        ) : (
          <div className="flex gap-1.5">
            {(['question', 'explain'] as const).map(m => (
              <button key={m} type="button" onClick={() => setPanel({ id: fb.id, mode: m })}
                className={`px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${mode === m ? 'border-indigo-400 bg-white text-indigo-800' : 'border-transparent text-slate-600 hover:bg-white'}`}>
                {m === 'question' ? 'Otázka (pro upřesnění)' : 'Vysvětlení – nebude se měnit'}
              </button>
            ))}
          </div>
        )}
        <textarea
          autoFocus
          rows={2}
          value={panelText}
          onChange={e => setPanelText(e.target.value)}
          placeholder={mode === 'resolve' ? 'Např. Opraveno, rozvrh teď ukazuje i hodiny navíc.' : mode === 'question' ? 'Na co se chceš zeptat?' : 'Proč se to měnit nebude? (člen už na to nebude moct reagovat)'}
          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setPanel(null)} className="px-3 py-1.5 text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer">Zrušit</button>
          <button
            type="button"
            onClick={() => submitPanel(fb)}
            disabled={panelBusy || (mode !== 'resolve' && panelText.trim().length < 2)}
            className={`px-3 py-1.5 rounded-lg text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${mode === 'resolve' ? 'bg-emerald-600 hover:bg-emerald-700' : mode === 'explain' ? 'bg-slate-700 hover:bg-slate-800' : 'bg-indigo-600 hover:bg-indigo-700'}`}
          >
            {mode === 'resolve' ? 'Označit jako vyřešené' : mode === 'question' ? 'Poslat otázku' : 'Poslat vysvětlení a uzavřít'}
          </button>
        </div>
      </div>
    );
  };

  // Přetahování myší v seznamech nevyřešených (od členů / moje poznámky – každý zvlášť)
  const [drag, setDrag] = useState<{ id: string; list: 'members' | 'mine' } | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const finishDrop = (list: FamilyFeedback[], listName: 'members' | 'mine') => {
    if (drag && drag.list === listName && dropAt !== null) {
      const patch = feedbackDropPatch(list, drag.id, dropAt);
      if (patch) updateFeedback(drag.id, patch).catch(fail);
    }
    setDrag(null);
    setDropAt(null);
  };

  // Pozn.: řádek je obyčejná funkce (ne komponenta), aby se při přetahování nepřekresloval nanovo
  const row = (fb: FamilyFeedback, list?: FamilyFeedback[], listName?: 'members' | 'mine', index = 0) => {
    const cfg = KINDS.find(k => k.kind === fb.kind);
    const draggable = !!list && !!listName && panel?.id !== fb.id;
    const member = isFromMember(fb);
    const lastMsg = fb.thread?.[fb.thread.length - 1];
    const relatedFb = fb.relatedTo ? items.find(i => i.id === fb.relatedTo) : undefined;
    const lineBefore = draggable && drag?.list === listName && dropAt === index && drag.id !== fb.id;
    const lineAfter = draggable && drag?.list === listName && dropAt === index + 1 && index === list!.length - 1 && drag.id !== fb.id;
    return (
      <li
        key={fb.id}
        onDragOver={draggable ? (e) => {
          if (drag?.list !== listName) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          const at = e.clientY < r.top + r.height / 2 ? index : index + 1;
          if (at !== dropAt) setDropAt(at);
        } : undefined}
        onDrop={draggable ? (e) => { e.preventDefault(); finishDrop(list!, listName!); } : undefined}
        onDragEnd={draggable ? () => { setDrag(null); setDropAt(null); } : undefined}
        className={`py-2.5 flex items-start gap-2.5 relative ${fb.done ? 'opacity-60' : ''} ${drag?.id === fb.id ? 'opacity-40' : ''}`}
      >
        {lineBefore && <span className="absolute -top-px left-0 right-0 h-0.5 bg-indigo-500 rounded-full" />}
        {lineAfter && <span className="absolute -bottom-px left-0 right-0 h-0.5 bg-indigo-500 rounded-full" />}
        {/* Táhne se jen za úchyt – kdyby byl draggable celý řádek, nešel by označit a zkopírovat text */}
        {draggable && (
          <span
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', fb.id);
              const li = e.currentTarget.closest('li');
              if (li) e.dataTransfer.setDragImage(li, 10, 16);
              setDrag({ id: fb.id, list: listName! });
            }}
            className="mt-0.5 -mr-1.5 text-slate-300 hover:text-slate-500 cursor-grab shrink-0"
            title="Přetažením změníš pořadí"
          >
            <GripVertical className="w-4 h-4" />
          </span>
        )}
        <span className="mt-0.5">{cfg?.icon}</span>
        <div className="min-w-0 flex-1">
          <div className="text-xs text-slate-500">
            <strong className="text-slate-700">{fb.fromUid === me ? 'Já' : fb.fromName}</strong> · {cfg?.label}
            <PriorityChip fb={fb} editable={!fb.done} />
            {' '}· {new Date(fb.createdAt).toLocaleDateString('cs-CZ')}
            {fb.done && fb.doneAt && <> · {fb.rejected ? 'uzavřeno' : 'vyřešeno'} {new Date(fb.doneAt).toLocaleDateString('cs-CZ')}</>}
            {fb.rejected && <span className="ml-1 px-1.5 py-px rounded-full border text-[10px] font-bold bg-slate-100 border-slate-300 text-slate-600">nebude se měnit</span>}
            {!fb.done && fb.awaitingAnswer && <span className="ml-1 px-1.5 py-px rounded-full border text-[10px] font-bold bg-indigo-50 border-indigo-200 text-indigo-700">čeká na odpověď</span>}
            {!fb.done && !fb.awaitingAnswer && lastMsg?.by === 'member' && <span className="ml-1 px-1.5 py-px rounded-full border text-[10px] font-bold bg-emerald-50 border-emerald-300 text-emerald-700">odpověděl(a)</span>}
            {!fb.done && fb.reopenedByMember && <span className="ml-1 px-1.5 py-px rounded-full border text-[10px] font-bold bg-rose-50 border-rose-300 text-rose-700">po vyřešení: nic se nezměnilo</span>}
            {fb.done && fb.memberReaction === 'fixed' && <span className="ml-1 px-1.5 py-px rounded-full border text-[10px] font-bold bg-emerald-50 border-emerald-300 text-emerald-700">potvrzeno: už v pořádku</span>}
            {fb.done && fb.memberReaction === 'other' && <span className="ml-1 px-1.5 py-px rounded-full border text-[10px] font-bold bg-amber-50 border-amber-300 text-amber-700">poslal(a) jiný problém</span>}
          </div>
          {relatedFb && <div className="text-[11px] text-slate-500 italic">Navazuje na: {relatedFb.text.length > 100 ? relatedFb.text.slice(0, 100) + '…' : relatedFb.text}</div>}
          <p className={`text-sm text-slate-800 whitespace-pre-wrap break-words ${fb.done ? 'line-through' : ''}`}>{fb.text}</p>
          <Thread fb={fb} adminView />
          {panelFor(fb)}
        </div>
        <button
          onClick={() => fb.done ? reopenFeedback(fb).catch(fail) : member ? openPanel(fb.id, 'resolve') : setFeedbackDone(fb.id, true).catch(fail)}
          className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 cursor-pointer"
          title={fb.done ? 'Vrátit mezi nevyřešené' : 'Označit jako vyřešené'}
        >
          {fb.done ? <RotateCcw className="w-4 h-4" /> : <Check className="w-4 h-4" />}
        </button>
        {!fb.done && member && (
          <button
            onClick={() => openPanel(fb.id, 'question')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
            title="Odpovědět (otázka nebo vysvětlení)"
          >
            <MessageCircle className="w-4 h-4" />
          </button>
        )}
        {!fb.done && (
          <button
            onClick={() => updateFeedback(fb.id, { kind: fb.kind === 'bug' ? 'idea' : 'bug' }).catch(fail)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
            title={fb.kind === 'bug' ? 'Změnit na nápad na zlepšení' : 'Změnit na chybu'}
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>
        )}
        <button
          onClick={() => window.confirm(fb.fromUid === me ? 'Smazat tuto poznámku?' : 'Smazat tuto zpětnou vazbu?') && deleteFeedback(fb.id).catch(fail)}
          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
          title="Smazat"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-2">
        <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <Inbox className="w-4 h-4 text-indigo-600" /> Zpětná vazba od členů {fromMembers.length > 0 && `(${fromMembers.length} nevyřešené)`}
        </h2>
        {fromMembers.length === 0 ? (
          <p className="text-xs text-slate-400">Nic nevyřešeného. Členové můžou posílat nápady a chyby tady v záložce Rodina.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible('members', fromMembers).map((fb, i) => row(fb, fromMembers, 'members', i))}
          </ul>
        )}
        {toggleMore('members', fromMembers)}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-2">
        <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
          <NotebookPen className="w-4 h-4 text-indigo-600" /> Moje poznámky {mine.length > 0 && `(${mine.length})`}
        </h2>
        {mine.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {visible('mine', mine).map((fb, i) => row(fb, mine, 'mine', i))}
          </ul>
        )}
        {toggleMore('mine', mine)}
        <SelfNoteForm family={family} />
      </div>

      {done.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-2">
          <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <CheckCheck className="w-4 h-4 text-emerald-600" /> Vyřešené ({done.length})
          </h2>
          <ul className="divide-y divide-slate-100">
            {visible('done', done).map(fb => row(fb))}
          </ul>
          {toggleMore('done', done)}
        </div>
      )}
    </div>
  );
};
