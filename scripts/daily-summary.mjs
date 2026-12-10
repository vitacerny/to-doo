// Souhrny dne – spouští GitHub Action (.github/workflows/summaries.yml), kterou volá cron-job.org.
// Výsledek se uloží do Firestore (kolekce daily_summaries, zobrazuje ho záložka Kalendář -> Souhrny)
// a pošle se push oznámení.
//
//   node daily-summary.mjs --type morning           -> ranní souhrn (6:30, Po–So, jednou denně)
//   node daily-summary.mjs --type main              -> hlavní souhrn (8:00, Po–So, jednou denně)
//   node daily-summary.mjs --type main --force      -> vytvořit a poslat hned (ruční spuštění / test)
//
// Barvy: červeně = už mělo být hotové, žlutě = je potřeba udělat, zeleně = hotovo / není potřeba.
//
// Ranní souhrn (jen červené a žluté):
//   červeně: dnešní písemky s učením Doma, které ještě nejsou naučené; nepřipravená dnešní doučování
//   žlutě:   dnešní písemky s učením V autobuse / ve škole
//
// Hlavní souhrn (všechno, co je ten den v plánu, včetně zelených):
//   písemky (jako ranní + naučené zeleně), zkoušení (žlutě / hotové zeleně),
//   domácí úkoly (nehotové červeně / hotové zeleně), doučování (nepřipravené červeně / připravené zeleně),
//   ostatní události zeleně

import { db, sendToUser, pragueNow } from './push-lib.mjs';

const TYPES = {
  morning: { label: 'Ranní souhrn', from: 6 * 60 + 25, to: 10 * 60, includeGreen: false, allSchool: false },
  main: { label: 'Hlavní souhrn', from: 7 * 60 + 55, to: 11 * 60, includeGreen: true, allSchool: true },
};

const args = process.argv.slice(2);
const typeIdx = args.indexOf('--type');
const type = typeIdx !== -1 ? args[typeIdx + 1] : 'morning';
const force = args.includes('--force');
const cfg = TYPES[type];

if (!cfg) {
  console.log(`Souhrn "${type}" zatím není definovaný.`);
  process.exit(0);
}

const now = pragueNow();
if (!force) {
  if (now.weekday === 'Sun') {
    console.log(`Neděle – ${cfg.label.toLowerCase()} se nepřipravuje.`);
    process.exit(0);
  }
  // Poslat jen v okně kolem plánovaného času (pražský čas) – pozdní záložní běhy se přeskočí
  const minutes = now.hour * 60 + now.minute;
  if (minutes < cfg.from || minutes >= cfg.to) {
    console.log(`Mimo okno: ${cfg.label} (Praha ${now.hour}:${String(now.minute).padStart(2, '0')}).`);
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
const SCHOOL_LABEL = { exam: 'Písemka', oral_exam: 'Zkoušení', homework: 'Domácí úkol' };

function buildItems({ cal, school }) {
  const items = [];

  // Školní záznamy (ranní: jen písemky; hlavní: písemky, zkoušení, domácí úkoly)
  school
    .filter(e => cfg.allSchool ? Boolean(SCHOOL_LABEL[e.type]) : e.type === 'exam')
    .sort((a, b) => (a.period ?? 0) - (b.period ?? 0))
    .forEach(e => {
      const text = `${SCHOOL_LABEL[e.type]} ${e.subject}${e.title ? ` – ${e.title}` : ''}`;
      const time = typeof e.period === 'number' ? `${e.period}. h` : undefined;
      let level;
      if (e.type === 'exam') {
        if (e.isDone || e.studyIntensity === 'none') level = 'green';
        else if (e.studyIntensity === 'home') level = 'red';
        else level = 'yellow'; // v autobuse / ve škole (případně bez určení)
      } else if (e.type === 'homework') {
        level = e.isDone ? 'green' : 'red';
      } else {
        level = e.isDone ? 'green' : 'yellow';
      }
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

  return cfg.includeGreen ? items : items.filter(i => i.level !== 'green');
}

const order = { red: 0, yellow: 1, green: 2 };
const dot = { red: '🔴', yellow: '🟡', green: '🟢' };
const dayLabel = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', weekday: 'long', day: 'numeric', month: 'numeric' })
  .format(new Date());

let created = 0;
for (const userId of users) {
  const docId = `${userId}_${today}_${type}`;
  const ref = db.collection('daily_summaries').doc(docId);
  if (!force && (await ref.get()).exists) {
    console.log(`${cfg.label} ${docId} už existuje – přeskočeno.`);
    continue;
  }

  const items = buildItems(byUser.get(userId) || { cal: [], school: [] });
  items.sort((a, b) => order[a.level] - order[b.level]);
  await ref.set({ userId, date: today, type, items, createdAt: new Date().toISOString() });
  created++;

  const lines = items.slice(0, 6).map(i => `${dot[i.level]} ${i.time ? i.time + ' ' : ''}${i.text}`);
  if (items.length > 6) lines.push(`… a ${items.length - 6} dalších`);
  const empty = type === 'morning' ? 'Dnes nic, co by hořelo 🙂' : 'Dnes nemáš nic v plánu 🙂';
  const sent = await sendToUser(userId, {
    title: `${cfg.label} – ${dayLabel}`,
    body: lines.length ? lines.join('\n') : empty,
    url: '/?view=souhrny',
    tag: `summary-${type}-${today}`,
  });
  console.log(`${docId}: ${items.length} položek, oznámení na ${sent} zařízení.`);
}
console.log(`Hotovo: ${created} souhrnů (${cfg.label}).`);
process.exit(0);
