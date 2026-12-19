const SPOM_BASE = 'https://spmt.icai.org/ICAI/';
const SPOM_PORTAL = `${SPOM_BASE}LoginAction_showSlotDetails.action`;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function constantTimeEquals(a = '', b = '') {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function collectCookies(headers, jar) {
  const raw = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : (headers.get('set-cookie') ? [headers.get('set-cookie')] : []);
  for (const h of raw) {
    const first = String(h || '').split(';')[0].trim();
    const eq = first.indexOf('=');
    if (eq > 0) {
      jar.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
    }
  }
}

function cookieHeader(jar) {
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

export default async function handler(req, res) {
  const expectedKey = process.env.SPOM_PROXY_KEY || '';
  if (expectedKey) {
    const provided = String(req.headers['x-proxy-key'] || '');
    if (!constantTimeEquals(provided, expectedKey)) {
      return res.status(403).json({ error: 'Invalid proxy key' });
    }
  }

  try {
    if (req.method === 'POST' && req.query?.mode === 'timeslots') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const { countryId = '1', stateId, cityId, centreId, examDate } = body;
      if (!stateId || !cityId || !centreId || !examDate) {
        return res.status(400).json({ error: 'stateId, cityId, centreId, and examDate are required' });
      }

      const jar = new Map();
      const initRes = await fetch(SPOM_PORTAL, {
        method: 'GET',
        headers: {
          'User-Agent': UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-IN,en;q=0.9',
        },
        signal: AbortSignal.timeout(12000),
      });
      collectCookies(initRes.headers, jar);

      const form = new URLSearchParams({
        cmbCountry: String(countryId),
        cmbState: String(stateId),
        cmbCity: String(cityId),
        cmbTstCenter: String(centreId),
        cmbTestFromDate: String(examDate),
        'method:getSlotDetails': 'Search',
      });

      const slotRes = await fetch(`${SPOM_BASE}LoginAction.action`, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://spmt.icai.org',
          Referer: SPOM_PORTAL,
          Cookie: cookieHeader(jar),
        },
        body: form.toString(),
        signal: AbortSignal.timeout(12000),
      });
      const html = await slotRes.text();
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(slotRes.status).send(html);
    }

    const targetUrl = String(req.query?.url || '').trim();
    if (!targetUrl.startsWith(SPOM_BASE)) {
      return res.status(400).json({ error: 'Target URL must start with https://spmt.icai.org/ICAI/' });
    }

    const upstream = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'User-Agent': UA,
        Accept: 'text/plain,text/html,*/*',
        'Accept-Language': 'en-IN,en;q=0.9',
        Referer: SPOM_PORTAL,
      },
      signal: AbortSignal.timeout(12000),
    });

    const text = await upstream.text();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(upstream.status).send(text);
  } catch (err) {
    return res.status(502).json({ error: err?.message || 'SPOM relay fetch failed' });
  }
}
