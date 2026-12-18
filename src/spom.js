import { buildHeaders, collectCookies, decodeHtmlEntities, fetchWithTimeout } from './icai.js';

export const SPOM_BASE_URL = 'https://spmt.icai.org/ICAI';
export const SPOM_URL = `${SPOM_BASE_URL}/LoginAction_showSlotDetails.action`;

export const SPOM_COUNTRIES = [
  { id: '1', name: 'India' },
  { id: '7', name: 'Bahrain' },
  { id: '6', name: 'Kuwait' },
  { id: '5', name: 'Nepal' },
  { id: '4', name: 'Oman' },
  { id: '3', name: 'Qatar' },
  { id: '2', name: 'United Arab Emirates' },
];

export const SPOM_INDIA_STATES = [
  { id: '35', name: 'Andaman And Nicobar' },
  { id: '1', name: 'Andhra Pradesh' },
  { id: '2', name: 'Arunachal Pradesh' },
  { id: '3', name: 'Assam' },
  { id: '4', name: 'Bihar' },
  { id: '5', name: 'Chhattisgarh' },
  { id: '6', name: 'Delhi' },
  { id: '45', name: 'Delhi Ncr' },
  { id: '7', name: 'Goa' },
  { id: '8', name: 'Gujarat' },
  { id: '9', name: 'Haryana' },
  { id: '10', name: 'Himachal Pradesh' },
  { id: '11', name: 'Jammu And Kashmir' },
  { id: '12', name: 'Jharkhand' },
  { id: '13', name: 'Karnataka' },
  { id: '14', name: 'Kerala' },
  { id: '15', name: 'Madhya Pradesh' },
  { id: '16', name: 'Maharashtra' },
  { id: '17', name: 'Manipur' },
  { id: '18', name: 'Meghalaya' },
  { id: '19', name: 'Mizoram' },
  { id: '20', name: 'Nagaland' },
  { id: '21', name: 'Odisha' },
  { id: '22', name: 'Pondicherry' },
  { id: '23', name: 'Punjab' },
  { id: '24', name: 'Rajasthan' },
  { id: '25', name: 'Sikkim' },
  { id: '27', name: 'Tamil Nadu' },
  { id: '28', name: 'Telangana' },
  { id: '29', name: 'Tripura' },
  { id: '30', name: 'Uttar Pradesh' },
  { id: '31', name: 'Uttarakhand' },
  { id: '32', name: 'West Bengal' },
];

const MONTHS = {
  JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5,
  JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11,
};

const TITLE_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseSpomDelimitedList(raw = '') {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return [];

  const seen = new Set();
  const out = [];
  for (const chunk of trimmed.split('##')) {
    const cleanChunk = chunk.trim();
    if (!cleanChunk) continue;
    const sep = cleanChunk.indexOf('$$');
    if (sep === -1) continue;
    const id = cleanChunk.slice(0, sep).trim();
    const name = decodeHtmlEntities(cleanChunk.slice(sep + 2)).replace(/\s+/g, ' ').trim();
    if (!id || id === '-1' || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
  }
  return out;
}

export function parseSpomDateSortKey(dateStr = '') {
  const m = String(dateStr).trim().toUpperCase().match(/^(\d{1,2})-([A-Z]{3})-(\d{2,4})$/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const day = Number(m[1]);
  const mon = MONTHS[m[2]];
  if (mon === undefined) return Number.MAX_SAFE_INTEGER;
  let yr = Number(m[3]);
  if (yr < 100) yr += 2000;
  return Date.UTC(yr, mon, day);
}

export function formatSpomDateForForm(dateStr = '') {
  const m = String(dateStr).trim().toUpperCase().match(/^(\d{1,2})-([A-Z]{3})-(\d{2,4})$/);
  if (!m) return String(dateStr || '').trim();
  const day = m[1].padStart(2, '0');
  const monIdx = MONTHS[m[2]];
  const monTitle = monIdx !== undefined ? TITLE_MONTHS[monIdx] : m[2];
  const yr2 = m[3].length === 4 ? m[3].slice(2) : m[3].padStart(2, '0');
  return `${day}-${monTitle}-${yr2}`;
}

export function parseSpomAddressResponse(raw = '') {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') {
    return { address: '', noSlotsMessage: '', dates: [] };
  }

  const parts = trimmed.split('##');
  const address = decodeHtmlEntities(parts[0] || '').replace(/\s+/g, ' ').trim();
  const tail = (parts.slice(1).join('##') || '').trim();

  if (!tail || tail.includes('NoDatesAvlMsg')) {
    const cleanMsg = tail.replace(/^,?NoDatesAvlMsg=/, '').replace(/^,/, '').trim();
    return {
      address,
      noSlotsMessage: cleanMsg || 'No slots available for booking',
      dates: [],
    };
  }

  const byDate = new Map();
  for (const token of tail.split(',')) {
    const item = token.trim();
    if (!item || !item.includes('&&')) continue;
    const [dateRaw, capRaw] = item.split('&&');
    const date = String(dateRaw || '').trim().toUpperCase();
    if (!date) continue;
    const parsedCap = Number.parseInt(String(capRaw || '0').replace(/[^\d-]/g, ''), 10);
    const cap = Number.isNaN(parsedCap) ? 0 : Math.max(0, parsedCap);

    if (!byDate.has(date)) {
      byDate.set(date, {
        date,
        totalSeats: 0,
        slotCount: 0,
        openSlotCount: 0,
        slotCapacities: [],
      });
    }
    const entry = byDate.get(date);
    entry.totalSeats += cap;
    entry.slotCount += 1;
    if (cap > 0) entry.openSlotCount += 1;
    entry.slotCapacities.push(cap);
  }

  const dates = Array.from(byDate.values())
    .sort((a, b) => parseSpomDateSortKey(a.date) - parseSpomDateSortKey(b.date))
    .map((d) => ({
      ...d,
      status: d.totalSeats > 0 ? 'available' : 'full',
    }));

  return {
    address,
    noSlotsMessage: '',
    dates,
  };
}

export function parseSpomTimeSlotsTable(html = '') {
  const tableMatch = String(html).match(/<table[^>]*id=["']slotDetails1["'][^>]*>([\s\S]*?)<\/table>/i);
  if (!tableMatch) return [];

  const inner = tableMatch[1];
  const slots = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = rowRe.exec(inner)) !== null) {
    const rowHtml = m[1];
    if (/<th/i.test(rowHtml)) continue;
    const cells = [];
    const cellRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    let cm;
    while ((cm = cellRe.exec(rowHtml)) !== null) {
      cells.push(decodeHtmlEntities(cm[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim());
    }
    if (cells.length >= 3) {
      const parsedSeats = Number.parseInt(cells[2].replace(/[^\d-]/g, ''), 10);
      slots.push({
        srNo: cells[0],
        timeSlot: cells[1],
        availableSeats: Number.isNaN(parsedSeats) ? 0 : Math.max(0, parsedSeats),
      });
    }
  }
  return slots;
}

function spomHeaders(jar = new Map(), extra = {}) {
  return buildHeaders(jar, {
    Referer: SPOM_URL,
    ...extra,
  });
}

async function fetchSpomText(pathWithQuery, jar = new Map(), opts = {}) {
  const directUrl = `${SPOM_BASE_URL}/${pathWithQuery}`;
  const proxyBase = String(opts.proxyUrl || '').trim().replace(/\/+$/, '');
  const url = proxyBase ? `${proxyBase}?url=${encodeURIComponent(directUrl)}` : directUrl;
  const headers = spomHeaders(jar);
  if (proxyBase && opts.proxyKey) headers['X-Proxy-Key'] = opts.proxyKey;
  let res;
  try {
    res = await fetchWithTimeout(url, { method: 'GET', headers }, proxyBase ? 15000 : 5000, proxyBase ? 2 : 1);
  } catch {
    throw new Error('SPOM portal (spmt.icai.org) blocked or timed out from Cloudflare server. Connect an India SPOM relay (SPOM_PROXY_URL) to enable live checks.');
  }
  if (!res.ok) {
    throw new Error(`SPOM request failed (${res.status}) for ${pathWithQuery}`);
  }
  collectCookies(res.headers, jar);
  return res.text();
}

export async function fetchSpomStates(countryId = '1', opts = {}) {
  if (String(countryId) === '1') {
    return SPOM_INDIA_STATES;
  }
  const text = await fetchSpomText(`LoginAction_getStatesForCountry.action?countryPk=${encodeURIComponent(countryId)}`, new Map(), opts);
  return parseSpomDelimitedList(text);
}

export async function fetchSpomCities(stateId, opts = {}) {
  const text = await fetchSpomText(`LoginAction_getCityForTestCenters.action?statePk=${encodeURIComponent(stateId)}`, new Map(), opts);
  return parseSpomDelimitedList(text);
}

export async function fetchSpomCentres(cityId, opts = {}) {
  const text = await fetchSpomText(`LoginAction_getTestCentreForCity.action?selectedCity=${encodeURIComponent(cityId)}`, new Map(), opts);
  return parseSpomDelimitedList(text);
}

export async function fetchSpomCentreAvailability(centreId, jar = new Map(), opts = {}) {
  const text = await fetchSpomText(`LoginAction_getTestCenterAddress.action?cmbTstCenter=${encodeURIComponent(centreId)}`, jar, opts);
  return parseSpomAddressResponse(text);
}

async function mapBatched(items, batchSize, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const chunkRes = await Promise.all(chunk.map(fn));
    results.push(...chunkRes);
  }
  return results;
}

export async function fetchSpomCityAvailability({ cityId, centreId = 'ALL', centres = null, proxyUrl = '', proxyKey = '' }) {
  const opts = { proxyUrl, proxyKey };
  const allCentres = Array.isArray(centres) && centres.length
    ? centres
    : await fetchSpomCentres(cityId, opts);

  const selected = centreId && String(centreId) !== 'ALL'
    ? allCentres.filter((c) => String(c.id) === String(centreId))
    : allCentres;

  const list = await mapBatched(selected, 5, async (c) => {
    const parsed = await fetchSpomCentreAvailability(c.id, new Map(), opts);
    const totalSeats = parsed.dates.reduce((acc, d) => acc + d.totalSeats, 0);
    const availableDatesCount = parsed.dates.filter((d) => d.totalSeats > 0).length;
    return {
      centreId: String(c.id),
      centreName: c.name,
      address: parsed.address,
      noSlotsMessage: parsed.noSlotsMessage,
      dates: parsed.dates,
      totalSeats,
      availableDatesCount,
      totalDatesCount: parsed.dates.length,
    };
  });

  return {
    allCentres,
    centres: list,
  };
}

export async function fetchSpomTimeSlots({ countryId = '1', stateId, cityId, centreId, examDate, proxyUrl = '', proxyKey = '' }) {
  const jar = new Map();
  const proxyBase = String(proxyUrl || '').trim().replace(/\/+$/, '');
  if (proxyBase) {
    const res = await fetchWithTimeout(
      `${proxyBase}?mode=timeslots`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(proxyKey ? { 'X-Proxy-Key': proxyKey } : {}),
        },
        body: JSON.stringify({
          countryId: String(countryId || '1'),
          stateId: String(stateId),
          cityId: String(cityId),
          centreId: String(centreId),
          examDate: formatSpomDateForForm(examDate),
        }),
      },
      15000,
      2,
    );
    if (!res.ok) throw new Error(`SPOM proxy slot lookup failed (${res.status})`);
    const html = await res.text();
    return parseSpomTimeSlotsTable(html);
  }

  let initRes;
  try {
    initRes = await fetchWithTimeout(SPOM_URL, {
      method: 'GET',
      headers: spomHeaders(jar),
    }, 5000, 1);
  } catch {
    throw new Error('SPOM portal (spmt.icai.org) blocked or timed out from Cloudflare server. Connect an India SPOM relay (SPOM_PROXY_URL) to enable live checks.');
  }
  if (!initRes.ok) {
    throw new Error(`SPOM session init failed (${initRes.status})`);
  }
  collectCookies(initRes.headers, jar);

  const body = new URLSearchParams({
    cmbCountry: String(countryId || '1'),
    cmbState: String(stateId),
    cmbCity: String(cityId),
    cmbTstCenter: String(centreId),
    cmbTestFromDate: formatSpomDateForForm(examDate),
    'method:getSlotDetails': 'Search',
  });

  const postRes = await fetchWithTimeout(`${SPOM_BASE_URL}/LoginAction.action`, {
    method: 'POST',
    headers: spomHeaders(jar, {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://spmt.icai.org',
    }),
    body: body.toString(),
  });
  if (!postRes.ok) {
    throw new Error(`SPOM slot lookup failed (${postRes.status})`);
  }
  const html = await postRes.text();
  return parseSpomTimeSlotsTable(html);
}
