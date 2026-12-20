// Push upozornění lektorům: doučování v knihovně v den / čas, kdy má Krajská knihovna Vysočiny
// (Volný výběr) zavřeno – svátek, vánoční doba, zavírací den nebo kratší otevírací doba.
// V appce lektorovi vyskočí okno s volbami (zrušit / kancl / kavárna); push dostane jen ten,
// kdo má zapnutá oznámení. Každá hodina se ohlásí jednou (kolekce library_alerts, jen pro server);
// nově nalezené hodiny jednoho lektora přijdou v jednom souhrnném upozornění.
//
// Spouští se s upozorněními členů (.github/workflows/member-summaries.yml, každých 15 minut),
// ale kontroluje jen přes den a zhruba jednou za hodinu, ať se šetří čtení Firestore.

import { db, sendToUser, pragueNow } from './push-lib.mjs';

const DAYS_BEFORE = 14;
const force = process.argv.includes('--force');
const now = pragueNow();
if (!force && (now.hour < 8 || now.hour > 20 || now.minute >= 15)) {
  console.log('Knihovna: teď se nekontroluje.');
  process.exit(0);
}

const app = await import('./app.bundle.mjs');

let hours = null;
try {
  const res = await fetch('https://www.kkvysociny.cz/oteviraci-doba', { headers: { Accept: 'text/html' } });
  if (res.ok) hours = app.parseLibraryHoursHtml(await res.text(), new Date(`${now.date}T12:00:00`));
} catch (err) {
  console.log('Stránka knihovny není dostupná:', err?.message || err);
}
if (!hours) {
  console.log('Otevírací dobu se nepodařilo přečíst – použije se běžná doba a státní svátky.');
  hours = app.DEFAULT_LIBRARY_HOURS;
}

const addDays = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const limit = addDays(now.date, DAYS_BEFORE);
const nowTime = `${String(now.hour).padStart(2, '0')}:${String(now.minute).padStart(2, '0')}`;
const DAY_NAMES = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'];

const snap = await db.collection('calendar_events').where('tutoring.place', '==', 'library').get();
let found = 0, sent = 0;
const byUser = new Map(); // userId -> [{ id, e, lib, when, ref }]
for (const docSnap of snap.docs) {
  const e = docSnap.data();
  if (!e.date || e.date < now.date || e.date > limit) continue;
  if (e.date === now.date && (e.endTime || e.startTime || '23:59') <= nowTime) continue;
  const lib = app.libraryConflict(e.date, e.startTime, e.endTime, hours);
  if (!lib) continue;
  found++;
  const alertRef = db.collection('library_alerts').doc(`${docSnap.id}_${e.date}_${(e.startTime || '').replace(':', '')}`);
  if ((await alertRef.get()).exists) continue;
  const [y, m, d] = e.date.split('-').map(Number);
  const when = `${DAY_NAMES[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()]} ${d}. ${m}.${e.startTime ? `, ${e.startTime}${e.endTime ? '–' + e.endTime : ''}` : ''}`;
  byUser.set(e.userId, [...(byUser.get(e.userId) || []), { id: docSnap.id, e, lib, when, ref: alertRef }]);
}

// Jedno upozornění na lektora (ne za každou hodinu zvlášť)
const lessonsWord = (n) => (n === 1 ? 'hodina' : n < 5 ? 'hodiny' : 'hodin');
for (const [userId, list] of byUser) {
  list.sort((a, b) => (a.e.date + (a.e.startTime || '')).localeCompare(b.e.date + (b.e.startTime || '')));
  const payload = list.length === 1
    ? {
        title: 'Doučování v knihovně nepůjde',
        body: `${list[0].lib.message}\n${list[0].e.title || 'Doučování'} (${list[0].when}) – v appce vyber, jestli hodinu zrušit, nebo přemístit.`,
      }
    : {
        title: `${list.length} ${lessonsWord(list.length)} doučování v knihovně nepůjde`,
        body: `Knihovna má v tu dobu zavřeno:\n${list.slice(0, 6).map(x => `• ${x.when}`).join('\n')}${list.length > 6 ? `\n… a dalších ${list.length - 6}` : ''}\nV appce u každé vyber, jestli ji zrušit, nebo přemístit.`,
      };
  const devices = await sendToUser(userId, { ...payload, url: '/?view=kalendar', tag: 'library-closures' }, { ttl: 12 * 3600 });
  const sentAt = new Date().toISOString();
  for (const x of list) await x.ref.set({ eventId: x.id, userId, date: x.e.date, sentAt, devices });
  sent += devices;
}
console.log(`Knihovna: ${found} hodin v zavřené knihovně, push na ${sent} zařízení.`);
process.exit(0);
