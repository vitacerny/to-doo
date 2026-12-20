// Souhrny dne – spouští GitHub Action (.github/workflows/summaries.yml), kterou volá cron-job.org.
// Výsledek se uloží do Firestore (kolekce daily_summaries, zobrazuje ho záložka Kalendář -> Souhrny)
// a pošle se push oznámení.
//
//   node daily-summary.mjs --type morning           -> ranní souhrn (6:30, Po–So, jednou denně)
//   node daily-summary.mjs --type main              -> hlavní souhrn (8:00, Po–So, jednou denně)
//   node daily-summary.mjs --type afternoon         -> odpolední souhrn (až dorazím domů, nejdřív 16:00, každý den)
//   ... --force                                     -> vytvořit a poslat hned (ruční spuštění / test)
//
// Odpolední souhrn: když ještě nejsem doma, skript skončí kódem 3 a vypíše WAIT_SECONDS=<n>;
// workflow počká a zkusí to znovu (příjezd se pokaždé přepočítá z aktuálních dat).
//
// Barvy: červeně = už mělo být hotové, žlutě = je potřeba udělat, zeleně = hotovo / není potřeba.
//
// Ranní souhrn (jen červené a žluté, podle naléhavosti):
//   červeně: dnešní písemky s učením Doma, které ještě nejsou naučené; nepřipravená dnešní doučování
//   žlutě:   dnešní písemky s učením V autobuse / ve škole
//
// Hlavní souhrn (všechno, co je ten den v plánu, chronologicky):
//   písemky (jako ranní + naučené zeleně), zkoušení (žlutě / hotové zeleně),
//   domácí úkoly (nehotové červeně / hotové zeleně), doučování (nepřipravené červeně / připravené zeleně),
//   ostatní události zeleně, 🔵 odjezd domů (src/services/departureService.ts)
//
// Odpolední souhrn (podle naléhavosti):
//   červeně: dnešní nezapsaná doučování (firma)
//   žlutě:   zítřejší písemky s učením Doma (nenaučené), zítřejší nehotové domácí úkoly,
//            nepřipravená zítřejší doučování
//   zeleně:  zítřejší hotové domácí úkoly, zítřejší jiné události (kromě školy a doučování)

import { db, sendToUser, pragueNow } from './push-lib.mjs';

const TYPES = {
  morning: { label: 'Ranní souhrn', from: 6 * 60 + 25, to: 10 * 60, sunday: false },
  main: { label: 'Hlavní souhrn', from: 7 * 60 + 55, to: 11 * 60, sunday: false },
  afternoon: { label: 'Odpolední souhrn', from: 16 * 60, to: 24 * 60, sunday: true },
};

/** Do kdy má smysl souhrn doručit jako oznámení (minuty od půlnoci, pražský čas) */
const PUSH_DEADLINE = { morning: 7 * 60 + 20, main: 13 * 60 + 40, afternoon: 21 * 60 };

/** Doba cesty autobusem domů (odjezd 17:15 -> doma 18:00) */
const BUS_RIDE_MIN = 45;

const args = process.argv.slice(2);
const typeIdx = args.indexOf('--type');
const type = typeIdx !== -1 ? args[typeIdx + 1] : 'morning';
const force = args.includes('--force');
// --members: souhrny členů rodiny podle jejich vlastního nastavení (users.summarySettings),
// spouští se často (member-summaries.yml); bez přepínače se členové přeskočí
const membersMode = args.includes('--members');
const cfg = TYPES[type];

if (!cfg) {
  console.log(`Souhrn "${type}" není definovaný.`);
  process.exit(0);
}

const now = pragueNow();
const nowMin = now.hour * 60 + now.minute;
if (!force) {
  if (now.weekday === 'Sun' && !cfg.sunday) {
    console.log(`Neděle – ${cfg.label.toLowerCase()} se nepřipravuje.`);
    process.exit(0);
  }
  // Ranní a hlavní: jen v okně kolem plánovaného času – pozdní záložní běhy se přeskočí.
  // Odpolední: před 16:00 se čeká (viz níže), po půlnoci už se neposílá.
  // Členové mají vlastní časy – okno se hlídá u každého zvlášť.
  if (!membersMode && (nowMin >= cfg.to || (type !== 'afternoon' && nowMin < cfg.from))) {
    console.log(`Mimo okno: ${cfg.label} (Praha ${now.hour}:${String(now.minute).padStart(2, '0')}).`);
    process.exit(0);
  }
}

const today = now.date;
const addDays = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
};
const tomorrow = addDays(today, 1);
const dates = type === 'afternoon' ? [today, tomorrow] : [today];

const [usersSnap, familiesSnap] = await Promise.all([
  db.collection('users').get(),
  db.collection('families').get(),
]);

// Rozvrh 8.A (změny z Bakalářů, odjezd domů) platí jen pro původní účet: osobní a bez zvolené třídy.
// Rodinné účty a nové osobní účty s vlastní třídou dostanou souhrn bez odjezdu a bez filtru odpadlých hodin.
const profiles = new Map(usersSnap.docs.map(d => [d.id, d.data()]));
const hasSchool = (uid) => {
  const p = profiles.get(uid);
  if (!p) return true; // bez profilu = staré chování
  return p.accountType !== 'family' && p.schoolClass === undefined;
};

// Členové rodiny dostávají souhrny jen se schválením admina (families.summariesMembers)
const families = new Map(familiesSnap.docs.map(d => [d.id, d.data()]));
const summariesAllowed = (uid) => {
  const p = profiles.get(uid);
  if (!p || p.familyRole !== 'member') return true;
  return (families.get(p.familyId)?.summariesMembers || []).includes(uid);
};

const isMember = (uid) => profiles.get(uid)?.familyRole === 'member';
/** Člen: je teď čas na jeho souhrn? (nastavený čas až +3 h, ať se pozdní běh ještě chytí) */
const memberDue = (uid) => {
  const st = profiles.get(uid)?.summarySettings?.[type];
  if (!st?.enabled || !/^\d{1,2}:\d{2}$/.test(st.time || '')) return false;
  if (force) return true;
  const [h, m] = st.time.split(':').map(Number);
  const t = h * 60 + m;
  return nowMin >= t && nowMin < t + 180;
};

// Režim členů běží každých 15 minut: události se načtou, jen když má někdo souhrn na řadě
// (a ještě ho dnes nedostal) – šetří to denní limit čtení Firestore
let dueMembers = null;
if (membersMode) {
  dueMembers = [];
  for (const [uid] of profiles) {
    if (!isMember(uid) || !summariesAllowed(uid) || !memberDue(uid)) continue;
    if (force || !(await db.collection('daily_summaries').doc(`${uid}_${today}_${type}`).get()).exists) dueMembers.push(uid);
  }
  if (dueMembers.length === 0) {
    console.log(`${cfg.label}: žádný člen teď nemá souhrn na řadě.`);
    process.exit(0);
  }
}

const [calSnap, schoolSnap, subsSnap] = await Promise.all([
  db.collection('calendar_events').where('date', 'in', dates).get(),
  db.collection('school_events').where('date', 'in', dates).get(),
  db.collection('push_subscriptions').get(),
]);

const users = new Set();
subsSnap.forEach(d => d.data().userId && users.add(d.data().userId));

// byUser: uid -> { cal: { [date]: [] }, school: { [date]: [] } }
const byUser = new Map();
const bucket = (uid) => {
  if (!byUser.has(uid)) byUser.set(uid, { cal: {}, school: {} });
  return byUser.get(uid);
};
const push = (obj, date, e) => { (obj[date] ||= []).push(e); };
// Akce patří do souhrnu těm, koho se týkají (participants); bez seznamu jen autorovi.
// U akce zadané někým jiným je v názvu, od koho je.
calSnap.forEach(d => {
  const e = d.data();
  if (!e.userId) return;
  const who = Array.isArray(e.participants) && e.participants.length ? e.participants : [e.userId];
  for (const uid of who) {
    if (uid === e.userId) push(bucket(uid).cal, e.date, e);
    else {
      const owner = profiles.get(e.userId);
      const name = (owner?.familyDisplayName || '').trim() || owner?.displayName || '';
      push(bucket(uid).cal, e.date, { ...e, title: name ? `${e.title} (od ${name})` : e.title });
    }
  }
});
schoolSnap.forEach(d => { const e = d.data(); if (e.userId) push(bucket(e.userId).school, e.date, e); });
for (const uid of byUser.keys()) users.add(uid);
if (dueMembers) { users.clear(); dueMembers.forEach(uid => users.add(uid)); }
const dataFor = (uid, date) => {
  const b = byUser.get(uid);
  return { cal: b?.cal[date] || [], school: b?.school[date] || [] };
};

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
// Písemka / zkoušení na hodině, která odpadla (nebo se přesunula na jiný den), do souhrnu nepatří.
// Když se změny načíst nepodaří, souhrn se pošle bez tohoto filtru (odjezd domů podle běžného rozvrhu).
let suplovani = null;
if (app && !membersMode) { // změny z Bakalářů potřebuje jen rozvrh admina (8.A)
  try {
    const data = await app.fetchMultiDaySuplovani();
    if (data.source === 'live') suplovani = data;
    else console.log('Změny v rozvrhu se nepodařilo načíst živě – bez filtru odpadlých hodin.');
  } catch (err) {
    console.log('Změny v rozvrhu nejsou k dispozici:', err?.message || err);
  }
}

// Prázdniny a státní svátky: jarní prázdniny podle volby rodiny majitele rozvrhu 8.A (nebo jeho účtu)
if (app?.setSpringChoices) {
  const owner = [...profiles.entries()].find(([uid, p]) => hasSchool(uid) && p.familyRole !== 'member')?.[1];
  app.setSpringChoices((owner?.familyId ? families.get(owner.familyId)?.springBreak : owner?.springBreak) || {});
}

const timetable = {}; // date -> { lessons, changes }
for (const date of dates) {
  if (app?.noSchoolLabels?.(date).length) {
    console.log(`Rozvrh ${date}: volno (${app.noSchoolLabels(date).map(h => h.label).join(', ')})`);
    timetable[date] = { lessons: {}, changes: [] };
    continue;
  }
  if (!app || !suplovani) {
    timetable[date] = { lessons: null, changes: [] };
    continue;
  }
  const [y, m, d] = date.split('-').map(Number);
  const changes = app.getChangesForDate(`${d}.${m}.${y}`, suplovani.days);
  const lessons = app.getEffectiveDayLessons(new Date(y, m - 1, d, 12), changes);
  console.log(`Rozvrh ${date} se změnami: ` + Object.entries(lessons)
    .map(([p, l]) => `${p}:${l.lesson.subject}${l.status !== 'normal' ? `(${l.status})` : ''}`).join(' '));
  timetable[date] = { lessons, changes };
}

const GONE = new Set(['cancelled', 'moved-out', 'class-event']); // class-event = akce celé třídy (Obecná absence třídy …)
const norm = (s) => (s || '').trim().toUpperCase();

/**
 * Hodina se záznamem se ten den nekoná: odpadla, odešla na jiný den, nebo je místo ní jiný předmět
 * (např. "spojí" – místo ČJ je matika), a zároveň se předmět ten den neučí v žádné jiné hodině
 * (přesun v rámci dne písemku neruší).
 */
function isLessonGone(e) {
  const lessons = timetable[e.date]?.lessons;
  if (!lessons || typeof e.period !== 'number') return false;
  const at = lessons[e.period];
  if (!at) return false;
  const subj = norm(e.subject);
  if (!GONE.has(at.status) && norm(at.lesson.subject) === subj) return false;
  return !Object.values(lessons).some(l => !GONE.has(l.status) && norm(l.lesson.subject) === subj);
}

const toMin = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1; // bez času = na začátek dne
};
const fromMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const periodStart = (p) => app?.PERIODS?.find(x => x.period === p)?.startTime;
const timeRange = (e) => (e.startTime ? `${e.startTime}${e.endTime ? `–${e.endTime}` : ''}` : undefined);
const SCHOOL_LABEL = { exam: 'Písemka', oral_exam: 'Zkoušení', homework: 'Domácí úkol' };

/** Položka školního záznamu (čas = začátek hodiny) */
function schoolItem(e, level) {
  const hasPeriod = typeof e.period === 'number';
  const start = hasPeriod ? periodStart(e.period) : undefined;
  const text = `${SCHOOL_LABEL[e.type]} ${e.subject}${hasPeriod && start ? ` (${e.period}. h)` : ''}${e.title ? ` – ${e.title}` : ''}`;
  return { level, kind: 'exam', time: start || (hasPeriod ? `${e.period}. h` : undefined), text, sort: start ? toMin(start) : -1 };
}

function keepSchool(e) {
  // Písemka / zkoušení na odpadlé hodině se nekoná (domácí úkol zůstává)
  if (e.type !== 'homework' && hasSchool(e.userId) && isLessonGone(e)) {
    console.log(`Vynecháno (hodina odpadla): ${e.date} ${e.type} ${e.subject} ${e.period}. h`);
    return false;
  }
  return true;
}

/** Ranní a hlavní souhrn (dnešek) */
function buildDayItems({ cal, school }, withDeparture = true) {
  const items = [];
  const allSchool = type === 'main';

  school
    .filter(e => allSchool ? Boolean(SCHOOL_LABEL[e.type]) : e.type === 'exam')
    .filter(keepSchool)
    .forEach(e => {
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
      items.push(schoolItem(e, level));
    });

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
  if (type === 'main' && withDeparture) {
    const dep = departureItem(cal);
    if (dep) items.push(dep);
  }

  return type === 'morning' ? items.filter(i => i.level !== 'green') : items;
}

/** Položka „Odjezd domů“ podle dnešního kalendáře a aktuálních změn v rozvrhu */
function departureItem(cal) {
  if (!app) return null;
  const dep = app.computeDepartureHome(today, cal, timetable[today].changes);
  if (!dep) return null;
  const from = `${app.PLACE_LABEL[dep.last.place]} do ${dep.last.end}, na zastávce ${dep.readyAt}`;
  console.log(`Odjezd domů: ${dep.bus || 'žádný spoj'} (${from})`);
  return dep.bus
    ? { level: 'info', kind: 'departure', time: dep.bus, text: `🚌 Odjezd domů (${from})`, sort: toMin(dep.bus) }
    : { level: 'info', kind: 'departure', time: dep.readyAt, text: `🚌 Domů už žádný autobus nejede (${from})`, sort: toMin(dep.readyAt) };
}

/**
 * Odpolední běh průběžně stahuje změny v rozvrhu – když se kvůli nim změní odjezd domů
 * (např. odpadla poslední hodina a pak se na ni něco přesunulo), opraví se v dnešním
 * hlavním souhrnu. Bez oznámení. Jen s živými změnami z Bakalářů.
 */
async function refreshMainDeparture(userId, cal) {
  if (!suplovani || !app) return;
  const ref = db.collection('daily_summaries').doc(`${userId}_${today}_main`);
  const snap = await ref.get();
  if (!snap.exists) return;
  const items = snap.data().items || [];
  const old = items.find(i => i.kind === 'departure');
  const fresh = departureItem(cal);
  if ((old?.time || '') === (fresh?.time || '') && (old?.text || '') === (fresh?.text || '')) return;
  const rest = items.filter(i => i.kind !== 'departure');
  let next = rest;
  if (fresh) {
    const { sort, ...clean } = fresh;
    // zařadit chronologicky podle času (hlavní souhrn je řazený podle času)
    const idx = rest.findIndex(i => i.time && toMin(i.time.slice(0, 5)) > sort);
    next = idx === -1 ? [...rest, clean] : [...rest.slice(0, idx), clean, ...rest.slice(idx)];
  }
  await ref.update({ items: next, departureUpdatedAt: new Date().toISOString() });
  console.log(`${userId}: odjezd v hlavním souhrnu změněn ${old?.time || '–'} -> ${fresh?.time || '–'}`);
}

/** Nezapsané doučování (firma): uložený stav, nebo hodina už skončila a stav je pořád před hodinou */
function isUnrecorded(e) {
  if (e.category !== 'tutoring' || e.tutoring?.type !== 'company') return false;
  const s = e.tutoring.status;
  if (s === 'unrecorded' || s === 'late_excused_unrecorded') return true;
  if (s && s !== 'unprepared' && s !== 'prepared') return false;
  const end = e.endTime ? toMin(e.endTime) : (e.startTime ? toMin(e.startTime) + 60 : 24 * 60);
  return end <= nowMin;
}

// Předměty, na které je potřeba se den předem připravit (odpolední souhrn je zmíní, jen když zítra jsou)
const PREP_SUBJECTS = [
  { subject: 'TV', text: '👟 Zítra je tělocvik – nezapomeň věci na TV' },
  { subject: 'CH', text: '🧪 Zítra je chemie' },
];

/** Zítřejší hodiny daného předmětu podle rozvrhu se změnami (bez změn z Bakalářů podle běžného rozvrhu) */
function tomorrowPeriodsOf(subject, uid) {
  // členové a účty s vlastní třídou: rozvrh jejich třídy (načtený předem, viz níže)
  if (!hasSchool(uid)) return periodsIn(otherLessons.get(uid), subject);
  let lessons = timetable[tomorrow]?.lessons;
  if (lessons === null && app?.getEffectiveDayLessons) {
    const [y, m, d] = tomorrow.split('-').map(Number);
    lessons = app.getEffectiveDayLessons(new Date(y, m - 1, d, 12), []);
  }
  return periodsIn(lessons, subject);
}

function periodsIn(lessons, subject) {
  if (!lessons) return [];
  return Object.entries(lessons)
    .filter(([, l]) => !GONE.has(l.status) && norm(l.lesson.subject) === subject)
    .map(([p]) => Number(p))
    .sort((a, b) => a - b);
}

/** Odpolední souhrn (dnešní nezapsaná doučování + zítřek) */
function buildAfternoonItems(todayData, tomorrowData, uid) {
  const withSchool = hasSchool(uid) ? !membersMode : otherLessons.has(uid);
  const items = [];

  if (withSchool) {
    for (const ps of PREP_SUBJECTS) {
      const periods = tomorrowPeriodsOf(ps.subject, uid);
      if (periods.length === 0) continue; // zítra není – vůbec nezmiňovat
      const start = hasSchool(uid) ? periodStart(periods[0]) : otherLessons.get(uid)?.[periods[0]]?.startTime;
      items.push({ level: 'yellow', kind: 'subject', time: start || `${periods[0]}. h`, text: `${ps.text} (${periods.map(p => `${p}.`).join(', ')} h)`, sort: start ? toMin(start) : -1 });
    }
  }

  for (const e of todayData.cal.filter(isUnrecorded)) {
    items.push({ level: 'red', kind: 'tutoring', time: timeRange(e), text: `Nezapsané: ${e.title}`, sort: toMin(e.startTime) });
  }

  tomorrowData.school.filter(keepSchool).forEach(e => {
    if (e.type === 'exam' && e.studyIntensity === 'home' && !e.isDone) items.push(schoolItem(e, 'yellow'));
    else if (e.type === 'homework') items.push(schoolItem(e, e.isDone ? 'green' : 'yellow'));
  });

  for (const e of tomorrowData.cal) {
    const sort = toMin(e.startTime);
    if (e.category === 'tutoring') {
      const status = e.tutoring?.status;
      if (!status || status === 'unprepared') {
        items.push({ level: 'yellow', kind: 'tutoring', time: timeRange(e), text: `Nepřipravené: ${e.title}`, sort });
      }
    } else if (e.category !== 'unavailable') {
      items.push({ level: 'green', kind: 'event', time: timeRange(e), text: e.title, sort });
    }
  }
  return items;
}

/** Kdy budu doma (minuty od půlnoci): odjezd autobusu + cesta, nejdřív 16:00 */
function arrivalHome(cal) {
  if (!app) return cfg.from;
  const dep = app.computeDepartureHome(today, cal, timetable[today].changes);
  if (!dep) return cfg.from;
  const leave = toMin(dep.bus || dep.readyAt);
  const arrival = Math.max(cfg.from, leave + BUS_RIDE_MIN);
  console.log(`Odjezd ${dep.bus || 'žádný spoj'} (${app.PLACE_LABEL[dep.last.place]} do ${dep.last.end}) -> doma ${fromMin(arrival)}`);
  return arrival;
}

const order = { red: 0, yellow: 1, green: 2, info: 3 };
const dot = { red: '🔴', yellow: '🟡', green: '🟢', info: '🔵' };
const dayLabel = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('cs-CZ', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'numeric' })
    .format(new Date(Date.UTC(y, m - 1, d, 12)));
};

// Odpolední souhrn: zítřejší rozvrh pro členy a účty s vlastní třídou (tělocvik, chemie).
// Rozvrh třídy: z rozvrhů rodiny (family_timetables), jinak ze zvolené třídy v profilu.
const otherLessons = new Map(); // uid -> { [period]: EffectiveLesson & { startTime } } | null
if (type === 'afternoon' && app?.effectiveLessonsForClass) {
  for (const uid of users) {
    if (hasSchool(uid) || !summariesAllowed(uid) || membersMode !== isMember(uid)) continue;
    if (!force && (await db.collection('daily_summaries').doc(`${uid}_${today}_${type}`).get()).exists) continue;
    const p = profiles.get(uid);
    const ft = (await db.collection('family_timetables').doc(uid).get()).data();
    const ref = ft && !ft.builtIn && ft.classId ? { classId: ft.classId, className: ft.className, groups: ft.groups || [], rotation: ft.rotation }
      : p?.schoolClass ? { classId: p.schoolClass.id, className: p.schoolClass.name, groups: p.schoolGroups || [], rotation: p.schoolRotation }
      : null;
    if (!ref) continue;
    const famSpring = p?.familyId ? families.get(p.familyId)?.springBreak : p?.springBreak;
    app.setSpringChoices?.(famSpring || {});
    const free = app.noSchoolLabels?.(tomorrow).length;
    const lessons = free ? {} : await app.effectiveLessonsForClass(ref, tomorrow);
    if (lessons) {
      otherLessons.set(uid, lessons);
      console.log(`Zítřejší rozvrh ${ref.className} (${uid.slice(0, 6)}…): ` + Object.entries(lessons).map(([per, l]) => `${per}:${l.lesson.subject}${l.status !== 'normal' ? `(${l.status})` : ''}`).join(' '));
    }
  }
}

let created = 0;
let waitMin = Infinity; // nejbližší příjezd domů, na který se ještě čeká (odpolední souhrn)
for (const userId of users) {
  if (!summariesAllowed(userId)) continue;
  if (membersMode !== isMember(userId)) continue;
  if (membersMode && !memberDue(userId)) continue;
  const docId = `${userId}_${today}_${type}`;
  const ref = db.collection('daily_summaries').doc(docId);
  if (!force && (await ref.get()).exists) {
    console.log(`${cfg.label} ${docId} už existuje – přeskočeno.`);
    continue;
  }

  let built;
  let title;
  if (type === 'afternoon') {
    const todayData = dataFor(userId, today);
    if (!membersMode && hasSchool(userId)) {
      await refreshMainDeparture(userId, todayData.cal).catch(err => console.warn('Oprava odjezdu selhala:', err?.message || err));
    }
    if (!force && !membersMode) {
      const arrival = hasSchool(userId) ? arrivalHome(todayData.cal) : cfg.from;
      if (nowMin < arrival) {
        waitMin = Math.min(waitMin, arrival - nowMin);
        console.log(`${docId}: ještě nejsem doma (příjezd ${fromMin(arrival)}).`);
        continue;
      }
    }
    built = buildAfternoonItems(todayData, dataFor(userId, tomorrow), userId);
    title = `${cfg.label} – zítra ${dayLabel(tomorrow)}`;
  } else {
    built = buildDayItems(dataFor(userId, today), hasSchool(userId));
    title = `${cfg.label} – ${dayLabel(today)}`;
  }

  // Hlavní souhrn chronologicky, ostatní podle naléhavosti (červené, žluté, zelené)
  built.sort(type === 'main'
    ? (a, b) => a.sort - b.sort || order[a.level] - order[b.level]
    : (a, b) => order[a.level] - order[b.level] || a.sort - b.sort);
  const items = built.map(({ sort, ...rest }) => Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)));
  await ref.set({ userId, date: today, type, items, createdAt: new Date().toISOString() });
  created++;

  const lines = items.slice(0, 6).map(i => `${i.kind === 'departure' ? '' : dot[i.level] + ' '}${i.time ? i.time + ' ' : ''}${i.text}`);
  if (items.length > 6) lines.push(`… a ${items.length - 6} dalších`);
  const empty = type === 'morning' ? 'Dnes nic, co by hořelo 🙂'
    : type === 'main' ? 'Dnes nemáš nic v plánu 🙂'
    : 'Na zítra nic nachystávat nemusíš 🙂';
  // Oznámení se doručí, jakmile bude zařízení online – nejpozději do termínu (ranní 7:20,
  // hlavní 13:40, odpolední 21:00; člen s pozdějším vlastním časem má hodinu). Po termínu se
  // souhrn jen uloží do appky.
  let deadline = PUSH_DEADLINE[type];
  // Odpolední souhrn vzniká, až dorazím domů – i při pozdním příjezdu má aspoň hodinu na doručení
  if (type === 'afternoon' && !membersMode) deadline = Math.max(deadline, nowMin + 60);
  if (membersMode) {
    const t = profiles.get(userId)?.summarySettings?.[type]?.time;
    if (t) deadline = Math.max(deadline, toMin(t) + 60);
  }
  const ttlSec = (deadline - nowMin) * 60;
  if (ttlSec <= 0 && !force) {
    console.log(`${docId}: ${items.length} položek, po termínu oznámení (${fromMin(deadline)}) – jen uloženo.`);
    continue;
  }
  const sent = await sendToUser(userId, {
    title,
    body: lines.length ? lines.join('\n') : empty,
    url: '/?view=souhrny',
    tag: `summary-${type}-${today}`,
  }, { ttl: Math.max(ttlSec, 300) });
  console.log(`${docId}: ${items.length} položek, oznámení na ${sent} zařízení (platí do ${fromMin(deadline)}).`);
}
console.log(`Hotovo: ${created} souhrnů (${cfg.label}).`);

if (waitMin !== Infinity) {
  // Workflow počká a spustí skript znovu (příjezd se přepočítá z aktuálních dat)
  console.log(`WAIT_SECONDS=${waitMin * 60}`);
  process.exit(3);
}
process.exit(0);
