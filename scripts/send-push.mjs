// Odesílání push oznámení – spouští GitHub Action (.github/workflows/notifications.yml).
//
// Potřebné proměnné prostředí (GitHub Secrets):
//   FIREBASE_SERVICE_ACCOUNT – JSON servisního účtu Firebase (čtení Firestore)
//   VAPID_PRIVATE_KEY        – soukromý VAPID klíč (pár k VAPID_PUBLIC_KEY v src/services/pushService.ts)
//
// Režimy:
//   node send-push.mjs --test "Text"   -> pošle testovací oznámení na všechna přihlášená zařízení
//   node send-push.mjs                 -> vyhodnotí pravidla (notification-rules.mjs) a pošle, co je potřeba

import admin from 'firebase-admin';
import webpush from 'web-push';
import { collectNotifications } from './notification-rules.mjs';

const VAPID_PUBLIC_KEY =
  'BFSky3FNS5_0bcxsHqVaJdYuSOHfgQ3pL0WbFgiSpG2hthg5t3cTD8zreATcUyBsnpSG9AoPNKWRdTt1lwLI7nc';

const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT;
const vapidPrivate = process.env.VAPID_PRIVATE_KEY;
if (!serviceAccountRaw || !vapidPrivate) {
  console.error('Chybí FIREBASE_SERVICE_ACCOUNT nebo VAPID_PRIVATE_KEY (GitHub Secrets).');
  process.exit(1);
}

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(serviceAccountRaw)) });
const db = admin.firestore();
webpush.setVapidDetails('https://to-doo-six.vercel.app', VAPID_PUBLIC_KEY, vapidPrivate.trim());

const args = process.argv.slice(2);
const testIdx = args.indexOf('--test');

/** Pošle jedno oznámení na všechna zařízení uživatele (nebo všech, když userId chybí). */
async function sendToUser(userId, payload) {
  let q = db.collection('push_subscriptions');
  if (userId) q = q.where('userId', '==', userId);
  const snap = await q.get();
  let sent = 0;
  for (const docSnap of snap.docs) {
    const { subscription } = docSnap.data();
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload), { TTL: 60 * 60 });
      sent++;
    } catch (err) {
      // 404/410 = odběr už neplatí (odinstalovaná aplikace apod.) -> smažeme ho
      if (err.statusCode === 404 || err.statusCode === 410) {
        await docSnap.ref.delete();
        console.log('Smazán neplatný odběr', docSnap.id);
      } else {
        console.warn('Odeslání selhalo', docSnap.id, err.statusCode, err.body || err.message);
      }
    }
  }
  return sent;
}

if (testIdx !== -1) {
  const body = args[testIdx + 1] || 'Testovací oznámení z TaskFlow funguje 🎉';
  const sent = await sendToUser(null, { title: 'TaskFlow', body, tag: 'test' });
  console.log(`Testovací oznámení odesláno na ${sent} zařízení.`);
  process.exit(0);
}

// Pravidla: každé oznámení má unikátní "key", aby se stejné oznámení neposlalo dvakrát
const notifications = await collectNotifications(db);
let total = 0;
for (const n of notifications) {
  const sentRef = db.collection('push_sent').doc(n.key.replace(/[/]/g, '_'));
  if ((await sentRef.get()).exists) continue;
  const sent = await sendToUser(n.userId, { title: n.title, body: n.body, url: n.url || '/', tag: n.key });
  await sentRef.set({ userId: n.userId || null, sentAt: new Date().toISOString(), devices: sent });
  total += sent;
}
console.log(`Vyhodnoceno ${notifications.length} oznámení, odesláno ${total} push zpráv.`);
process.exit(0);
