// Vercel serverless funkce: proxy na veřejný rozvrh Bakalářů (ghb.bakalari.cz/Timetable/Public).
// Bez parametru vrátí stránku se seznamem tříd, s ?class=ID stálý rozvrh dané třídy.
// Při `npm run dev` stejnou práci dělá Vite proxy '/api-rozvrh'.

const BASE = 'https://ghb.bakalari.cz/Timetable/Public';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).send('Method Not Allowed');
    return;
  }

  const cls = req.query && req.query.class;
  if (cls !== undefined && !/^[A-Za-z0-9]{1,8}$/.test(String(cls))) {
    res.status(400).send('Neplatná třída');
    return;
  }

  try {
    const target = cls ? `${BASE}/Permanent/Class/${cls}` : BASE;
    const upstream = await fetch(target, { headers: { Accept: 'text/html' } });
    const html = await upstream.text();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=3600');
    res.status(upstream.status).send(html);
  } catch (err) {
    res.status(502).send('Bakaláři nejsou dostupní: ' + (err && err.message ? err.message : String(err)));
  }
}
