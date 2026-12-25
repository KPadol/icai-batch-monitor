import { DurableObject } from 'cloudflare:workers';
import { COURSES } from './icai.js';
import { generateVapidKeys } from './vapid.js';
import { detectBatchEvents, detectSpomEvents } from './diff.js';
import { hashPasscode, verifyPasscode, normalizeHandle } from './auth.js';

export class MonitorStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => {
      this.initSchema();
    });
  }

  hasColumn(tableName, colName) {
    const cols = this.sql.exec(`PRAGMA table_info(${tableName})`).toArray();
    return cols.some((c) => c.name === colName);
  }

  initSchema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta_kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS city_watches (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL DEFAULT 'admin',
        region_id TEXT NOT NULL,
        region_name TEXT NOT NULL,
        pou_id TEXT NOT NULL,
        pou_name TEXT NOT NULL,
        course_id TEXT NOT NULL,
        course_name TEXT NOT NULL,
        seeded INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS profile_pins (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        batch_no TEXT NOT NULL,
        region_id TEXT NOT NULL,
        region_name TEXT NOT NULL,
        pou_id TEXT NOT NULL,
        pou_name TEXT NOT NULL,
        course_id TEXT NOT NULL,
        course_name TEXT NOT NULL,
        from_date TEXT NOT NULL DEFAULT '',
        to_date TEXT NOT NULL DEFAULT '',
        batch_time TEXT NOT NULL DEFAULT '',
        open_for TEXT NOT NULL DEFAULT 'General',
        last_seats INTEGER NOT NULL DEFAULT 0,
        alert_on_any_change INTEGER NOT NULL DEFAULT 1,
        alert_on_reopen INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS batch_snapshots (
        batch_no TEXT PRIMARY KEY,
        region_id TEXT NOT NULL,
        pou_id TEXT NOT NULL,
        pou_name TEXT NOT NULL,
        course_id TEXT NOT NULL,
        course_name TEXT NOT NULL,
        available_seats INTEGER NOT NULL,
        from_date TEXT NOT NULL DEFAULT '',
        to_date TEXT NOT NULL DEFAULT '',
        batch_time TEXT NOT NULL DEFAULT '',
        open_for TEXT NOT NULL DEFAULT 'General',
        first_seen_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL DEFAULT 'admin',
        endpoint TEXT UNIQUE NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        scope_json TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        last_sent_at TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS telegram_subscribers (
        chat_id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL DEFAULT '',
        label TEXT NOT NULL DEFAULT '',
        scope_json TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ntfy_subscribers (
        id TEXT PRIMARY KEY,
        profile_id TEXT UNIQUE NOT NULL,
        topic TEXT NOT NULL,
        action_token TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS alert_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        batch_no TEXT NOT NULL,
        pou_name TEXT NOT NULL,
        course_name TEXT NOT NULL,
        prev_seats INTEGER,
        new_seats INTEGER NOT NULL,
        message TEXT NOT NULL,
        matched_profiles_json TEXT NOT NULL DEFAULT '[]',
        push_sent INTEGER NOT NULL DEFAULT 0,
        tg_sent INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS student_profiles (
        handle TEXT PRIMARY KEY,
        display_name TEXT NOT NULL DEFAULT '',
        pin_hash TEXT NOT NULL,
        profile_id TEXT UNIQUE NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS spom_watches (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL DEFAULT 'admin',
        country_id TEXT NOT NULL DEFAULT '1',
        country_name TEXT NOT NULL DEFAULT 'India',
        state_id TEXT NOT NULL,
        state_name TEXT NOT NULL,
        city_id TEXT NOT NULL,
        city_name TEXT NOT NULL,
        centre_id TEXT NOT NULL DEFAULT 'ALL',
        centre_name TEXT NOT NULL DEFAULT 'All Test Centres',
        seeded INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS spom_snapshots (
        snap_key TEXT PRIMARY KEY,
        country_id TEXT NOT NULL DEFAULT '1',
        state_id TEXT NOT NULL DEFAULT '',
        city_id TEXT NOT NULL,
        city_name TEXT NOT NULL DEFAULT '',
        centre_id TEXT NOT NULL,
        centre_name TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        exam_date TEXT NOT NULL,
        total_seats INTEGER NOT NULL DEFAULT 0,
        slot_count INTEGER NOT NULL DEFAULT 0,
        open_slot_count INTEGER NOT NULL DEFAULT 0,
        first_seen_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    // Safe forward migrations for existing live Durable Object tables
    if (!this.hasColumn('city_watches', 'profile_id')) {
      this.sql.exec("ALTER TABLE city_watches ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'admin'");
    }
    if (!this.hasColumn('push_subscriptions', 'profile_id')) {
      this.sql.exec("ALTER TABLE push_subscriptions ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'admin'");
    }
    if (!this.hasColumn('telegram_subscribers', 'profile_id')) {
      this.sql.exec("ALTER TABLE telegram_subscribers ADD COLUMN profile_id TEXT NOT NULL DEFAULT ''");
    }
    if (!this.hasColumn('alert_events', 'matched_profiles_json')) {
      this.sql.exec("ALTER TABLE alert_events ADD COLUMN matched_profiles_json TEXT NOT NULL DEFAULT '[]'");
    }
    if (!this.hasColumn('ntfy_subscribers', 'action_token')) {
      this.sql.exec("ALTER TABLE ntfy_subscribers ADD COLUMN action_token TEXT NOT NULL DEFAULT ''");
    }

    // Migrate legacy batch_pins -> profile_pins once if legacy table exists
    const legacyTable = this.sql
      .exec("SELECT name FROM sqlite_master WHERE type='table' AND name='batch_pins'")
      .toArray();
    if (legacyTable.length > 0) {
      const existingNewCount = this.sql.exec('SELECT COUNT(*) AS c FROM profile_pins').one().c;
      if (existingNewCount === 0) {
        const legacyRows = this.sql.exec('SELECT * FROM batch_pins').toArray();
        for (const r of legacyRows) {
          this.sql.exec(
            `INSERT OR IGNORE INTO profile_pins
             (id, profile_id, batch_no, region_id, region_name, pou_id, pou_name, course_id, course_name, from_date, to_date, batch_time, open_for, last_seats, alert_on_any_change, alert_on_reopen, created_at, updated_at)
             VALUES (?, 'admin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            `admin::${r.batch_no}`,
            r.batch_no,
            r.region_id,
            r.region_name,
            r.pou_id,
            r.pou_name,
            r.course_id,
            r.course_name,
            r.from_date,
            r.to_date,
            r.batch_time,
            r.open_for,
            r.last_seats,
            r.alert_on_any_change,
            r.alert_on_reopen,
            r.created_at,
            r.updated_at,
          );
        }
      }
    }
  }

  getMeta(key) {
    const row = this.sql.exec('SELECT value FROM meta_kv WHERE key = ?', key).toArray()[0];
    return row ? row.value : null;
  }

  setMeta(key, value) {
    this.sql.exec(
      'INSERT INTO meta_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      String(value),
    );
  }

  getCachedPous(regionId, maxAgeMs = 86400000) {
    const raw = this.getMeta(`pous_cache_${regionId}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.cachedAt <= maxAgeMs && Array.isArray(parsed.pous) && parsed.pous.length) {
        return parsed;
      }
    } catch {
      // Ignore corrupt cache
    }
    return null;
  }

  setCachedPous(regionId, data) {
    this.setMeta(
      `pous_cache_${regionId}`,
      JSON.stringify({ ...data, cachedAt: Date.now() }),
    );
  }

  getCachedSpomList(key, maxAgeMs = 604800000) {
    const raw = this.getMeta(`spom_list_${key}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.cachedAt <= maxAgeMs && Array.isArray(parsed.items)) {
        return parsed.items;
      }
    } catch {
      // Ignore corrupt cache
    }
    return null;
  }

  setCachedSpomList(key, items) {
    this.setMeta(`spom_list_${key}`, JSON.stringify({ items, cachedAt: Date.now() }));
  }

  getCachedSpomAvailability(cityId, centreId = 'ALL', maxAgeMs = 90000) {
    const raw = this.getMeta(`spom_avail_${cityId}:${centreId}`);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return {
        ...parsed,
        fresh: Boolean(parsed.cachedAt && Date.now() - parsed.cachedAt <= maxAgeMs),
      };
    } catch {
      return null;
    }
  }

  setCachedSpomAvailability(cityId, centreId, centres, allCentres = []) {
    const cachedAt = Date.now();
    const nowIso = new Date(cachedAt).toISOString();
    for (const c of centres || []) {
      for (const d of c.dates || []) {
        this.upsertSpomSnapshot({
          snapKey: `${c.centreId}::${d.date}`,
          countryId: c.countryId || '1',
          stateId: c.stateId || '',
          cityId: String(cityId),
          cityName: c.cityName || '',
          centreId: String(c.centreId),
          centreName: c.centreName || '',
          address: c.address || '',
          examDate: d.date,
          totalSeats: Number(d.totalSeats ?? 0),
          slotCount: Number(d.slotCount ?? 0),
          openSlotCount: Number(d.openSlotCount ?? 0),
          nowIso,
        });
      }
    }
    this.setMeta(
      `spom_avail_${cityId}:${centreId}`,
      JSON.stringify({ centres, allCentres, cachedAt, fetchedAt: nowIso }),
    );
    return nowIso;
  }

  getCachedBatches(regionId, pouId, courseId, maxAgeMs = 90000) {
    const cacheKey = `batch_cache_${regionId}:${pouId}:${courseId}`;
    // A search can return fewer batches than the historical snapshots used by the poller.
    // Legacy timestamp-only entries cannot identify which batches were actually listed.
    const raw = this.getMeta(cacheKey);
    const cache = raw?.startsWith('{') ? JSON.parse(raw) : null;
    const cachedAt = cache?.cachedAt || null;
    const listed = cache ? new Set(cache.batchIds) : null;

    const rows = courseId === 'ALL'
      ? this.sql.exec(
          `SELECT batch_no AS batchNo, available_seats AS availableSeats, from_date AS fromDate,
                  to_date AS toDate, batch_time AS batchTime, pou_name AS pouName,
                  course_name AS courseName, open_for AS openFor, region_id AS regionId,
                  pou_id AS pouId, course_id AS courseId, updated_at AS updatedAt
           FROM batch_snapshots WHERE region_id = ? AND pou_id = ? ORDER BY batch_no`,
          String(regionId),
          String(pouId),
        ).toArray()
      : this.sql.exec(
          `SELECT batch_no AS batchNo, available_seats AS availableSeats, from_date AS fromDate,
                  to_date AS toDate, batch_time AS batchTime, pou_name AS pouName,
                  course_name AS courseName, open_for AS openFor, region_id AS regionId,
                  pou_id AS pouId, course_id AS courseId, updated_at AS updatedAt
           FROM batch_snapshots WHERE region_id = ? AND pou_id = ? AND course_id = ? ORDER BY batch_no`,
          String(regionId),
          String(pouId),
          String(courseId),
        ).toArray();

    return {
      batches: listed ? rows.filter(row => listed.has(row.batchNo)) : rows,
      cachedAt,
      fresh: Boolean(cachedAt && Date.now() - cachedAt <= maxAgeMs),
    };
  }

  cacheLiveBatches(regionId, pouId, courseId, batches) {
    const nowIso = new Date().toISOString();
    for (const b of batches) {
      this.upsertSnapshot({ ...b, regionId, pouId, courseId: b.courseId || courseId, nowIso });
    }
    this.setMeta(`batch_cache_${regionId}:${pouId}:${courseId}`, JSON.stringify({
      cachedAt: Date.now(),
      batchIds: batches.map(batch => batch.batchNo),
    }));
  }

  async getVapidKeys(envPub, envPriv, subject) {
    if (envPub && envPriv) {
      return { publicKey: envPub, privateKey: envPriv, subject };
    }
    const stored = this.getMeta('vapid_keys');
    if (stored) {
      const parsed = JSON.parse(stored);
      return { ...parsed, subject };
    }
    const generated = await generateVapidKeys();
    this.setMeta('vapid_keys', JSON.stringify(generated));
    return { ...generated, subject };
  }

  async registerStudentProfile({ handle, displayName = '', passcode, currentProfileId }) {
    const cleanHandle = normalizeHandle(handle);
    if (!cleanHandle) {
      throw new Error('Username must be 3–24 characters (letters, numbers, ., _, -)');
    }
    const existingHandle = this.sql
      .exec('SELECT handle FROM student_profiles WHERE handle = ?', cleanHandle)
      .toArray()[0];
    if (existingHandle) {
      throw new Error('That username is already taken. Sign in or pick another.');
    }

    const pinHash = await hashPasscode(passcode);
    let profileId = currentProfileId && /^[a-zA-Z0-9_-]{4,48}$/.test(currentProfileId)
      ? currentProfileId
      : `stu_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;

    // Ensure profileId isn't already bound to another handle
    const claimed = this.sql
      .exec('SELECT handle FROM student_profiles WHERE profile_id = ?', profileId)
      .toArray()[0];
    if (claimed) {
      profileId = `stu_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
    }

    const nowIso = new Date().toISOString();
    const cleanName = String(displayName || '').trim().slice(0, 40) || cleanHandle;
    this.sql.exec(
      `INSERT INTO student_profiles (handle, display_name, pin_hash, profile_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      cleanHandle,
      cleanName,
      pinHash,
      profileId,
      nowIso,
      nowIso,
    );

    return { handle: cleanHandle, displayName: cleanName, profileId };
  }

  async loginStudentProfile({ handle, passcode }) {
    const cleanHandle = normalizeHandle(handle);
    if (!cleanHandle) {
      throw new Error('Invalid username or passcode');
    }
    const row = this.sql
      .exec('SELECT handle, display_name, pin_hash, profile_id FROM student_profiles WHERE handle = ?', cleanHandle)
      .toArray()[0];
    if (!row) {
      throw new Error('Invalid username or passcode');
    }
    const ok = await verifyPasscode(passcode, row.pin_hash);
    if (!ok) {
      throw new Error('Invalid username or passcode');
    }
    this.sql.exec('UPDATE student_profiles SET updated_at = ? WHERE handle = ?', new Date().toISOString(), cleanHandle);
    return { handle: row.handle, displayName: row.display_name, profileId: row.profile_id };
  }

  getProfileSummary(profileId) {
    const watches = this.sql
      .exec('SELECT * FROM city_watches WHERE profile_id = ? AND active = 1 ORDER BY created_at DESC', profileId)
      .toArray();
    const pins = this.sql
      .exec('SELECT * FROM profile_pins WHERE profile_id = ? ORDER BY created_at DESC', profileId)
      .toArray()
      .map((p) => {
        if (p.from_date && p.to_date && p.batch_time && p.course_name && p.pou_name) {
          return p;
        }
        const snap = this.sql
          .exec(
            'SELECT pou_name, course_name, from_date, to_date, batch_time, open_for FROM batch_snapshots WHERE batch_no = ?',
            p.batch_no,
          )
          .toArray()[0];
        return snap
          ? {
              ...p,
              pou_name: p.pou_name || snap.pou_name || '',
              course_name: p.course_name || snap.course_name || '',
              from_date: p.from_date || snap.from_date || '',
              to_date: p.to_date || snap.to_date || '',
              batch_time: p.batch_time || snap.batch_time || '',
              open_for: p.open_for || snap.open_for || 'General',
            }
          : p;
      });
    const spomWatches = this.sql
      .exec('SELECT * FROM spom_watches WHERE profile_id = ? AND active = 1 ORDER BY created_at DESC', profileId)
      .toArray()
      .map((w) => {
        const snaps = w.centre_id === 'ALL'
          ? this.sql
              .exec(
                'SELECT exam_date, total_seats, centre_name FROM spom_snapshots WHERE city_id = ?',
                w.city_id,
              )
              .toArray()
          : this.sql
              .exec(
                'SELECT exam_date, total_seats, centre_name FROM spom_snapshots WHERE centre_id = ?',
                w.centre_id,
              )
              .toArray();
        const openSnaps = snaps.filter((s) => Number(s.total_seats ?? 0) > 0);
        const totalOpenSeats = openSnaps.reduce((acc, s) => acc + Number(s.total_seats || 0), 0);
        return {
          ...w,
          open_dates_count: openSnaps.length,
          total_open_seats: totalOpenSeats,
          tracked_dates_count: snaps.length,
        };
      });
    return { watches, pins, spomWatches };
  }

  getDashboardState(profileId, envBotToken, envDefaultChatId) {
    const pid = profileId || 'admin';
    const { watches, pins, spomWatches } = this.getProfileSummary(pid);

    const allAlerts = this.sql
      .exec('SELECT * FROM alert_events ORDER BY id DESC LIMIT 100')
      .toArray();
    const alerts = allAlerts.filter((a) => {
      try {
        const matched = JSON.parse(a.matched_profiles_json || '[]');
        return matched.includes(pid);
      } catch {
        return false;
      }
    }).slice(0, 35);

    const tgLinkedRow = this.sql
      .exec('SELECT chat_id FROM telegram_subscribers WHERE profile_id = ? AND active = 1 LIMIT 1', pid)
      .toArray()[0];

    const ntfyRow = this.sql
      .exec('SELECT topic, active FROM ntfy_subscribers WHERE profile_id = ? LIMIT 1', pid)
      .toArray()[0] || null;

    const storedBotToken = this.getMeta('tg_bot_token');
    const storedBotUser = this.getMeta('tg_bot_username') || '';
    const storedDefaultChat = this.getMeta('tg_default_chat_id') || '';
    const storedChannelUrl = this.getMeta('tg_channel_url') || '';

    const profileRow = this.sql
      .exec('SELECT handle, display_name FROM student_profiles WHERE profile_id = ? LIMIT 1', pid)
      .toArray()[0] || null;

    return {
      profileId: pid,
      profile: profileRow ? { handle: profileRow.handle, displayName: profileRow.display_name } : null,
      watches,
      pins,
      spomWatches,
      alerts,
      stats: {
        watchCount: watches.length,
        pinCount: pins.length,
        spomWatchCount: spomWatches.length,
        lastPollAt: this.getMeta('last_poll_at') || null,
        lastPollStatus: this.getMeta('last_poll_status') || 'idle',
        lastPollMessage: this.getMeta('last_poll_message') || 'Auto-checking batches',
      },
      telegram: {
        configured: Boolean(envBotToken || storedBotToken),
        botUsername: storedBotUser,
        defaultChatId: envDefaultChatId || storedDefaultChat,
        channelUrl: storedChannelUrl,
        linkedToProfile: Boolean(tgLinkedRow),
        menuUpdated: this.getMeta('tg_menu_revision') === 'private-alerts-v1',
      },
      ntfy: {
        topic: ntfyRow?.topic || '',
        active: Boolean(ntfyRow?.active),
      },
    };
  }

  addCityWatch(profileId, rule, initialBatches = []) {
    const pid = profileId || 'admin';
    const id = `${pid}::${rule.regionId}:${rule.pouId}:${rule.courseId}`;
    const nowIso = new Date().toISOString();
    const seeded = initialBatches ? 1 : 0;

    this.sql.exec(
      `INSERT INTO city_watches (id, profile_id, region_id, region_name, pou_id, pou_name, course_id, course_name, seeded, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(id) DO UPDATE SET
         region_name = excluded.region_name,
         pou_name = excluded.pou_name,
         course_name = excluded.course_name,
         active = 1,
         seeded = MAX(city_watches.seeded, excluded.seeded)`,
      id,
      pid,
      String(rule.regionId),
      rule.regionName,
      String(rule.pouId),
      rule.pouName,
      String(rule.courseId),
      rule.courseName,
      seeded,
      nowIso,
    );

    if (Array.isArray(initialBatches)) {
      for (const b of initialBatches) {
        this.upsertSnapshot({
          ...b,
          regionId: String(rule.regionId),
          pouId: String(rule.pouId),
          courseId: String(b.courseId || rule.courseId),
          nowIso,
        });
      }
    }

    return this.sql.exec('SELECT * FROM city_watches WHERE id = ?', id).one();
  }

  removeCityWatch(profileId, watchId) {
    const pid = profileId || 'admin';
    const existing = this.sql
      .exec('SELECT * FROM city_watches WHERE id = ? AND profile_id = ?', watchId, pid)
      .toArray()[0] || null;
    this.sql.exec('DELETE FROM city_watches WHERE id = ? AND profile_id = ?', watchId, pid);
    return { deleted: watchId, watch: existing };
  }

  upsertSpomSnapshot(s) {
    const nowIso = s.nowIso || s.updatedAt || new Date().toISOString();
    const snapKey = s.snapKey || `${s.centreId}::${s.examDate}`;
    this.sql.exec(
      `INSERT INTO spom_snapshots
       (snap_key, country_id, state_id, city_id, city_name, centre_id, centre_name, address, exam_date, total_seats, slot_count, open_slot_count, first_seen_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(snap_key) DO UPDATE SET
         country_id = excluded.country_id,
         state_id = excluded.state_id,
         city_id = excluded.city_id,
         city_name = CASE WHEN excluded.city_name != '' THEN excluded.city_name ELSE spom_snapshots.city_name END,
         centre_name = CASE WHEN excluded.centre_name != '' THEN excluded.centre_name ELSE spom_snapshots.centre_name END,
         address = CASE WHEN excluded.address != '' THEN excluded.address ELSE spom_snapshots.address END,
         total_seats = excluded.total_seats,
         slot_count = excluded.slot_count,
         open_slot_count = excluded.open_slot_count,
         updated_at = excluded.updated_at`,
      snapKey,
      String(s.countryId || '1'),
      String(s.stateId || ''),
      String(s.cityId || ''),
      s.cityName || '',
      String(s.centreId),
      s.centreName || '',
      s.address || '',
      s.examDate,
      Number(s.totalSeats ?? 0),
      Number(s.slotCount ?? 0),
      Number(s.openSlotCount ?? 0),
      s.firstSeenAt || nowIso,
      nowIso,
    );
  }

  addSpomWatch(profileId, rule, initialCentres = null) {
    const pid = profileId || 'admin';
    const centreId = String(rule.centreId || 'ALL');
    const id = `${pid}::spom::${rule.cityId}:${centreId}`;
    const nowIso = new Date().toISOString();
    const seeded = Array.isArray(initialCentres) ? 1 : 0;

    this.sql.exec(
      `INSERT INTO spom_watches
       (id, profile_id, country_id, country_name, state_id, state_name, city_id, city_name, centre_id, centre_name, seeded, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(id) DO UPDATE SET
         country_id = excluded.country_id,
         country_name = excluded.country_name,
         state_id = excluded.state_id,
         state_name = excluded.state_name,
         city_name = excluded.city_name,
         centre_name = excluded.centre_name,
         active = 1,
         seeded = MAX(spom_watches.seeded, excluded.seeded)`,
      id,
      pid,
      String(rule.countryId || '1'),
      rule.countryName || 'India',
      String(rule.stateId || ''),
      rule.stateName || '',
      String(rule.cityId),
      rule.cityName || `City ${rule.cityId}`,
      centreId,
      rule.centreName || (centreId === 'ALL' ? 'All Test Centres' : `Centre ${centreId}`),
      seeded,
      nowIso,
    );

    if (Array.isArray(initialCentres)) {
      for (const c of initialCentres) {
        for (const d of c.dates || []) {
          this.upsertSpomSnapshot({
            snapKey: `${c.centreId}::${d.date}`,
            countryId: String(rule.countryId || '1'),
            stateId: String(rule.stateId || ''),
            cityId: String(rule.cityId),
            cityName: rule.cityName || '',
            centreId: String(c.centreId),
            centreName: c.centreName || '',
            address: c.address || '',
            examDate: d.date,
            totalSeats: Number(d.totalSeats ?? 0),
            slotCount: Number(d.slotCount ?? 0),
            openSlotCount: Number(d.openSlotCount ?? 0),
            nowIso,
          });
        }
      }
    }

    return this.sql.exec('SELECT * FROM spom_watches WHERE id = ?', id).one();
  }

  removeSpomWatch(profileId, watchId) {
    const pid = profileId || 'admin';
    const existing = this.sql
      .exec('SELECT * FROM spom_watches WHERE id = ? AND profile_id = ?', watchId, pid)
      .toArray()[0] || null;
    this.sql.exec('DELETE FROM spom_watches WHERE id = ? AND profile_id = ?', watchId, pid);
    return { deleted: watchId, watch: existing };
  }

  upsertSnapshot(b) {
    const nowIso = b.nowIso || new Date().toISOString();
    this.sql.exec(
      `INSERT INTO batch_snapshots
       (batch_no, region_id, pou_id, pou_name, course_id, course_name, available_seats, from_date, to_date, batch_time, open_for, first_seen_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(batch_no) DO UPDATE SET
         available_seats = excluded.available_seats,
         pou_name = excluded.pou_name,
         course_name = excluded.course_name,
         from_date = excluded.from_date,
         to_date = excluded.to_date,
         batch_time = excluded.batch_time,
         open_for = excluded.open_for,
         updated_at = excluded.updated_at`,
      b.batchNo,
      String(b.regionId),
      String(b.pouId),
      b.pouName || '',
      String(b.courseId || ''),
      b.courseName || '',
      Number(b.availableSeats ?? 0),
      b.fromDate || '',
      b.toDate || '',
      b.batchTime || '',
      b.openFor || 'General',
      b.firstSeenAt || nowIso,
      nowIso,
    );
  }

  pinBatch(profileId, pin) {
    const pid = profileId || 'admin';
    const id = `${pid}::${pin.batchNo}`;
    const nowIso = new Date().toISOString();
    this.sql.exec(
      `INSERT INTO profile_pins
       (id, profile_id, batch_no, region_id, region_name, pou_id, pou_name, course_id, course_name, from_date, to_date, batch_time, open_for, last_seats, alert_on_any_change, alert_on_reopen, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         pou_name = COALESCE(NULLIF(excluded.pou_name, ''), profile_pins.pou_name),
         course_name = COALESCE(NULLIF(excluded.course_name, ''), profile_pins.course_name),
         from_date = COALESCE(NULLIF(excluded.from_date, ''), profile_pins.from_date),
         to_date = COALESCE(NULLIF(excluded.to_date, ''), profile_pins.to_date),
         batch_time = COALESCE(NULLIF(excluded.batch_time, ''), profile_pins.batch_time),
         open_for = COALESCE(NULLIF(excluded.open_for, ''), profile_pins.open_for),
         last_seats = excluded.last_seats,
         alert_on_any_change = excluded.alert_on_any_change,
         alert_on_reopen = excluded.alert_on_reopen,
         updated_at = excluded.updated_at`,
      id,
      pid,
      pin.batchNo,
      String(pin.regionId),
      pin.regionName || '',
      String(pin.pouId),
      pin.pouName || '',
      String(pin.courseId),
      pin.courseName || '',
      pin.fromDate || '',
      pin.toDate || '',
      pin.batchTime || '',
      pin.openFor || 'General',
      Number(pin.availableSeats ?? pin.lastSeats ?? 0),
      pin.alertOnAnyChange === false ? 0 : 1,
      pin.alertOnReopen === false ? 0 : 1,
      nowIso,
      nowIso,
    );

    this.upsertSnapshot({
      ...pin,
      availableSeats: Number(pin.availableSeats ?? pin.lastSeats ?? 0),
      nowIso,
    });

    return this.sql.exec('SELECT * FROM profile_pins WHERE id = ?', id).one();
  }

  unpinBatch(profileId, batchNo) {
    const pid = profileId || 'admin';
    const existing = this.sql
      .exec('SELECT * FROM profile_pins WHERE profile_id = ? AND batch_no = ?', pid, batchNo)
      .toArray()[0] || null;
    this.sql.exec('DELETE FROM profile_pins WHERE profile_id = ? AND batch_no = ?', pid, batchNo);
    return { deleted: batchNo, pin: existing };
  }

  savePushSubscription({ profileId, endpoint, p256dh, auth, scope, label = '' }) {
    const pid = profileId || 'admin';
    const nowIso = new Date().toISOString();
    const id = crypto.randomUUID();
    const scopeJson = JSON.stringify(scope || { mode: 'profile' });

    this.sql.exec(
      `INSERT INTO push_subscriptions (id, profile_id, endpoint, p256dh, auth, scope_json, label, created_at, last_sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '')
       ON CONFLICT(endpoint) DO UPDATE SET
         profile_id = excluded.profile_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         scope_json = excluded.scope_json,
         label = excluded.label`,
      id,
      pid,
      endpoint,
      p256dh,
      auth,
      scopeJson,
      label,
      nowIso,
    );
    return { ok: true, endpoint, profileId: pid };
  }

  removePushSubscription(endpoint) {
    this.sql.exec('DELETE FROM push_subscriptions WHERE endpoint = ?', endpoint);
    return { ok: true };
  }

  getPushSubscriptions() {
    return this.sql
      .exec('SELECT * FROM push_subscriptions')
      .toArray()
      .map((row) => ({
        ...row,
        scope: JSON.parse(row.scope_json || '{"mode":"profile"}'),
      }));
  }

  setTelegramConfig({ botToken, botUsername, defaultChatId, channelUrl }) {
    if (botToken !== undefined) this.setMeta('tg_bot_token', botToken);
    if (botUsername !== undefined) this.setMeta('tg_bot_username', botUsername);
    if (defaultChatId !== undefined) this.setMeta('tg_default_chat_id', defaultChatId);
    if (channelUrl !== undefined) this.setMeta('tg_channel_url', channelUrl);
    return { ok: true };
  }

  getTelegramRuntime(envBotToken, envDefaultChatId) {
    return {
      botToken: envBotToken || this.getMeta('tg_bot_token') || '',
      botUsername: this.getMeta('tg_bot_username') || '',
      defaultChatId: envDefaultChatId || this.getMeta('tg_default_chat_id') || '',
      // Preserve the existing public ntfy topic setting independently of DM delivery.
      publicNtfyAdminOnly: this.getMeta('tg_channel_mode') === 'admin',
      subscribers: this.sql
        .exec('SELECT chat_id, profile_id FROM telegram_subscribers WHERE active = 1')
        .toArray(),
    };
  }

  saveProfileNtfy(profileId, topic, active = true) {
    const pid = profileId || 'admin';
    const nowIso = new Date().toISOString();
    const id = `ntfy::${pid}`;
    const existing = this.sql
      .exec('SELECT action_token FROM ntfy_subscribers WHERE profile_id = ? LIMIT 1', pid)
      .toArray()[0];
    const token = existing?.action_token || crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    this.sql.exec(
      `INSERT INTO ntfy_subscribers (id, profile_id, topic, action_token, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(profile_id) DO UPDATE SET
         topic = CASE WHEN excluded.topic != '' THEN excluded.topic ELSE ntfy_subscribers.topic END,
         action_token = CASE WHEN ntfy_subscribers.action_token != '' THEN ntfy_subscribers.action_token ELSE excluded.action_token END,
         active = excluded.active,
         updated_at = excluded.updated_at`,
      id,
      pid,
      topic || '',
      token,
      active ? 1 : 0,
      nowIso,
      nowIso,
    );
    return this.sql
      .exec('SELECT profile_id, topic, action_token, active FROM ntfy_subscribers WHERE profile_id = ?', pid)
      .one();
  }

  disableProfileNtfy(profileId) {
    const pid = profileId || 'admin';
    const nowIso = new Date().toISOString();
    this.sql.exec('UPDATE ntfy_subscribers SET active = 0, updated_at = ? WHERE profile_id = ?', nowIso, pid);
    return { ok: true, profileId: pid, active: false };
  }

  getActiveNtfySubscribers() {
    const rows = this.sql
      .exec('SELECT profile_id, topic, action_token FROM ntfy_subscribers WHERE active = 1')
      .toArray();
    return rows.map((row) => {
      if (row.action_token) return row;
      const token = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      this.sql.exec('UPDATE ntfy_subscribers SET action_token = ? WHERE profile_id = ?', token, row.profile_id);
      return { ...row, action_token: token };
    });
  }

  verifyNtfyActionToken(profileId, topic, token) {
    const row = this.sql
      .exec(
        'SELECT profile_id, topic, action_token, active FROM ntfy_subscribers WHERE profile_id = ? AND topic = ? AND active = 1 LIMIT 1',
        profileId,
        topic,
      )
      .toArray()[0];
    if (!row || !row.action_token || row.action_token !== token) return false;
    return true;
  }

  registerTelegramSubscriber({ chatId, profileId = '', label = '', scope = { mode: 'profile' } }) {
    const nowIso = new Date().toISOString();
    this.sql.exec(
      `INSERT INTO telegram_subscribers (chat_id, profile_id, label, scope_json, active, created_at)
       VALUES (?, ?, ?, ?, 1, ?)
       ON CONFLICT(chat_id) DO UPDATE SET
         profile_id = CASE WHEN excluded.profile_id != '' THEN excluded.profile_id ELSE telegram_subscribers.profile_id END,
         label = excluded.label,
         scope_json = excluded.scope_json,
         active = 1`,
      String(chatId),
      profileId,
      label,
      JSON.stringify(scope),
      nowIso,
    );
    return { ok: true, chatId: String(chatId), profileId };
  }

  getTelegramSubscriberByChatId(chatId, includePaused = false) {
    const activeOnly = includePaused ? '' : ' AND active = 1';
    return this.sql
      .exec('SELECT * FROM telegram_subscribers WHERE chat_id = ?' + activeOnly, String(chatId))
      .toArray()[0] || null;
  }

  getTelegramSubscribersByProfile(profileId) {
    return this.sql
      .exec('SELECT * FROM telegram_subscribers WHERE profile_id = ? AND active = 1', String(profileId))
      .toArray();
  }

  pauseTelegramSubscriber(chatId) {
    this.sql.exec('UPDATE telegram_subscribers SET active = 0 WHERE chat_id = ?', String(chatId));
  }

  removeTelegramSubscriber(chatId) {
    this.sql.exec('DELETE FROM telegram_subscribers WHERE chat_id = ?', String(chatId));
    return { ok: true };
  }

  getPollPlan() {
    const watches = this.sql
      .exec('SELECT * FROM city_watches WHERE active = 1')
      .toArray();
    const pins = this.sql
      .exec('SELECT * FROM profile_pins')
      .toArray();

    // Deduplicate: multiple students watching same city+course still poll ICAI only once
    const groupMap = new Map();
    const ensureGroup = (regionId, pouId) => {
      const gk = `${regionId}:${pouId}`;
      if (!groupMap.has(gk)) {
        groupMap.set(gk, {
          regionId: String(regionId),
          pouId: String(pouId),
          courseIds: new Set(),
        });
      }
      return groupMap.get(gk);
    };

    for (const w of watches) {
      const g = ensureGroup(w.region_id, w.pou_id);
      if (w.course_id === 'ALL') {
        for (const c of COURSES) g.courseIds.add(c.id);
      } else {
        g.courseIds.add(String(w.course_id));
      }
    }

    for (const p of pins) {
      const g = ensureGroup(p.region_id, p.pou_id);
      g.courseIds.add(String(p.course_id));
    }

    return Array.from(groupMap.values()).map((g) => ({
      regionId: g.regionId,
      pouId: g.pouId,
      courseIds: Array.from(g.courseIds),
    }));
  }

  applyPollResults(batchesByTarget) {
    const nowIso = new Date().toISOString();
    const cityWatches = this.sql
      .exec('SELECT * FROM city_watches WHERE active = 1')
      .toArray();
    const batchPins = this.sql
      .exec('SELECT * FROM profile_pins')
      .toArray();
    const snapshots = this.sql
      .exec('SELECT batch_no, available_seats, first_seen_at FROM batch_snapshots')
      .toArray();

    const snapshotsMap = new Map(snapshots.map((s) => [s.batch_no, s]));

    const result = detectBatchEvents({
      batchesByTarget,
      cityWatches,
      batchPins,
      snapshotsMap,
      nowIso,
    });

    for (const s of result.snapshotUpdates) {
      this.upsertSnapshot(s);
    }

    for (const p of result.pinUpdates) {
      this.sql.exec(
        'UPDATE profile_pins SET last_seats = ?, updated_at = ? WHERE id = ?',
        p.lastSeats,
        p.updatedAt,
        p.id,
      );
    }

    for (const wid of result.seededWatchIds) {
      this.sql.exec('UPDATE city_watches SET seeded = 1 WHERE id = ?', wid);
    }

    const insertedEvents = [];
    for (const ev of result.events) {
      const msg = `${ev.eventType}: ${ev.batchNo} (${ev.pouName}) — ${ev.prevSeats !== null ? `${ev.prevSeats} -> ` : ''}${ev.newSeats} seats`;
      const res = this.sql.exec(
        `INSERT INTO alert_events (event_type, batch_no, pou_name, course_name, prev_seats, new_seats, message, matched_profiles_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id`,
        ev.eventType,
        ev.batchNo,
        ev.pouName || '',
        ev.courseName || '',
        ev.prevSeats,
        ev.newSeats,
        msg,
        JSON.stringify(ev.matchedProfileIds || []),
        ev.createdAt,
      ).one();
      insertedEvents.push({ ...ev, id: res.id });
    }

    return insertedEvents;
  }

  getSpomPollPlan() {
    const watches = this.sql
      .exec('SELECT * FROM spom_watches WHERE active = 1')
      .toArray();

    const byCity = new Map();
    for (const w of watches) {
      const cid = String(w.city_id);
      if (!byCity.has(cid)) {
        byCity.set(cid, {
          countryId: String(w.country_id || '1'),
          stateId: String(w.state_id || ''),
          stateName: w.state_name || '',
          cityId: cid,
          cityName: w.city_name || '',
          allCentres: false,
          centreIds: new Set(),
        });
      }
      const entry = byCity.get(cid);
      if (w.centre_id === 'ALL') {
        entry.allCentres = true;
      } else {
        entry.centreIds.add(String(w.centre_id));
      }
    }

    return Array.from(byCity.values()).map((g) => ({
      countryId: g.countryId,
      stateId: g.stateId,
      stateName: g.stateName,
      cityId: g.cityId,
      cityName: g.cityName,
      allCentres: g.allCentres,
      centreIds: g.allCentres ? ['ALL'] : Array.from(g.centreIds),
    }));
  }

  applySpomPollResults(centresByCity) {
    const nowIso = new Date().toISOString();
    const spomWatches = this.sql
      .exec('SELECT * FROM spom_watches WHERE active = 1')
      .toArray();
    const snapshots = this.sql
      .exec('SELECT snap_key, total_seats, slot_count, open_slot_count, first_seen_at FROM spom_snapshots')
      .toArray();

    const spomSnapshotsMap = new Map(snapshots.map((s) => [s.snap_key, s]));

    const result = detectSpomEvents({
      centresByCity,
      spomWatches,
      spomSnapshotsMap,
      nowIso,
    });

    for (const s of result.snapshotUpdates) {
      this.upsertSpomSnapshot(s);
    }

    for (const wid of result.seededWatchIds) {
      this.sql.exec('UPDATE spom_watches SET seeded = 1 WHERE id = ?', wid);
    }

    const insertedEvents = [];
    for (const ev of result.events) {
      const displayBatch = `${ev.centreName} · ${ev.examDate}`;
      const msg = `${ev.eventType}: ${ev.centreName} (${ev.cityName} · ${ev.examDate}) — ${ev.prevSeats !== null ? `${ev.prevSeats} -> ` : ''}${ev.newSeats} seats`;
      const res = this.sql.exec(
        `INSERT INTO alert_events (event_type, batch_no, pou_name, course_name, prev_seats, new_seats, message, matched_profiles_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id`,
        ev.eventType,
        displayBatch,
        `SPOM · ${ev.cityName || ''}`,
        `SPOM Exam (${ev.slotCount || 0} slot${ev.slotCount === 1 ? '' : 's'})`,
        ev.prevSeats,
        ev.newSeats,
        msg,
        JSON.stringify(ev.matchedProfileIds || []),
        ev.createdAt,
      ).one();
      insertedEvents.push({ ...ev, id: res.id });
    }

    return insertedEvents;
  }

  markAlertDelivery(eventId, pushSent, tgSent) {
    this.sql.exec(
      'UPDATE alert_events SET push_sent = ?, tg_sent = ? WHERE id = ?',
      pushSent,
      tgSent,
      eventId,
    );
  }

  recordPollStatus(status, message) {
    this.setMeta('last_poll_at', new Date().toISOString());
    this.setMeta('last_poll_status', status);
    this.setMeta('last_poll_message', message);
  }
}
