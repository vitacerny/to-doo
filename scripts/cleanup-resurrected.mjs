// Úklid hodin, které se po smazání vrátily do databáze (chyba synchronizace z 2. 12. 2026).
//
// Poznávací znak: Firestore dokument VZNIKL nedávno (createTime), ale jeho pole createdAt
// (čas, kdy byl záznam původně vytvořen v aplikaci) je výrazně starší. Takový dokument byl
// smazán a pak znovu nahrán ze zastaralé kopie v jiném zařízení.
//
// Použití (GitHub Action "Úklid kalendáře"):
//   node cleanup-resurrected.mjs --hours 72 --min-gap-hours 12           -> jen výpis
//   node cleanup-resurrected.mjs --hours 72 --min-gap-hours 12 --delete  -> smazání

import admin from 'firebase-admin';

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) {
  console.error('Chybí FIREBASE_SERVICE_ACCOUNT (GitHub Secret).');
  process.exit(1);
}
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
const db = admin.firestore();

const args = process.argv.slice(2);
const num = (name, def) => {
  const i = args.indexOf(name);
  const v = i !== -1 ? Number(args[i + 1]) : NaN;
  return Number.isFinite(v) ? v : def;
};
const hours = num('--hours', 72); // jak daleko do minulosti hledat znovu vytvořené dokumenty
const minGapHours = num('--min-gap-hours', 12); // o kolik musí být createdAt starší než vznik dokumentu
const doDelete = args.includes('--delete');

const now = Date.now();
const snap = await db.collection('calendar_events').get();
const suspects = [];

for (const d of snap.docs) {
  const created = d.createTime.toDate().getTime(); // kdy dokument vznikl ve Firestore
  if (now - created > hours * 3600_000) continue;
  const data = d.data();
  const appCreated = data.createdAt ? Date.parse(data.createdAt) : NaN;
  if (!Number.isFinite(appCreated)) continue;
  if (created - appCreated < minGapHours * 3600_000) continue;
  suspects.push({ ref: d.ref, id: d.id, data, created, appCreated });
}

suspects.sort((a, b) => (a.data.date || '').localeCompare(b.data.date || '') || (a.data.startTime || '').localeCompare(b.data.startTime || ''));

console.log(`Dokumentů celkem: ${snap.size}. Podezřelých (vráceno po smazání): ${suspects.length}\n`);
for (const s of suspects) {
  const fmt = (t) => new Date(t).toISOString().replace('T', ' ').slice(0, 16);
  console.log(
    `${s.data.date} ${s.data.startTime || '--:--'}-${s.data.endTime || '--:--'}  ${s.data.title}` +
    `  [${s.data.category}]  původně vytvořeno ${fmt(s.appCreated)}, znovu nahráno ${fmt(s.created)} UTC  (${s.id})`
  );
}

if (!doDelete) {
  console.log('\nJen výpis. Pro smazání spusťte úlohu znovu s volbou "smazat".');
  process.exit(0);
}

// Smazání po dávkách
let deleted = 0;
for (let i = 0; i < suspects.length; i += 400) {
  const batch = db.batch();
  for (const s of suspects.slice(i, i + 400)) batch.delete(s.ref);
  await batch.commit();
  deleted += Math.min(400, suspects.length - i);
}
console.log(`\nSmazáno ${deleted} dokumentů. Zařízení je při další synchronizaci odstraní i u sebe.`);
process.exit(0);
