// Připomínky dárků: 14 a 3 dny před oslavou (narozeniny, svátek, Vánoce, jiné), když ještě není všechno koupené.
// Dostane je jen vlastník seznamu, který má záložku Dárky zapnutou. Text neříká, co je za dárek.
// Každá připomínka se pošle jednou (kolekce push_sent, jen pro server).
//
// Spouští se s upozorněními členů (.github/workflows/member-summaries.yml, každých 15 minut),
// kontroluje ale jen odpoledne a zhruba jednou za hodinu, ať se šetří čtení Firestore.

import { db, sendToUser, pragueNow } from './push-lib.mjs';

const force = process.argv.includes('--force');
const now = pragueNow();
if (!force && (now.hour < 15 || now.hour > 20 || now.minute >= 15)) {
  console.log('Dárky: teď se nekontroluje.');
  process.exit(0);
}
const app = await import('./app.bundle.mjs');
const today = now.date;

const occasions = (await db.collection('gift_occasions').get()).docs.map(d => ({ ...d.data(), id: d.id }));
const due = [];
const consider = (occasion) => {
  const instance = occasion.deleted ? null : app.currentInstance(occasion, today);
  const stage = instance && app.reminderStage(instance.target, today);
  if (stage) due.push({ userId: occasion.userId, instance, stage });
};
occasions.forEach(consider);

const giftsOf = new Map();
if (app.reminderStage(app.currentInstance(app.christmasFor(''), today).target, today)) {
  // Vánoce má každý automaticky – připomenou se jen tomu, kdo Dárky opravdu používá
  for (const d of (await db.collection('christmas_gifts').get()).docs) {
    const g = d.data();
    giftsOf.set(g.userId, [...(giftsOf.get(g.userId) || []), g]);
  }
  for (const uid of new Set([...giftsOf.keys(), ...occasions.map(o => o.userId)])) {
    if (!giftsOf.has(uid)) giftsOf.set(uid, []);
    consider(app.christmasFor(uid));
  }
}

const allowed = new Map();
async function hasGiftsTab(uid) {
  if (!allowed.has(uid)) {
    const user = (await db.collection('users').doc(uid).get()).data();
    let ok = !!user;
    if (user?.familyRole === 'member') {
      const family = user.familyId ? (await db.collection('families').doc(user.familyId).get()).data() : null;
      ok = !!family?.giftsMembers?.includes(uid);
    }
    allowed.set(uid, ok);
  }
  return allowed.get(uid);
}

let sent = 0;
for (const { userId, instance, stage } of due) {
  if (!userId || !(await hasGiftsTab(userId))) continue;
  const ref = db.collection('push_sent').doc(`gift-${userId}-${instance.occasion.id}-${instance.target}-${stage}`);
  if ((await ref.get()).exists) continue;
  if (!giftsOf.has(userId)) {
    giftsOf.set(userId, (await db.collection('christmas_gifts').where('userId', '==', userId).get()).docs.map(d => d.data()));
  }
  const gifts = giftsOf.get(userId).filter(g => {
    const p = app.giftPlace(g);
    return p && p.occasionId === instance.occasion.id && p.year === instance.year;
  });
  if (app.giftsReady(gifts)) continue;
  const bought = gifts.filter(app.isBought).length;
  const devices = await sendToUser(userId, {
    title: `${app.occasionTitle(instance.occasion, instance.year)} ${app.inDaysText(app.daysBetween(today, instance.target))}`,
    body: gifts.length ? `Dárky ještě nejsou připravené (koupeno ${bought} z ${gifts.length}).` : 'Zatím nemáš žádný dárek.',
    url: '/?view=darky',
    tag: `gift-${instance.occasion.id}`,
  }, { ttl: 12 * 3600 });
  await ref.set({ userId, sentAt: new Date().toISOString(), devices });
  sent += devices;
}
console.log(`Dárky: ${due.length} blízkých příležitostí, push na ${sent} zařízení.`);
process.exit(0);
