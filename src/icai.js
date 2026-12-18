export const ICAI_URL = 'https://www.icaionlineregistration.org/launchbatchdetail.aspx';

export const REGIONS = [
  { id: '2', name: 'Western' },
  { id: '3', name: 'Northern' },
  { id: '4', name: 'Southern' },
  { id: '1', name: 'Eastern' },
  { id: '5', name: 'Central' },
  { id: '6', name: 'Foreign' },
];

export const COURSES = [
  { id: '45', name: 'Advanced (ICITSS) MCS Course', shortName: 'Adv. MCS' },
  { id: '49', name: 'Advanced (ICITSS) MCS Course - Weekend', shortName: 'Adv. MCS (Weekend)' },
  { id: '48', name: 'AICITSS - Advanced Information Technology', shortName: 'Adv. IT' },
  { id: '47', name: 'ICITSS - Information Technology', shortName: 'IT' },
  { id: '46', name: 'ICITSS - Orientation Course', shortName: 'Orientation' },
];

export function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

export function extractHiddenField(html, fieldName) {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(`<input[^>]*name=["']${escaped}["'][^>]*value=["']([^"']*)["']`, 'i');
  const m1 = html.match(re1);
  if (m1) return decodeHtmlEntities(m1[1]);

  const re2 = new RegExp(`<input[^>]*value=["']([^"']*)["'][^>]*name=["']${escaped}["']`, 'i');
  const m2 = html.match(re2);
  return m2 ? decodeHtmlEntities(m2[1]) : '';
}

export function extractSelectOptions(html, selectId) {
  const escaped = selectId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const selectMatch = html.match(new RegExp(`<select[^>]*id=["']${escaped}["'][^>]*>([\\s\\S]*?)</select>`, 'i'));
  if (!selectMatch) return [];

  const inner = selectMatch[1];
  const options = [];
  const optRe = /<option[^>]*value=["']([^"']*)["'][^>]*>([\s\S]*?)<\/option>/gi;
  let m;
  while ((m = optRe.exec(inner)) !== null) {
    const id = decodeHtmlEntities(m[1]);
    const name = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ''));
    if (!id || id.toLowerCase() === 'select' || id === '0') continue;
    options.push({ id, name });
  }
  return options;
}

export function parseGridViewBatches(html) {
  const batches = [];
  // Match each row by GridView1_lblBatchHeaderId_<idx>
  const rowRe = /id=["']GridView1_lblBatchHeaderId_(\d+)["'][^>]*>([\s\S]*?)<\/span>/gi;
  let m;
  while ((m = rowRe.exec(html)) !== null) {
    const idx = m[1];
    const batchNo = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ''));
    if (!batchNo) continue;

    const pick = (suffix) => {
      const spanRe = new RegExp(`id=["']GridView1_${suffix}_${idx}["'][^>]*>([\\s\\S]*?)<\\/span>`, 'i');
      const sm = html.match(spanRe);
      return sm ? decodeHtmlEntities(sm[1].replace(/<[^>]+>/g, '')) : '';
    };

    const seatsRaw = pick('lblPublishSize');
    const parsedSeats = Number.parseInt(seatsRaw.replace(/[^\d-]/g, ''), 10);

    batches.push({
      batchNo,
      availableSeats: Number.isNaN(parsedSeats) ? 0 : parsedSeats,
      fromDate: pick('lblFromDate'),
      toDate: pick('lblTodate'),
      batchTime: pick('lblBatchTiming'),
      pouName: pick('lblCityName'),
      courseName: pick('lblCourseName'),
      openFor: pick('lblbatchStatus') || 'General',
    });
  }
  return batches;
}

export function collectCookies(headers, jar) {
  const rawCookies = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : (headers.get('set-cookie') ? [headers.get('set-cookie')] : []);

  for (const header of rawCookies) {
    if (!header) continue;
    const firstPart = header.split(';')[0].trim();
    const eq = firstPart.indexOf('=');
    if (eq > 0) {
      jar.set(firstPart.slice(0, eq).trim(), firstPart.slice(eq + 1).trim());
    }
  }
}

function formatCookieHeader(jar) {
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

export function buildHeaders(jar, extra = {}) {
  const h = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-IN,en;q=0.9',
    ...extra,
  };
  const cookie = formatCookieHeader(jar);
  if (cookie) h['Cookie'] = cookie;
  return h;
}

export async function fetchWithTimeout(url, init = {}, timeoutMs = 15000, maxAttempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort('ICAI request timed out'), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if (res.status >= 500 && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export async function openIcaiSession(icaiUrl = ICAI_URL) {
  const jar = new Map();
  const res = await fetchWithTimeout(icaiUrl, {
    method: 'GET',
    headers: buildHeaders(jar),
  });
  if (!res.ok) {
    throw new Error(`ICAI GET failed with HTTP ${res.status}`);
  }
  collectCookies(res.headers, jar);
  const html = await res.text();
  return { jar, html, icaiUrl };
}

export async function postRegionSelect(session, regionId) {
  const body = new URLSearchParams({
    __EVENTTARGET: 'ddl_reg',
    __EVENTARGUMENT: '',
    __LASTFOCUS: '',
    __VIEWSTATE: extractHiddenField(session.html, '__VIEWSTATE'),
    __VIEWSTATEGENERATOR: extractHiddenField(session.html, '__VIEWSTATEGENERATOR'),
    __EVENTVALIDATION: extractHiddenField(session.html, '__EVENTVALIDATION'),
    ddl_reg: String(regionId),
    ddl_course: '45',
  });

  const res = await fetchWithTimeout(session.icaiUrl, {
    method: 'POST',
    headers: buildHeaders(session.jar, {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Origin': 'https://www.icaionlineregistration.org',
      'Referer': session.icaiUrl,
    }),
    body: body.toString(),
  });
  if (!res.ok) {
    throw new Error(`ICAI region postback failed with HTTP ${res.status}`);
  }
  collectCookies(res.headers, session.jar);
  session.html = await res.text();
  return extractSelectOptions(session.html, 'ddlPou');
}

export async function fetchPous(regionId, icaiUrl = ICAI_URL) {
  const session = await openIcaiSession(icaiUrl);
  const pous = await postRegionSelect(session, regionId);
  return {
    regionId: String(regionId),
    pous,
    courses: extractSelectOptions(session.html, 'ddl_course'),
  };
}

export async function fetchSingleCourseBatches(regionId, pouId, courseId, icaiUrl = ICAI_URL) {
  const session = await openIcaiSession(icaiUrl);
  await postRegionSelect(session, regionId);

  const body = new URLSearchParams({
    __EVENTTARGET: '',
    __EVENTARGUMENT: '',
    __LASTFOCUS: '',
    __VIEWSTATE: extractHiddenField(session.html, '__VIEWSTATE'),
    __VIEWSTATEGENERATOR: extractHiddenField(session.html, '__VIEWSTATEGENERATOR'),
    __EVENTVALIDATION: extractHiddenField(session.html, '__EVENTVALIDATION'),
    ddl_reg: String(regionId),
    ddlPou: String(pouId),
    ddl_course: String(courseId),
    btn_getlist: 'Get List',
  });

  const res = await fetchWithTimeout(session.icaiUrl, {
    method: 'POST',
    headers: buildHeaders(session.jar, {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Origin': 'https://www.icaionlineregistration.org',
      'Referer': session.icaiUrl,
    }),
    body: body.toString(),
  });
  if (!res.ok) {
    throw new Error(`ICAI batch lookup failed for course ${courseId} with HTTP ${res.status}`);
  }
  session.html = await res.text();
  return parseGridViewBatches(session.html);
}

export async function fetchBatchesForList(regionId, pouId, courseIds, icaiUrl = ICAI_URL) {
  const uniqueIds = Array.from(new Set(courseIds.map(String)));
  const entries = await Promise.all(
    uniqueIds.map(async (courseId) => {
      const rows = await fetchSingleCourseBatches(regionId, pouId, courseId, icaiUrl);
      return [courseId, rows];
    }),
  );

  return {
    pous: [],
    batchesByCourse: Object.fromEntries(entries),
  };
}
