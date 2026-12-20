// Kdo z členů rodiny se už přihlásil do appky (pro admina v záložce Rodina).
// Firebase Auth si u účtu pamatuje vytvoření, poslední přihlášení a poslední obnovení přihlášení.
// Účet člena zakládá admin (při založení proběhne jedno „přihlášení“), takže za skutečné přihlášení
// bereme až aktivitu víc než 5 minut po založení. Doplní users.firstLoginAt / lastActiveAt –
// i dosavadním členům a těm, kdo mají v telefonu ještě starší verzi appky.
// Spouští se s upozorněními členů (.github/workflows/member-summaries.yml).

import admin from 'firebase-admin';
import { db } from './push-lib.mjs';

const snap = await db.collection('users').where('familyRole', '==', 'member').get();
const profiles = new Map(snap.docs.map(d => [d.id, d.data()]));
const uids = [...profiles.keys()];
let updated = 0;
for (let i = 0; i < uids.length; i += 100) {
  const res = await admin.auth().getUsers(uids.slice(i, i + 100).map(uid => ({ uid })));
  for (const u of res.users) {
    const created = Date.parse(u.metadata.creationTime);
    const signIn = u.metadata.lastSignInTime ? Date.parse(u.metadata.lastSignInTime) : 0;
    const refresh = u.metadata.lastRefreshTime ? Date.parse(u.metadata.lastRefreshTime) : 0;
    const latest = Math.max(signIn, refresh);
    if (!(latest > created + 5 * 60 * 1000)) continue; // jen založení adminem
    const p = profiles.get(u.uid) || {};
    const patch = {};
    if (!p.firstLoginAt) patch.firstLoginAt = new Date(signIn > created + 5 * 60 * 1000 ? signIn : latest).toISOString();
    const known = p.lastActiveAt ? Date.parse(p.lastActiveAt) : 0;
    if (latest - known > 3600 * 1000) patch.lastActiveAt = new Date(latest).toISOString();
    if (Object.keys(patch).length) {
      await db.collection('users').doc(u.uid).set(patch, { merge: true });
      updated++;
    }
  }
}
console.log(`Přihlášení členů: ${uids.length} členů, aktualizováno ${updated}.`);
process.exit(0);
