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
//   ostatní události zeleně, 🔵 odjezd domů (src/services/departureService.ts); řazeno chronologicky

import { db, sendToUser, pragueNow } from './push-lib.mjs';

const TYPES = {
  morning: { label: 'Ranní souhrn', from: 6 * 60 + 25, to: 10 * 60, includeGreen: false, allSchool: false, departure: false, chronological: false },
  main: { label: 'Hlavní souhrn', from: 7 * 60 + 55, to: 11 * 60, includeGreen: true, allSchool: true, departure: true, chronological: true },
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

// ---------- Logika sdílená s aplikací ----------
// Workflow před spuštěním zabalí esbuildem src/services/serverBundle.ts do app.bundle.mjs
// (parser změn v rozvrhu z Bakalářů, výpočet odjezdu domů, časy hodin).
let app = null;
try {
  app = await import('./app.bundle.mjs');
} catch (err) {
  console.log('Sdílená logika aplikace není k dispozici:', err?.message || err);
}

// ---------- Změny v rozvrhu (Bakaláři) ----------
// Písemka / zkoušení na hodině, která dnes odpadla (nebo se přesunula na jiný den), do souhrnu nepatří.
// Když se změny načíst nepodaří, souhrn se pošle bez tohoto filtru (odjezd domů podle běžného rozvrhu).
async function loadTimetableChanges(isoDate) {
  if (!app) return { lessons: null, changes: [] };
  try {
    const data = await app.fetchMultiDaySuplovani();
    if (data.source !== 'live') {
      console.log('Změny v rozvrhu se nepodařilo načíst živě – bez filtru odpadlých hodin.');
      return { lessons: null, changes: [] };
    }
    const [y, m, d] = isoDate.split('-').map(Number);
    const changes = app.getChangesForDate(`${d}.${m}.${y}`, data.days);
    const lessons = app.getEffectiveDayLessons(new Date(y, m - 1, d, 12), changes);
    const summary = Object.entries(lessons)
      .map(([p, l]) => `${p}:${l.lesson.subject}${l.status !== 'normal' ? `(${l.status})` : ''}`)
      .join(' ');
    console.log(`Dnešní rozvrh se změnami: ${summary}`);
    return { lessons, changes };
  } catch (err) {
    console.log('Změny v rozvrhu nejsou k dispozici:', err?.message || err);
    return { lessons: null, changes: [] };
  }
}

const { lessons: effectiveLessons, changes: todayChanges } = await loadTimetableChanges(today);
const GONE = new Set(['cancelled', 'moved-out']);
const norm = (s) => (s || '').trim().toUpperCase();

/**
 * Hodina se záznamem se dnes nekoná: odpadla, odešla na jiný den, nebo je místo ní jiný předmět
 * (např. "spojí" – místo ČJ je matika), a zároveň se předmět dnes neučí v žádné jiné hodině
 * (přesun v rámci dne písemku neruší).
 */
function isLessonGone(e) {
  if (!effectiveLessons || typeof e.period !== 'number') return false;
  const at = effectiveLessons[e.period];
  if (!at) return false;
  const subj = norm(e.subject);
  if (!GONE.has(at.status) && norm(at.lesson.subject) === subj) return false;
  return !Object.values(effectiveLessons).some(l => !GONE.has(l.status) && norm(l.lesson.subject) === subj);
}

const toMin = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1; // bez času = na začátek dne
};
const periodStart = (p) => app?.PERIODS?.find(x => x.period === p)?.startTime;
const timeRange = (e) => (e.startTime ? `${e.startTime}${e.endTime ? `–${e.endTime}` : ''}` : undefined);
const SCHOOL_LABEL = { exam: 'Písemka', oral_exam: 'Zkoušení', homework: 'Domácí úkol' };

function buildItems({ cal, school }) {
  const items = [];

  // Školní záznamy (ranní: jen písemky; hlavní: písemky, zkoušení, domácí úkoly)
  school
    .filter(e => cfg.allSchool ? Boolean(SCHOOL_LABEL[e.type]) : e.type === 'exam')
    .filter(e => {
      // Písemka / zkoušení na odpadlé hodině se nekoná (domácí úkol zůstává)
      if (e.type !== 'homework' && isLessonGone(e)) {
        console.log(`Vynecháno (hodina odpadla): ${e.type} ${e.subject} ${e.period}. h`);
        return false;
      }
      return true;
    })
    .forEach(e => {
      const hasPeriod = typeof e.period === 'number';
      const start = hasPeriod ? periodStart(e.period) : undefined;
      const text = `${SCHOOL_LABEL[e.type]} ${e.subject}${hasPeriod && start ? ` (${e.period}. h)` : ''}${e.title ? ` – ${e.title}` : ''}`;
      const time = start || (hasPeriod ? `${e.period}. h` : undefined);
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
      items.push({ level, kind: 'exam', time, text, sort: start ? toMin(start) : -1 });
    });

  // Doučování a ostatní události
  for (const e of cal) {
    const sort = toMin(e.startTime);
    if (e.category === 'tutoring') {
      const status = e.tutoring?.status;
      const prepared = status && status !== 'unprepared';
      const note = prepared && e.tutoring?.preparedNote ? ` – ${e.tutoring.preparedNote}` : '';
      items.push({ level: prepared ? 'green' : 'red', kind: 'tutoring', time: timeRange(e), text: `${e.title}${note}`, sort });
    } else {
      items.push({ level: 'green', kind: 'event', time: timeRange(e), text: e.title, sort });
    }
  }

  // Odjezd domů (jen hlavní souhrn)
  if (cfg.departure && app) {
    const dep = app.computeDepartureHome(today, cal, todayChanges);
    if (dep) {
      const from = `${app.PLACE_LABEL[dep.last.place]} do ${dep.last.end}, na zastávce ${dep.readyAt}`;
      items.push(dep.bus
        ? { level: 'info', kind: 'departure', time: dep.bus, text: `🚌 Odjezd domů (${from})`, sort: toMin(dep.bus) }
        : { level: 'info', kind: 'departure', time: dep.readyAt, text: `🚌 Domů už žádný autobus nejede (${from})`, sort: toMin(dep.readyAt) });
      console.log(`Odjezd domů: ${dep.bus || 'žádný spoj'} (${from})`);
    }
  }

  return cfg.includeGreen ? items : items.filter(i => i.level !== 'green');
}

const order = { red: 0, yellow: 1, green: 2, info: 3 };
const dot = { red: '🔴', yellow: '🟡', green: '🟢', info: '🔵' };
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

  const built = buildItems(byUser.get(userId) || { cal: [], school: [] });
  // Hlavní souhrn chronologicky, ranní podle naléhavosti (červené, pak žluté)
  built.sort(cfg.chronological
    ? (a, b) => a.sort - b.sort || order[a.level] - order[b.level]
    : (a, b) => order[a.level] - order[b.level] || a.sort - b.sort);
  const items = built.map(({ sort, ...rest }) => Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)));
  await ref.set({ userId, date: today, type, items, createdAt: new Date().toISOString() });
  created++;

  const lines = items.slice(0, 6).map(i => `${i.kind === 'departure' ? '' : dot[i.level] + ' '}${i.time ? i.time + ' ' : ''}${i.text}`);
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
