// Pojistka pro souhrny dne (summaries.yml): hlavní spouštěč je cron-job.org v 6:30 a odpolední běh
// se předává mezi navazujícími běhy. Když volání selže (např. timeout GitHub API) nebo se řetěz přetrhne,
// souhrn by nepřišel. Tenhle skript běží každých 15 minut (member-summaries.yml) a když souhrn dne
// chybí a žádný běh souhrnů zrovna neběží (to hlídá workflow), vypíše, co spustit:
//   DISPATCH=auto       – ranní + hlavní souhrn (Po–So 6:40–10:45, dokud chybí hlavní)
//   DISPATCH=afternoon  – odpolední souhrn (každý den 15:30–21:00, dokud chybí)

import { db, pragueNow } from './push-lib.mjs';

const now = pragueNow();
const min = now.hour * 60 + now.minute;
const isSunday = now.weekday === 'Sun';

const usersSnap = await db.collection('users').get();
const members = new Set(usersSnap.docs.filter(d => d.data().familyRole === 'member').map(d => d.id));

/** Má dnes nějaký ne-člen (souhrny dne jsou pro ně) souhrn daného typu? */
async function hasSummary(type) {
  const snap = await db.collection('daily_summaries').where('date', '==', now.date).where('type', '==', type).get();
  return snap.docs.some(d => !members.has(d.data().userId));
}

let dispatch = '';
if (!isSunday && min >= 6 * 60 + 40 && min < 10 * 60 + 45 && !(await hasSummary('main'))) dispatch = 'auto';
else if (min >= 15 * 60 + 30 && min < 21 * 60 && !(await hasSummary('afternoon'))) dispatch = 'afternoon';

console.log(dispatch ? `Souhrn dne chybí – spustit: ${dispatch}` : 'Souhrny dne v pořádku.');
if (dispatch) console.log(`DISPATCH=${dispatch}`);
process.exit(0);
