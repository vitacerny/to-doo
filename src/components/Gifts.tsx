import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Edit2, ExternalLink, Gift, Lightbulb, Plus, Search, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { ChristmasGift, GiftOccasion, GiftOccasionType, GiftStatus } from '../types';
import { useAuth } from '../context/AuthContext';
import { createChristmasGift, deleteChristmasGift, updateChristmasGift } from '../services/firestoreService';
import { deleteGiftOccasion, newOccasionId, saveGiftOccasion } from '../services/giftOccasionService';
import {
  CHRISTMAS_ID, GiftInstance, OCCASION_EMOJI, daysBetween, giftPlace, groupGifts, inDaysText, instanceKey, instanceOf,
  isBought, occasionTitle, sameName, yearForCelebration
} from '../services/giftOccasions';
import { todayIso } from '../data/schoolHolidays';

const STATUS: Record<GiftStatus, { label: string; cls: string }> = {
  idea: { label: '💡 Nápad', cls: 'bg-amber-50 border-amber-200 text-amber-700' },
  to_buy: { label: '🛍️ Koupit', cls: 'bg-blue-50 border-blue-200 text-blue-700' },
  bought: { label: '✔️ Koupeno', cls: 'bg-purple-50 border-purple-200 text-purple-700' },
  wrapped: { label: '🎁 Zabaleno', cls: 'bg-emerald-50 border-emerald-200 text-emerald-700' },
};
const STATUSES = Object.keys(STATUS) as GiftStatus[];
const MONTHS = ['ledna', 'února', 'března', 'dubna', 'května', 'června', 'července', 'srpna', 'září', 'října', 'listopadu', 'prosince'];
const input = 'w-full text-sm px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-rose-500';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

const dateText = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' });
};
const kc = (n: number) => `${n.toLocaleString('cs-CZ')} Kč`;
const fail = (err: unknown) => alert('Uložení se nepodařilo: ' + (err instanceof Error ? err.message : String(err)));

/** Přesun dárku mezi nápady (koupený zůstane koupený) */
const toIdeas = (g: ChristmasGift) =>
  updateChristmasGift(g.id, { occasionId: '', occasionYear: 0, status: isBought(g) ? g.status : 'idea' });

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
    <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 max-h-[90vh] overflow-y-auto">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-bold text-slate-800">{title}</h3>
        <button type="button" onClick={onClose} title="Zavřít" className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-5 h-5" /></button>
      </div>
      {children}
    </div>
  </div>
);

const FormButtons: React.FC<{ onClose: () => void; label: string; disabled?: boolean }> = ({ onClose, label, disabled }) => (
  <div className="flex justify-end gap-3 pt-2">
    <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 cursor-pointer">Zrušit</button>
    <button type="submit" disabled={disabled} className="px-5 py-2 text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-lg disabled:opacity-50 cursor-pointer">{label}</button>
  </div>
);

// ---------- Formulář příležitosti ----------

const OccasionForm: React.FC<{
  userId: string;
  editing: GiftInstance | null;
  gifts: ChristmasGift[]; // dárky upravovaného ročníku
  people: string[];
  today: string;
  onClose: () => void;
}> = ({ userId, editing, gifts, people, today, onClose }) => {
  const o = editing?.occasion;
  const [type, setType] = useState<GiftOccasionType>(o?.type || 'birthday');
  const [person, setPerson] = useState(o?.person || '');
  const [title, setTitle] = useState(o?.title || '');
  const [repeat, setRepeat] = useState(o ? !o.date : false);
  const [month, setMonth] = useState(o?.monthDay ? Number(o.monthDay.slice(0, 2)) : Number(today.slice(5, 7)));
  const [day, setDay] = useState(o?.monthDay ? Number(o.monthDay.slice(3)) : Number(today.slice(8)));
  const [date, setDate] = useState(o?.date || '');
  const [celebration, setCelebration] = useState((editing && o?.celebrations?.[String(editing.year)]) || '');

  const yearly = type !== 'other' || repeat;
  const daysInMonth = new Date(2028, month, 0).getDate();
  const valid = (type === 'other' ? title.trim() : person.trim()) && (yearly || date);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const pad = (n: number) => String(n).padStart(2, '0');
    const next: GiftOccasion = {
      id: o?.id || newOccasionId(),
      userId,
      type,
      person: person.trim(),
      ...(type === 'other' ? { title: title.trim() } : {}),
      ...(yearly ? { monthDay: `${pad(month)}-${pad(Math.min(day, daysInMonth))}` } : { date }),
      createdAt: o?.createdAt || new Date().toISOString(),
    };
    const celebrations = { ...(o?.celebrations || {}) };
    if (editing) delete celebrations[String(editing.year)];
    let year = editing?.year ?? 0;
    if (celebration) {
      year = yearForCelebration(next, celebration);
      if (Math.abs(daysBetween(instanceOf(next, year).date, celebration)) > 90) {
        alert('Den oslavy je moc daleko od samotného data (víc než 90 dní). Zkontroluj ho prosím.');
        return;
      }
      celebrations[String(year)] = celebration;
    }
    if (Object.keys(celebrations).length) next.celebrations = celebrations;
    if (!editing && celebration && celebration < today) { alert('Den oslavy už proběhl – vyber budoucí, nebo ho nech prázdný.'); return; }
    if (!editing && next.date && instanceOf(next, 0).end < today) { alert('Tohle datum už proběhlo – vyber budoucí.'); return; }
    saveGiftOccasion(next).catch(fail);
    // Oslava posunutá přes Nový rok patří k jinému ročníku – dárky jdou s ní
    if (editing && celebration && year !== editing.year) {
      gifts.forEach(g => updateChristmasGift(g.id, { occasionId: next.id, occasionYear: year }).catch(fail));
    }
    onClose();
  };

  return (
    <Modal title={editing ? 'Upravit příležitost' : 'Nová příležitost'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {!editing && (
          <div className="grid grid-cols-3 gap-1.5">
            {([['birthday', '🎂 Narozeniny'], ['nameday', '💐 Svátek'], ['other', '🎁 Jiné']] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setType(k)}
                className={`px-2 py-2 rounded-xl border text-xs font-bold cursor-pointer ${type === k ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>
                {label}
              </button>
            ))}
          </div>
        )}
        {type === 'other' && (
          <label className="block"><span className={labelCls}>Co se slaví *</span>
            <input className={input} value={title} onChange={e => setTitle(e.target.value)} placeholder="např. Svatba, Výročí…" />
          </label>
        )}
        <label className="block"><span className={labelCls}>Kdo slaví {type === 'other' ? '(nepovinné)' : '*'}</span>
          <input className={input} list="gift-people" value={person} onChange={e => setPerson(e.target.value)} placeholder="např. Máma" />
        </label>
        <datalist id="gift-people">{people.map(p => <option key={p} value={p} />)}</datalist>
        {type === 'other' && !editing && (
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" checked={repeat} onChange={e => setRepeat(e.target.checked)} className="w-4 h-4 accent-rose-600" /> Opakuje se každý rok
          </label>
        )}
        {yearly ? (
          <div><span className={labelCls}>Kdy (každý rok) *</span>
            <div className="grid grid-cols-[5rem_1fr] gap-2">
              <select aria-label="Den" className={input} value={Math.min(day, daysInMonth)} onChange={e => setDay(Number(e.target.value))}>
                {Array.from({ length: daysInMonth }, (_, i) => <option key={i} value={i + 1}>{i + 1}.</option>)}
              </select>
              <select aria-label="Měsíc" className={input} value={month} onChange={e => setMonth(Number(e.target.value))}>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </div>
          </div>
        ) : (
          <label className="block"><span className={labelCls}>Datum *</span>
            <input type="date" className={input} value={date} onChange={e => setDate(e.target.value)} />
          </label>
        )}
        <label className="block"><span className={labelCls}>Den oslavy (nepovinné, jde doplnit i změnit později)</span>
          <input type="date" className={input} value={celebration} onChange={e => setCelebration(e.target.value)} />
        </label>
        <FormButtons onClose={onClose} label={editing ? 'Uložit změny' : 'Přidat příležitost'} disabled={!valid} />
      </form>
    </Modal>
  );
};

// ---------- Formulář dárku / nápadu ----------

const GiftForm: React.FC<{
  userId: string;
  editing: ChristmasGift | null;
  place: GiftInstance | null; // null = nápad bez termínu
  choices: GiftInstance[];
  people: string[];
  onClose: () => void;
}> = ({ userId, editing, place, choices, people, onClose }) => {
  const [recipient, setRecipient] = useState(editing ? editing.recipient : place?.occasion.person || '');
  const [title, setTitle] = useState(editing?.title || '');
  const [price, setPrice] = useState(editing?.price ? String(editing.price) : '');
  const [status, setStatus] = useState<GiftStatus>(editing?.status || 'idea');
  const [link, setLink] = useState(editing?.link || '');
  const [notes, setNotes] = useState(editing?.notes || '');
  const [placeKey, setPlaceKey] = useState(place?.key || '');
  const options = place && !choices.some(c => c.key === place.key) ? [place, ...choices] : choices;
  const target = options.find(c => c.key === placeKey) || null;
  const valid = title.trim() && (!target || recipient.trim());

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const parsed = parseFloat(price.replace(',', '.'));
    const data = {
      recipient: recipient.trim(),
      title: title.trim(),
      price: Number.isNaN(parsed) ? undefined : parsed,
      status,
      link: link.trim(),
      notes: notes.trim(),
      occasionId: target?.occasion.id || '',
      occasionYear: target?.year || 0,
    };
    (editing ? updateChristmasGift(editing.id, data) : createChristmasGift({ ...data, userId })).catch(fail);
    onClose();
  };

  return (
    <Modal title={editing ? 'Upravit dárek' : target ? 'Nový dárek' : 'Nový nápad'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block"><span className={labelCls}>Co *</span>
          <input autoFocus className={input} value={title} onChange={e => setTitle(e.target.value)} placeholder="např. Kniha o zahradě" />
        </label>
        <label className="block"><span className={labelCls}>Pro koho {target ? '*' : '(nepovinné)'}</span>
          <input className={input} list="gift-people-2" value={recipient} onChange={e => setRecipient(e.target.value)} placeholder="např. Máma" />
        </label>
        <datalist id="gift-people-2">{people.map(p => <option key={p} value={p} />)}</datalist>
        <label className="block"><span className={labelCls}>K jaké příležitosti</span>
          <select className={input} value={placeKey} onChange={e => {
            setPlaceKey(e.target.value);
            const c = options.find(x => x.key === e.target.value);
            if (c?.occasion.person && !recipient.trim()) setRecipient(c.occasion.person);
          }}>
            <option value="">💡 Nápad bez termínu</option>
            {options.map(c => <option key={c.key} value={c.key}>{OCCASION_EMOJI[c.occasion.type]} {occasionTitle(c.occasion, c.year)}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={labelCls}>Cena (Kč)</span>
            <input type="number" min="0" step="any" className={input} value={price} onChange={e => setPrice(e.target.value)} />
          </label>
          <label className="block"><span className={labelCls}>Stav</span>
            <select className={input} value={status} onChange={e => setStatus(e.target.value as GiftStatus)}>
              {STATUSES.map(s => <option key={s} value={s}>{STATUS[s].label}</option>)}
            </select>
          </label>
        </div>
        <label className="block"><span className={labelCls}>Odkaz (nepovinné)</span>
          <input className={input} value={link} onChange={e => setLink(e.target.value)} placeholder="https://…" />
        </label>
        <label className="block"><span className={labelCls}>Poznámky (velikost, barva, kde koupit…)</span>
          <textarea rows={2} className={input} value={notes} onChange={e => setNotes(e.target.value)} />
        </label>
        <FormButtons onClose={onClose} label={editing ? 'Uložit změny' : 'Přidat'} disabled={!valid} />
      </form>
    </Modal>
  );
};

// ---------- Záložka ----------

/** Dárky podle příležitostí: nadcházející, nápady bez termínu a proběhlé. Vidí je jen vlastník. */
export const Gifts: React.FC<{ gifts: ChristmasGift[]; occasions: GiftOccasion[] | null }> = ({ gifts, occasions }) => {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid || '';
  const today = todayIso();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [showPast, setShowPast] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<GiftStatus | 'all'>('all');
  const [giftForm, setGiftForm] = useState<{ editing: ChristmasGift | null; place: GiftInstance | null } | null>(null);
  const [occasionForm, setOccasionForm] = useState<{ editing: GiftInstance | null } | null>(null);

  const groups = useMemo(() => groupGifts(occasions || [], gifts, uid, today), [occasions, gifts, uid, today]);
  const people = useMemo(() => [...new Set([...gifts.map(g => g.recipient), ...(occasions || []).map(o => o.person)].map(p => (p || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'cs')), [gifts, occasions]);

  if (!occasions) return <p className="p-10 text-center text-sm text-slate-500">Načítám dárky…</p>;

  const choices = groups.upcoming.map(u => u.instance);
  const instances = new Map([...groups.upcoming, ...groups.past].map(x => [x.instance.key, x.instance]));
  const placeOf = (g: ChristmasGift) => {
    const p = giftPlace(g);
    return (p && instances.get(instanceKey(p.occasionId, p.year))) || null;
  };
  const leftovers = groups.past.map(p => ({ ...p, gifts: p.gifts.filter(g => !isBought(g)) })).filter(p => p.gifts.length);

  const applyIdea = (g: ChristmasGift, i: GiftInstance) => {
    const recipient = g.recipient || i.occasion.person;
    if (!recipient) { setGiftForm({ editing: { ...g, status: isBought(g) ? g.status : 'to_buy' }, place: i }); return; } // Vánoce: doplnit, pro koho je
    updateChristmasGift(g.id, { occasionId: i.occasion.id, occasionYear: i.year, recipient, status: isBought(g) ? g.status : 'to_buy' }).catch(fail);
    setOpen(o => ({ ...o, [i.key]: true }));
  };
  const remove = (g: ChristmasGift) => {
    if (window.confirm(`Opravdu smazat „${g.title}“?`)) deleteChristmasGift(g.id).catch(fail);
  };
  const removeOccasion = (i: GiftInstance, list: ChristmasGift[]) => {
    const o = i.occasion;
    if (!window.confirm(`Smazat příležitost „${occasionTitle(o)}“?${o.date ? '' : ' Přestane se ukazovat i v dalších letech.'}${list.length ? `\n\nDárky z ní (${list.length}) se přesunou mezi nápady.` : ''}`)) return;
    groups.upcoming.filter(u => u.instance.occasion.id === o.id).forEach(u => u.gifts.forEach(g => toIdeas(g).catch(fail)));
    const hasPast = groups.past.some(p => p.instance.occasion.id === o.id);
    (hasPast ? saveGiftOccasion({ ...o, deleted: true }) : deleteGiftOccasion(o.id)).catch(fail);
  };

  const giftCard = (g: ChristmasGift, withPlace = false) => {
    const place = placeOf(g);
    return (
      <div key={g.id} className="bg-white rounded-xl border border-slate-200 p-3 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-800 break-words">{g.title}</div>
            <div className="text-xs text-slate-500">
              {g.recipient || 'Pro kohokoli'}{withPlace && place ? ` · ${occasionTitle(place.occasion, place.year)}` : ''}
            </div>
          </div>
          <div className="flex shrink-0">
            {place && (
              <button onClick={() => toIdeas(g).catch(fail)} title="Přesunout do nápadů" className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50 cursor-pointer"><Undo2 className="w-3.5 h-3.5" /></button>
            )}
            <button onClick={() => setGiftForm({ editing: g, place })} title="Upravit" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"><Edit2 className="w-3.5 h-3.5" /></button>
            <button onClick={() => remove(g)} title="Smazat" className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
        </div>
        {g.notes && <p className="text-xs text-slate-500 whitespace-pre-line break-words">{g.notes}</p>}
        {g.link && (
          <a href={/^https?:\/\//i.test(g.link) ? g.link : `https://${g.link}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline font-medium">
            <ExternalLink className="w-3 h-3" /> Odkaz
          </a>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 mt-auto">
          <span className="text-xs font-bold text-slate-700">{g.price !== undefined ? kc(g.price) : ''}</span>
          <div className="flex flex-wrap gap-1.5">
            {!place && (
              <select aria-label="Použít k příležitosti" value="" onChange={e => { const i = choices.find(c => c.key === e.target.value); if (i) applyIdea(g, i); }}
                className="text-xs font-semibold px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 cursor-pointer max-w-[9rem]">
                <option value="">Použít…</option>
                {choices.map(c => <option key={c.key} value={c.key}>{OCCASION_EMOJI[c.occasion.type]} {occasionTitle(c.occasion, c.year)}</option>)}
              </select>
            )}
            <select aria-label="Stav dárku" value={g.status} onChange={e => updateChristmasGift(g.id, { status: e.target.value as GiftStatus }).catch(fail)}
              className={`text-xs font-semibold px-2 py-1 rounded-lg border cursor-pointer ${(STATUS[g.status] || STATUS.idea).cls}`}>
              {STATUSES.map(s => <option key={s} value={s}>{STATUS[s].label}</option>)}
            </select>
          </div>
        </div>
      </div>
    );
  };
  const grid = (list: ChristmasGift[], withPlace = false) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{list.map(g => giftCard(g, withPlace))}</div>
  );

  const occasionCard = ({ instance: i, gifts: list }: { instance: GiftInstance; gifts: ChristmasGift[] }, past = false) => {
    const o = i.occasion;
    const isOpen = !!open[i.key];
    const bought = list.filter(isBought).length;
    const total = list.reduce((s, g) => s + (Number(g.price) || 0), 0);
    const ideas = past ? [] : groups.ideas.filter(g => !o.person || !g.recipient || sameName(g.recipient) === sameName(o.person));
    const own = o.person ? ideas.filter(g => g.recipient).length : ideas.length;
    return (
      <div key={i.key} className="bg-white rounded-2xl border border-slate-200 shadow-sm">
        <button type="button" aria-expanded={isOpen} onClick={() => setOpen(s => ({ ...s, [i.key]: !isOpen }))} className="w-full text-left p-4 flex items-center gap-3 cursor-pointer">
          <span className="text-2xl shrink-0">{OCCASION_EMOJI[o.type]}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-slate-800 break-words">{occasionTitle(o, i.year)}</span>
            <span className="block text-xs text-slate-500">
              {past ? '' : <strong className="text-rose-600">{inDaysText(daysBetween(today, i.target))} · </strong>}
              {dateText(i.date)}{i.celebration ? ` · oslava ${dateText(i.celebration)}` : ''}
            </span>
            <span className="block text-xs text-slate-500">
              {list.length ? `${bought} z ${list.length} koupeno${total ? ` · ${kc(total)}` : ''}` : 'zatím nic nemáš'}
              {own > 0 && <span className="text-amber-700"> · 💡 {o.person ? `nápady pro: ${o.person}` : 'nápady'} ({own})</span>}
            </span>
          </span>
          {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
        </button>
        {isOpen && (
          <div className="px-4 pb-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              {!past && <button onClick={() => setGiftForm({ editing: null, place: i })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"><Plus className="w-3.5 h-3.5" /> Přidat dárek</button>}
              {o.id !== CHRISTMAS_ID && !o.deleted && (
                <button onClick={() => setOccasionForm({ editing: i })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"><Edit2 className="w-3.5 h-3.5" /> Datum a oslava</button>
              )}
              {o.id !== CHRISTMAS_ID && !past && (
                <button onClick={() => removeOccasion(i, list)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-rose-700 text-xs font-bold hover:bg-rose-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /> Smazat příležitost</button>
              )}
            </div>
            {list.length > 0 && grid(list)}
            {ideas.length > 0 && (
              <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3 space-y-1.5">
                <div className="text-xs font-bold text-amber-800">💡 Z nápadů se může hodit</div>
                {ideas.map(g => (
                  <div key={g.id} className="flex items-center justify-between gap-2 text-sm text-slate-700">
                    <span className="min-w-0 break-words">{g.title} <span className="text-xs text-slate-500">· {g.recipient || 'pro kohokoli'}</span></span>
                    <button onClick={() => applyIdea(g, i)} className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-800 text-xs font-bold hover:bg-amber-100 cursor-pointer shrink-0">Použít</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const q = sameName(search);
  const filtering = !!q || statusFilter !== 'all';
  const found = gifts.filter(g => (statusFilter === 'all' || g.status === statusFilter)
    && [g.title, g.recipient, g.notes || ''].some(t => sameName(t).includes(q)));
  const ideaGroups = [...new Set(groups.ideas.map(g => sameName(g.recipient)))].sort((a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b, 'cs')))
    .map(key => groups.ideas.filter(g => sameName(g.recipient) === key));

  return (
    <div className="max-w-5xl mx-auto w-full p-4 sm:p-6 space-y-6">
      <div className="rounded-3xl bg-gradient-to-r from-rose-600 to-violet-700 p-6 sm:p-8 text-white shadow-xl">
        <h1 className="text-3xl font-extrabold flex items-center gap-3">Dárky <Gift className="w-7 h-7 text-amber-300" /></h1>
        <p className="mt-2 text-rose-100 text-sm">Narozeniny, svátky, Vánoce i všechno ostatní. Seznam vidíš jen ty.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button onClick={() => setOccasionForm({ editing: null })} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-rose-700 font-bold text-sm hover:bg-rose-50 cursor-pointer"><Plus className="w-4 h-4" /> Přidat příležitost</button>
          <button onClick={() => setGiftForm({ editing: null, place: null })} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/15 border border-white/40 font-bold text-sm hover:bg-white/25 cursor-pointer"><Lightbulb className="w-4 h-4" /> Přidat nápad</button>
        </div>
      </div>

      {leftovers.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-3">
          <div>
            <h2 className="text-sm font-extrabold text-amber-900 flex items-center gap-1.5"><Sparkles className="w-4 h-4" /> Je po oslavě – co s nekoupenými dárky?</h2>
            <p className="text-xs text-amber-800">Jestli jsi něco z toho přece jen dal(a), změň stav na Koupeno dole v části Proběhlé.</p>
          </div>
          {leftovers.map(p => (
            <div key={p.instance.key} className="space-y-1.5">
              <div className="text-xs font-bold text-slate-600">{OCCASION_EMOJI[p.instance.occasion.type]} {occasionTitle(p.instance.occasion, p.instance.year)}</div>
              {p.gifts.map(g => (
                <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-xl border border-amber-200 px-3 py-2">
                  <span className="text-sm text-slate-800 min-w-0 break-words">{g.title} <span className="text-xs text-slate-500">· {g.recipient}</span></span>
                  <span className="flex flex-wrap gap-1.5">
                    <button onClick={() => toIdeas(g).catch(fail)} className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer">Do nápadů</button>
                    <button onClick={() => remove(g)} className="px-2.5 py-1 rounded-lg border border-slate-300 text-slate-600 text-xs font-bold hover:bg-slate-50 cursor-pointer">Zahodit</button>
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {gifts.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Hledat dárek, člověka nebo poznámku…" className={`${input} pl-9`} />
          </div>
          <select aria-label="Filtr stavu" value={statusFilter} onChange={e => setStatusFilter(e.target.value as GiftStatus | 'all')} className={`${input} !w-auto`}>
            <option value="all">Všechny stavy</option>
            {STATUSES.map(s => <option key={s} value={s}>{STATUS[s].label}</option>)}
          </select>
        </div>
      )}

      {filtering ? (
        found.length ? grid(found, true) : <p className="text-sm text-slate-500 text-center py-8">Nic takového tu není.</p>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-slate-800">Co se blíží</h2>
            {groups.upcoming.map(u => occasionCard(u))}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-slate-800">Nápady bez termínu {groups.ideas.length > 0 && <span className="text-sm text-slate-400">({groups.ideas.length})</span>}</h2>
            {ideaGroups.length === 0 && <p className="text-sm text-slate-500">Napadlo tě něco, ale ještě nevíš k čemu? Zapiš si to sem tlačítkem „Přidat nápad“.</p>}
            {ideaGroups.map(list => (
              <div key={sameName(list[0].recipient) || '-'} className="space-y-2">
                <h3 className="text-sm font-bold text-slate-600">{list[0].recipient || 'Pro kohokoli'}</h3>
                {grid(list)}
              </div>
            ))}
          </section>

          {groups.past.length > 0 && (
            <section className="space-y-3">
              <button type="button" aria-expanded={showPast} onClick={() => setShowPast(v => !v)} className="flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-slate-900 cursor-pointer">
                {showPast ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} Proběhlé ({groups.past.length})
              </button>
              {showPast && groups.past.map(p => occasionCard(p, true))}
            </section>
          )}
        </>
      )}

      {occasionForm && (
        <OccasionForm userId={uid} editing={occasionForm.editing} today={today} people={people}
          gifts={occasionForm.editing ? [...groups.upcoming, ...groups.past].find(x => x.instance.key === occasionForm.editing!.key)?.gifts || [] : []}
          onClose={() => setOccasionForm(null)} />
      )}
      {giftForm && (
        <GiftForm userId={uid} editing={giftForm.editing} place={giftForm.place} choices={choices} people={people} onClose={() => setGiftForm(null)} />
      )}
    </div>
  );
};
