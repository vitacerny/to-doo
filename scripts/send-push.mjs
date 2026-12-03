// Odesílání push oznámení – spouští GitHub Action (.github/workflows/notifications.yml).
//
// Režimy:
//   node send-push.mjs --test "Text"   -> pošle testovací oznámení na všechna přihlášená zařízení
//   node send-push.mjs                 -> vyhodnotí pravidla (notification-rules.mjs) a pošle, co je potřeba

import { db, sendToUser } from './push-lib.mjs';
import { collectNotifications } from './notification-rules.mjs';

const args = process.argv.slice(2);
const testIdx = args.indexOf('--test');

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
