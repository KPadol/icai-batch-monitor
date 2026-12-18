import {
  SPOM_INDIA_STATES,
  fetchSpomCities,
  fetchSpomCentres,
  fetchSpomCityAvailability,
  fetchSpomTimeSlots,
} from '../src/spom.js';

const BASE_URL = (process.env.MONITOR_URL || 'https://icai-batch-monitor.pages.dev').replace(/\/+$/, '');
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const args = new Set(process.argv.slice(2));
const LOOP = args.has('--loop');
const SEED_CATALOG = args.has('--seed');

if (!ADMIN_KEY) {
  console.error('Missing ADMIN_KEY env var. Example: $env:ADMIN_KEY="..." ; node scripts/spom-sync.mjs');
  process.exit(1);
}

async function apiJson(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Key': ADMIN_KEY,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status} on ${path}`);
  return data;
}

async function seedIndiaCatalog() {
  console.log(`Seeding SPOM cities across ${SPOM_INDIA_STATES.length} Indian states...`);
  const lists = {};
  for (const st of SPOM_INDIA_STATES) {
    try {
      const cities = await fetchSpomCities(st.id);
      lists[`cities_${st.id}`] = cities;
      console.log(`  ${st.name}: ${cities.length} cities`);
    } catch (err) {
      console.warn(`  ${st.name} skipped: ${err.message}`);
    }
  }
  await apiJson('/api/spom/ingest', {
    method: 'POST',
    body: JSON.stringify({ lists }),
  });
  console.log('SPOM city catalog cached cleanly.');
}

async function syncOnce() {
  const { targets = [] } = await apiJson('/api/spom/poll-targets');
  if (!targets.length) {
    console.log(`[${new Date().toLocaleTimeString()}] No active SPOM watches.`);
    return;
  }

  const lists = {};
  const centresByCity = [];

  for (const t of targets) {
    try {
      const allCentres = await fetchSpomCentres(t.cityId);
      lists[`centres_${t.cityId}`] = allCentres;
      const targetCentres = t.allCentres
        ? allCentres
        : allCentres.filter((c) => t.centreIds.includes(String(c.id)));
      const live = await fetchSpomCityAvailability({ cityId: t.cityId, centreId: 'ALL', centres: targetCentres });

      // Attach time slots for dates with >0 open seats so notifications are maximally detailed
      for (const c of live.centres) {
        const openDate = (c.dates || []).find((d) => d.totalSeats > 0);
        if (openDate) {
          c.latestTimeSlots = await fetchSpomTimeSlots({
            countryId: t.countryId || '1',
            stateId: t.stateId,
            cityId: t.cityId,
            centreId: c.centreId,
            examDate: openDate.date,
          }).catch(() => []);
        }
      }

      centresByCity.push({
        countryId: t.countryId || '1',
        stateId: t.stateId,
        stateName: t.stateName,
        cityId: t.cityId,
        cityName: t.cityName,
        allCentres,
        centres: live.centres.map((c) => ({ ...c, countryId: t.countryId || '1', stateId: t.stateId })),
      });
    } catch (err) {
      console.warn(`Failed ${t.cityName || t.cityId}: ${err.message}`);
    }
  }

  if (centresByCity.length) {
    const res = await apiJson('/api/spom/ingest', {
      method: 'POST',
      body: JSON.stringify({ lists, centresByCity }),
    });
    console.log(`[${new Date().toLocaleTimeString()}] Synced ${centresByCity.length} city(s), alerts=${res.alertsTriggered}`);
  }
}

if (SEED_CATALOG) {
  await seedIndiaCatalog();
}
await syncOnce();
if (LOOP) {
  console.log('Watching SPOM slots every 2 minutes... Press Ctrl+C to stop.');
  setInterval(() => {
    syncOnce().catch((e) => console.error('Sync error:', e.message));
  }, 120000);
}
