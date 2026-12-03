// Souhrny dne – spouští GitHub Action (.github/workflows/summaries.yml).
// Výsledek se uloží do Firestore (kolekce daily_summaries, zobrazuje ho záložka Kalendář -> Souhrny)
// a pošle se push oznámení.
//
//   node daily-summary.mjs --type morning           -> ranní souhrn (jen Po–So, od 6:25 pražského času, jednou denně)
//   node daily-summary.mjs --type morning --force   -> vytvořit a poslat hned (ruční spuštění / test)
//
// Ranní souhrn:
//   červeně: dnešní písemky s učením Doma, které ještě nejsou naučené; nepřipravená dnešní doučování
//   žlutě:   dnešní písemky s učením V autobuse / ve škole
//   (zelené – naučené písemky, připravená doučování, jiné události – se počítají, ale do ranního
//    souhrnu se nedávají; patří do některého z dalších souhrnů)

import { db, sendToUser, pragueNow } from './push-lib.mjs';

const args = process.argv.slice(2);
const typeIdx = args.indexOf('--type');
const type = typeIdx !== -1 ? args[typeIdx + 1] : 'morning';
const force = args.includes('--force');

if (type !== 'morning') {
  console.log(`Souhrn "${type}" zatím není definovaný.`);
  process.exit(0);
}

const now = pragueNow();
if (!force) {
  if (now.weekday === 'Sun') {
    console.log('Neděle – ranní souhrn se nepřipravuje.');
    process.exit(0);
  }
  // Cron běží ve 4:30 i 5:30 UTC (letní/zimní čas); poslat jen v okně 6:25–10:00 pražského času
  const minutes = now.hour * 60 + now.minute;
  if (minutes < 6 * 60 + 25 || minutes >= 10 * 60) {
    console.log(`Mimo okno ranního souhrnu (Praha ${now.hour}:${String(now.minute).padStart(2, '0')}).`);
    process.exit(0);
  }
}

const today = now.date;
const [calSnap, schoolSnap, subsSnap] = await Promise.all([
  db.collection('calendar_events').where('date', '==', today).get(),
  db.collection('school_events').where('date', '==', today).get(),
  db.collection('push_subscriptions').get(),
]);

const users = new Set();
subsSnap.forEach(d => d.data().userId && users.add(d.data().userId));

const byUser = new Map();
const bucket = (uid) => {
  if (!byUser.has(uid)) byUser.set(uid, { cal: [], school: [] });
  return byUser.get(uid);
};
calSnap.forEach(d => { const e = d.data(); if (e.userId) bucket(e.userId).cal.push(e); });
schoolSnap.forEach(d => { const e = d.data(); if (e.userId) bucket(e.userId).school.push(e); });
for (const uid of byUser.keys()) users.add(uid);

const timeRange = (e) => (e.startTime ? `${e.startTime}${e.endTime ? `–${e.endTime}` : ''}` : undefined);

function buildMorning({ cal, school }) {
  const items = [];

  // Písemky
  school
    .filter(e => e.type === 'exam')
    .sort((a, b) => (a.period ?? 0) - (b.period ?? 0))
    .forEach(e => {
      const text = `Písemka ${e.subject}${e.title ? ` – ${e.title}` : ''}`;
      const time = typeof e.period === 'number' ? `${e.period}. h` : undefined;
      let level;
      if (e.isDone || e.studyIntensity === 'none') level = 'green';
      else if (e.studyIntensity === 'home') level = 'red';
      else level = 'yellow'; // v autobuse / ve škole (případně bez určení)
      items.push({ level, kind: 'exam', time, text });
    });

  // Doučování a ostatní události
  cal
    .slice()
    .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''))
    .forEach(e => {
      if (e.category === 'tutoring') {
        const status = e.tutoring?.status;
        const prepared = status && status !== 'unprepared';
        const note = prepared && e.tutoring?.preparedNote ? ` – ${e.tutoring.preparedNote}` : '';
        items.push({ level: prepared ? 'green' : 'red', kind: 'tutoring', time: timeRange(e), text: `${e.title}${note}` });
      } else {
        items.push({ level: 'green', kind: 'event', time: timeRange(e), text: e.title });
      }
    });

  return items;
}

const order = { red: 0, yellow: 1, green: 2 };
const dot = { red: '🔴', yellow: '🟡', green: '🟢' };
const dayLabel = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', weekday: 'long', day: 'numeric', month: 'numeric' })
  .format(new Date());

let created = 0;
for (const userId of users) {
  const docId = `${userId}_${today}_morning`;
  const ref = db.collection('daily_summaries').doc(docId);
  if (!force && (await ref.get()).exists) {
    console.log(`Ranní souhrn ${docId} už existuje – přeskočeno.`);
    continue;
  }

  // Zelené položky (hotové / není potřeba / ostatní události) do ranního souhrnu nepatří – budou v dalším souhrnu
  const items = buildMorning(byUser.get(userId) || { cal: [], school: [] }).filter(i => i.level !== 'green');
  items.sort((a, b) => order[a.level] - order[b.level]);
  await ref.set({ userId, date: today, type: 'morning', items, createdAt: new Date().toISOString() });
  created++;

  const lines = items.slice(0, 6).map(i => `${dot[i.level]} ${i.time ? i.time + ' ' : ''}${i.text}`);
  if (items.length > 6) lines.push(`… a ${items.length - 6} dalších`);
  const body = lines.length ? lines.join('\n') : 'Dnes nic, co by hořelo 🙂';
  const sent = await sendToUser(userId, {
    title: `Ranní souhrn – ${dayLabel}`,
    body,
    url: '/?view=souhrny',
    tag: `summary-morning-${today}`,
  });
  console.log(`${docId}: ${items.length} položek, oznámení na ${sent} zařízení.`);
}
console.log(`Hotovo: ${created} souhrnů.`);
process.exit(0);
