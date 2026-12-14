// Vercel serverless funkce: proxy na rozvrh hodin ZŠ Lučice (www.zsmslucice.cz).
// Při `npm run dev` stejnou práci dělá Vite proxy '/api-lucice'.

const TARGET = 'https://www.zsmslucice.cz/zakladni-skola/rozvrh-hodin/';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).send('Method Not Allowed');
    return;
  }
  try {
    const upstream = await fetch(TARGET, { headers: { Accept: 'text/html' } });
    const html = await upstream.text();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=3600');
    res.status(upstream.status).send(html);
  } catch (err) {
    res.status(502).send('Web ZŠ Lučice není dostupný: ' + (err && err.message ? err.message : String(err)));
  }
}
