// Pravidla, kdy poslat oznámení. Zatím prázdné – doplní se, až bude jasné, jaká oznámení chcete.
//
// Funkce dostane Firestore (firebase-admin) a vrací pole oznámení:
//   { key: string, userId: string, title: string, body: string, url?: string }
// "key" musí být pro stejnou událost vždy stejný (např. `lesson-30min-${eventId}`),
// aby se oznámení neposlalo vícekrát.
//
// Příklad (připomínka doučování 30 min předem):
//   const snap = await db.collection('calendar_events').where('category', '==', 'tutoring').get();
//   ... vyfiltrovat lekce začínající za 0–30 min (pozor na časové pásmo Europe/Prague) ...
//   return [{ key: `lesson-30min-${id}`, userId, title: 'Za 30 min doučování', body: '...' }];

// eslint-disable-next-line no-unused-vars
export async function collectNotifications(db) {
  return [];
}
