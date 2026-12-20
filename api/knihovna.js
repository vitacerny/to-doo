// Vercel serverless funkce: proxy na stránku otevírací doby Krajské knihovny Vysočiny
// (prohlížeč ji kvůli CORS nemůže stáhnout přímo). V lokálním vývoji ji nahrazuje Vite proxy '/api-knihovna'.

const TARGET = 'https://www.kkvysociny.cz/oteviraci-doba';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).send('Method Not Allowed');
    return;
  }
  try {
    const upstream = await fetch(TARGET, { headers: { Accept: 'text/html' } });
    const html = await upstream.text();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
    res.status(upstream.status).send(html);
  } catch (err) {
    res.status(502).send('Knihovna není dostupná: ' + (err && err.message ? err.message : String(err)));
  }
}
