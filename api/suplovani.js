// Vercel serverless funkce: proxy na stránku změn v rozvrhu Bakalářů (ghb.bakalari.cz).
// V produkci nahrazuje Vite proxy '/api-suplovani' (ta funguje jen při `npm run dev`).
// Podporuje GET (dnešní den) i POST (ASP.NET postback pro jiné datum).

const TARGET = 'https://ghb.bakalari.cz/next/zmeny.aspx';

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).send('Method Not Allowed');
    return;
  }

  try {
    let body;
    if (req.method === 'POST') {
      // Vercel může tělo už rozparsovat; pro form-urlencoded ho poskládáme zpět
      if (typeof req.body === 'string') body = req.body;
      else if (req.body && typeof req.body === 'object') body = new URLSearchParams(req.body).toString();
      else body = await readBody(req);
    }

    const upstream = await fetch(TARGET, {
      method: req.method,
      headers: {
        Accept: 'text/html',
        ...(req.method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {})
      },
      body
    });

    const html = await upstream.text();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(upstream.status).send(html);
  } catch (err) {
    res.status(502).send('Bakaláři nejsou dostupní: ' + (err && err.message ? err.message : String(err)));
  }
}
