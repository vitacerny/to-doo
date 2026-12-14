// Společný základ pro skripty, které posílají push oznámení (Firestore + web-push).
//
// Potřebné proměnné prostředí (GitHub Secrets):
//   FIREBASE_SERVICE_ACCOUNT – JSON servisního účtu Firebase
//   VAPID_PRIVATE_KEY        – soukromý VAPID klíč (pár k VAPID_PUBLIC_KEY v src/services/pushService.ts)

import admin from 'firebase-admin';
import webpush from 'web-push';

const VAPID_PUBLIC_KEY =
  'BFSky3FNS5_0bcxsHqVaJdYuSOHfgQ3pL0WbFgiSpG2hthg5t3cTD8zreATcUyBsnpSG9AoPNKWRdTt1lwLI7nc';

const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT;
const vapidPrivate = process.env.VAPID_PRIVATE_KEY;
if (!serviceAccountRaw || !vapidPrivate) {
  console.error('Chybí FIREBASE_SERVICE_ACCOUNT nebo VAPID_PRIVATE_KEY (GitHub Secrets).');
  process.exit(1);
}

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(serviceAccountRaw)) });
export const db = admin.firestore();
webpush.setVapidDetails('https://to-doo-six.vercel.app', VAPID_PUBLIC_KEY, vapidPrivate.trim());

/** Pošle jedno oznámení na všechna zařízení uživatele (nebo všech, když userId chybí). */
// opts.ttl = jak dlouho (s) má push služba oznámení držet, když je zařízení offline (výchozí 1 h)
export async function sendToUser(userId, payload, opts = {}) {
  let q = db.collection('push_subscriptions');
  if (userId) q = q.where('userId', '==', userId);
  const snap = await q.get();
  let sent = 0;
  for (const docSnap of snap.docs) {
    const { subscription } = docSnap.data();
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload), { TTL: Math.round(opts.ttl || 60 * 60), urgency: 'high' });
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

/** Aktuální datum a čas v Praze (GitHub Actions běží v UTC). */
export function pragueNow(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Prague',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
    }).formatToParts(date).map(p => [p.type, p.value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    weekday: parts.weekday, // Mon, Tue, ... Sun
  };
}
