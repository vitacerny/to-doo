// Push oznámení členům rodiny (kolekce family_notices): někdo je označil u akce v kalendáři,
// nebo se něco stalo s úkolem v projektu (vzal si ho / vrátil ho / přidělil jim ho).
// Taky zpětná vazba: členovi odpovědi admina, adminovi nová zpětná vazba, odpověď člena a „Nic se nezměnilo“.
// Spouští se každých 15 minut spolu se souhrny členů (.github/workflows/member-summaries.yml).
// Kdo už upozornění viděl v appce (seen), push nedostane. Push služba ho podrží až 12 hodin,
// než se zařízení připojí; upozornění starší než den se už neposílají.

import { db, sendToUser } from './push-lib.mjs';

const DAY_NAMES = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'];
const whenText = (n) => {
  const [y, m, d] = n.date.split('-').map(Number);
  const dow = DAY_NAMES[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()];
  const time = n.startTime ? `, ${n.startTime}${n.endTime ? '–' + n.endTime : ''}` : '';
  return `${dow} ${d}. ${m}.${time}${n.recurring ? ' (opakuje se)' : ''}`;
};

const snap = await db.collection('family_notices').where('pushed', '==', false).get();
const now = Date.now();
let sent = 0;
for (const docSnap of snap.docs) {
  const n = docSnap.data();
  const age = now - new Date(n.createdAt).getTime();
  if (n.seen || !(age < 24 * 3600 * 1000)) {
    await docSnap.ref.update({ pushed: true });
    continue;
  }
  const isTask = n.kind === 'task';
  const fbTitle = { question: `${n.fromName} se ptá k tvé zpětné vazbě`, explanation: `${n.fromName} odpověděl(a) na tvou zpětnou vazbu`, resolved: 'Vyřešeno! Zkus to prosím',
    new: `${n.fromName} posílá zpětnou vazbu`, answer: `${n.fromName} odpověděl(a) na tvou otázku`, unchanged: `${n.fromName}: po vyřešení se nic nezměnilo` };
  const devices = await sendToUser(n.toUid, n.kind === 'feedback' ? {
    title: fbTitle[n.feedbackType] || 'Novinka u tvé zpětné vazby',
    body: n.title,
    url: '/?view=rodina',
    tag: `notice-${docSnap.id}`,
  } : isTask ? {
    title: n.taskAction === 'claimed' ? `${n.fromName} si vzal(a) úkol`
      : n.taskAction === 'released' ? `${n.fromName} vrátil(a) úkol`
      : `${n.fromName} ti přidělil(a) úkol`,
    body: `${n.title}${n.projectName ? `\nProjekt: ${n.projectName}` : ''}`,
    url: '/',
    tag: `notice-${docSnap.id}`,
  } : {
    title: `${n.fromName} tě ${n.changed ? 'přidal(a) k akci' : 'označil(a) u akce'}`,
    body: `${n.title}\n${whenText(n)}`,
    url: '/?view=kalendar',
    tag: `notice-${docSnap.id}`,
  }, { ttl: 12 * 3600 });
  await docSnap.ref.update({ pushed: true, pushedAt: new Date().toISOString(), devices });
  sent += devices;
}
console.log(`Upozornění členům: ${snap.size} nevyřízených, push na ${sent} zařízení.`);
process.exit(0);
