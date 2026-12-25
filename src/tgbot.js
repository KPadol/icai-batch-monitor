import { displayDate, displayTime } from '../public/finder.js';
import {
  COURSES,
  REGIONS,
  ICAI_URL,
  fetchPous,
  fetchBatchesForList,
} from './icai.js';
import {
  SPOM_INDIA_STATES,
  fetchSpomCities,
  fetchSpomCentres,
  fetchSpomCityAvailability,
} from './spom.js';
import {
  answerCallbackQuery,
  checkChannelMembership,
  editTelegramMessage,
  escapeTgHtml,
  sendTelegramMessage,
  shortHash8,
} from './notify.js';

function regionNameFor(regionId) {
  return REGIONS.find((r) => r.id === String(regionId))?.name || `Region ${regionId}`;
}

function courseNameFor(courseId) {
  if (String(courseId) === 'ALL') return 'All Courses';
  return COURSES.find((c) => c.id === String(courseId))?.name || `Course ${courseId}`;
}

function courseShortFor(courseId) {
  if (String(courseId) === 'ALL') return 'All Courses';
  return COURSES.find((c) => c.id === String(courseId))?.shortName || courseId;
}

async function getPousCached(store, regionId, icaiUrl) {
  const cached = await store.getCachedPous(regionId);
  if (cached?.pous?.length) return cached.pous;
  const data = await fetchPous(regionId, icaiUrl);
  await store.setCachedPous(regionId, data);
  return data.pous || [];
}

async function getBatchesCachedOrLive(store, regionId, pouId, courseId, icaiUrl, force = false) {
  const cached = await store.getCachedBatches(regionId, pouId, courseId);
  if (!force && cached.fresh) {
    return cached.batches;
  }
  const courseIds = courseId === 'ALL' ? COURSES.map((c) => c.id) : [String(courseId)];
  const { batchesByCourse } = await fetchBatchesForList(regionId, pouId, courseIds, icaiUrl);
  const batches = [];
  for (const cid of courseIds) {
    for (const b of batchesByCourse[cid] || []) {
      batches.push({ ...b, regionId, pouId, courseId: cid });
    }
  }
  await store.cacheLiveBatches(regionId, pouId, courseId, batches);
  return batches;
}

const RESERVED_START_PARAMS = new Set(['channel', 'setup', 'menu', 'welcome', 'start']);

export async function ensureTelegramProfile(store, chatId, userId, label, explicitProfileId = '') {
  if (
    explicitProfileId &&
    !RESERVED_START_PARAMS.has(explicitProfileId.toLowerCase()) &&
    /^[a-zA-Z0-9_-]{4,48}$/.test(explicitProfileId)
  ) {
    await store.registerTelegramSubscriber({
      chatId,
      profileId: explicitProfileId,
      label,
      scope: { mode: 'profile' },
    });
    return explicitProfileId;
  }
  const existing = await store.getTelegramSubscriberByChatId(chatId, true);
  if (existing?.profile_id) {
    await store.registerTelegramSubscriber({
      chatId,
      profileId: existing.profile_id,
      label,
      scope: { mode: 'profile' },
    });
    return existing.profile_id;
  }
  const autoProfile = `tg_${String(userId).replace(/[^a-zA-Z0-9_-]/g, '')}`;
  await store.registerTelegramSubscriber({
    chatId,
    profileId: autoProfile,
    label,
    scope: { mode: 'profile' },
  });
  return autoProfile;
}

function buildMainMenu(summary, originUrl, profileId) {
  const syncUrl = `${originUrl}/?p=${encodeURIComponent(profileId)}`;
  const spomCount = (summary.spomWatches || []).length;
  const text = [
    '📡 <b>ICAI Batch Monitor</b>',
    '',
    `<b>Your watchlist</b> · ${summary.pins.length} batches · ${summary.watches.length} cities · ${spomCount} SPOM`,
    '',
    'Watch a city for new batches or a batch for seat changes. For exams, choose SPOM.',
  ].join('\n');

  const keyboard = [
    [{ text: '🔍 Find batches', callback_data: 'w:reg' }, { text: '📅 SPOM exams', callback_data: 's:st:0' }],
    [{ text: `📋 My watchlist (${summary.pins.length + summary.watches.length + spomCount})`, callback_data: 'm:list' }],
    [{ text: '🌐 Open synced website', url: syncUrl }],
  ];
  return { text, reply_markup: { inline_keyboard: keyboard } };
}

function buildRegionsView() {
  const rows = [];
  for (let i = 0; i < REGIONS.length; i += 2) {
    rows.push(
      REGIONS.slice(i, i + 2).map((r) => ({
        text: r.name,
        callback_data: `w:pou:${r.id}:0`,
      })),
    );
  }
  rows.push([{ text: '⬅ Main Menu', callback_data: 'm:home' }]);
  return {
    text: '🌍 <b>Step 1/3 — Select Your Region</b>',
    reply_markup: { inline_keyboard: rows },
  };
}

function buildPousView(regionId, pous, page = 0) {
  const perPage = 10;
  const totalPages = Math.max(1, Math.ceil(pous.length / perPage));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const slice = pous.slice(safePage * perPage, (safePage + 1) * perPage);

  const rows = [];
  for (let i = 0; i < slice.length; i += 2) {
    rows.push(
      slice.slice(i, i + 2).map((p) => ({
        text: p.name,
        callback_data: `w:crs:${regionId}:${p.id}`,
      })),
    );
  }

  const nav = [];
  if (safePage > 0) nav.push({ text: '◀ Prev', callback_data: `w:pou:${regionId}:${safePage - 1}` });
  if (safePage < totalPages - 1) nav.push({ text: 'Next ▶', callback_data: `w:pou:${regionId}:${safePage + 1}` });
  if (nav.length) rows.push(nav);
  rows.push([{ text: '⬅ Regions', callback_data: 'w:reg' }]);

  return {
    text: `🏙️ <b>Step 2/3 — Select City (${escapeTgHtml(regionNameFor(regionId))})</b>\nPage ${safePage + 1} of ${totalPages}`,
    reply_markup: { inline_keyboard: rows },
  };
}

function buildCoursesView(regionId, pouId, pouName) {
  const rows = COURSES.map((c) => ([
    { text: c.name, callback_data: `w:view:${regionId}:${pouId}:${c.id}` },
  ]));
  rows.push([{ text: '⭐ All Courses in This City', callback_data: `w:view:${regionId}:${pouId}:ALL` }]);
  rows.push([{ text: '⬅ Cities', callback_data: `w:pou:${regionId}:0` }]);

  return {
    text: `📚 <b>Step 3/3 — Select Course (${escapeTgHtml(pouName)})</b>`,
    reply_markup: { inline_keyboard: rows },
  };
}

function buildBatchesView({ regionId, pouId, pouName, courseId, batches, summary }) {
  const watchId = `${summary.profileId}::${regionId}:${pouId}:${courseId}`;
  const isWatchingCity = summary.watches.some((w) => w.id === watchId);
  const pinnedSet = new Set(summary.pins.map((p) => p.batch_no));

  const lines = [
    `🏫 <b>${escapeTgHtml(pouName)}</b> — ${escapeTgHtml(courseNameFor(courseId))}`,
    '',
  ];

  const keyboard = [
    [
      {
        text: isWatchingCity
          ? '✓ Watching city · Tap to stop'
          : '🔔 Watch city for new batches',
        callback_data: `w:addc:${regionId}:${pouId}:${courseId}`,
      },
    ],
  ];

  if (!batches.length) {
    lines.push('<i>No batches listed right now. Watch this city to get notified when a batch opens.</i>');
  } else {
    const shown = batches.slice(0, 8);
    shown.forEach((b, idx) => {
      const seats = Number(b.availableSeats ?? 0);
      const dates = b.fromDate ? `${escapeTgHtml(displayDate(b.fromDate))}${b.toDate ? ` – ${escapeTgHtml(displayDate(b.toDate))}` : ''}` : '';
      const schedule = [
        dates ? `🗓 ${dates}` : '',
        b.batchTime ? `⏰ ${escapeTgHtml(displayTime(b.batchTime))}` : '',
        b.openFor ? escapeTgHtml(b.openFor) : '',
      ].filter(Boolean).join(' · ');
      lines.push(
        `${idx + 1}. <code>${escapeTgHtml(b.batchNo)}</code> — <b>${seats} seats</b>${schedule ? `\n   ${schedule}` : ''}`,
      );

      const pinned = pinnedSet.has(b.batchNo);
      keyboard.push([
        {
          text: pinned ? `✓ Watching ${idx + 1} · Tap to stop` : `📌 Watch batch ${idx + 1} · ${seats} seats`,
          callback_data: `w:pin:${regionId}:${pouId}:${courseId}:${shortHash8(b.batchNo)}`,
        },
      ]);
    });
    if (batches.length > 8) {
      lines.push(`\n<i>Showing first 8 of ${batches.length} batches.</i>`);
    }
  }

  keyboard.push([
    { text: '🔄 Refresh', callback_data: `w:ref:${regionId}:${pouId}:${courseId}` },
    { text: '⬅ Courses', callback_data: `w:crs:${regionId}:${pouId}` },
  ]);
  keyboard.push([
    { text: '📋 My watchlist', callback_data: 'm:list' },
    { text: '🏠 Main Menu', callback_data: 'm:home' },
  ]);

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboard } };
}

function buildListView(summary, originUrl, profileId) {
  const parts = ['📋 <b>My watchlist</b>'];
  const keyboard = [];

  if (summary.pins.length) {
    parts.push('\n📌 <b>Batch seats</b>');
    for (const p of summary.pins) {
      const dates = p.from_date ? `${escapeTgHtml(displayDate(p.from_date))}${p.to_date ? ` – ${escapeTgHtml(displayDate(p.to_date))}` : ''}` : '';
      const loc = [
        p.pou_name ? escapeTgHtml(p.pou_name) : '',
        p.course_name ? escapeTgHtml(p.course_name) : '',
      ].filter(Boolean).join(' · ');
      const schedule = [
        dates ? `🗓 ${dates}` : '',
        p.batch_time ? `⏰ ${escapeTgHtml(displayTime(p.batch_time))}` : '',
        p.open_for ? escapeTgHtml(p.open_for) : '',
      ].filter(Boolean).join(' · ');
      parts.push(
        `• <code>${escapeTgHtml(p.batch_no)}</code> — <b>${escapeTgHtml(p.last_seats ?? 0)} seats</b>${loc ? `\n  📍 ${loc}` : ''}${schedule ? `\n  ${schedule}` : ''}`,
      );
      keyboard.push([
        {
          text: `🗑️ Stop Monitoring ${p.batch_no}`,
          callback_data: `d:p:${shortHash8(p.batch_no)}`,
        },
      ]);
    }
  }

  if (summary.watches.length) {
    parts.push('\n🏙️ <b>New batches by city</b>');
    for (const w of summary.watches) {
      parts.push(`• <b>${escapeTgHtml(w.pou_name)}</b> — Alerts when new ${escapeTgHtml(w.course_name)} batches open`);
      keyboard.push([
        {
          text: `🗑️ Stop City Alert: ${w.pou_name} (${courseShortFor(w.course_id)})`,
          callback_data: `d:w:${w.region_id}:${w.pou_id}:${w.course_id}`,
        },
      ]);
    }
  }

  const spomWatches = summary.spomWatches || [];
  if (spomWatches.length) {
    parts.push('\n🗓️ <b>SPOM exams</b>');
    for (const s of spomWatches) {
      const openInfo = s.open_dates_count > 0
        ? `<b>${s.total_open_seats} seats</b> across ${s.open_dates_count} date(s)`
        : '<i>0 open seats currently</i>';
      parts.push(`• <b>${escapeTgHtml(s.city_name)}</b> — ${escapeTgHtml(s.centre_name)} (${openInfo})`);
      keyboard.push([
        {
          text: `🗑️ Stop SPOM: ${s.city_name} (${s.centre_id === 'ALL' ? 'All Centres' : s.centre_name.slice(0, 18)})`,
          callback_data: `d:s:${s.city_id}:${s.centre_id}`,
        },
      ]);
    }
  }

  if (!keyboard.length) parts.push('Your watchlist is empty. Choose a batch, city or SPOM centre to start.');
  keyboard.push([
    { text: '🔍 Find batches', callback_data: 'w:reg' },
    { text: '📅 SPOM exams', callback_data: 's:st:0' },
  ]);
  keyboard.push([{ text: '🏠 Main Menu', callback_data: 'm:home' }]);
  keyboard.push([{ text: '🌐 Open Synced Website', url: `${originUrl}/?p=${encodeURIComponent(profileId)}` }]);

  return { text: parts.join('\n'), reply_markup: { inline_keyboard: keyboard } };
}

function spomStateNameFor(stateId) {
  return SPOM_INDIA_STATES.find((s) => s.id === String(stateId))?.name || `State ${stateId}`;
}

async function getSpomCitiesCached(store, stateId, proxyOpts = {}) {
  const cached = await store.getCachedSpomList(`cities_${stateId}`);
  if (cached?.length) return cached;
  const cities = await fetchSpomCities(stateId, proxyOpts);
  await store.setCachedSpomList(`cities_${stateId}`, cities);
  return cities;
}

async function getSpomAvailabilityCachedOrLive(store, stateId, cityId, force = false, proxyOpts = {}) {
  if (!force) {
    const cached = await store.getCachedSpomAvailability(cityId, 'ALL');
    if (cached?.fresh && Array.isArray(cached.centres)) {
      return cached;
    }
  }
  const cityCentres = (await store.getCachedSpomList(`centres_${cityId}`)) || (await fetchSpomCentres(cityId, proxyOpts));
  await store.setCachedSpomList(`centres_${cityId}`, cityCentres);
  const live = await fetchSpomCityAvailability({ cityId, centreId: 'ALL', centres: cityCentres, ...proxyOpts });
  await store.setCachedSpomAvailability(
    cityId,
    'ALL',
    live.centres.map((c) => ({ ...c, countryId: '1', stateId })),
    live.allCentres,
  );
  return { centres: live.centres, allCentres: live.allCentres };
}

function buildSpomStatesView(page = 0) {
  const perPage = 10;
  const totalPages = Math.max(1, Math.ceil(SPOM_INDIA_STATES.length / perPage));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const slice = SPOM_INDIA_STATES.slice(safePage * perPage, (safePage + 1) * perPage);
  const rows = [];
  for (let i = 0; i < slice.length; i += 2) {
    rows.push(
      slice.slice(i, i + 2).map((s) => ({
        text: s.name,
        callback_data: `s:ct:${s.id}:0`,
      })),
    );
  }
  const nav = [];
  if (safePage > 0) nav.push({ text: '◀ Prev', callback_data: `s:st:${safePage - 1}` });
  if (safePage < totalPages - 1) nav.push({ text: 'Next ▶', callback_data: `s:st:${safePage + 1}` });
  if (nav.length) rows.push(nav);
  rows.push([{ text: '⬅ Main Menu', callback_data: 'm:home' }]);
  return {
    text: `🗓️ <b>SPOM Step 1/2 — Select State (India)</b>\nPage ${safePage + 1} of ${totalPages}\n<i>(International centres available on the website)</i>`,
    reply_markup: { inline_keyboard: rows },
  };
}

function buildSpomCitiesView(stateId, cities, page = 0) {
  const perPage = 10;
  const totalPages = Math.max(1, Math.ceil(cities.length / perPage));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const slice = cities.slice(safePage * perPage, (safePage + 1) * perPage);
  const rows = [];
  for (let i = 0; i < slice.length; i += 2) {
    rows.push(
      slice.slice(i, i + 2).map((c) => ({
        text: c.name,
        callback_data: `s:view:${stateId}:${c.id}`,
      })),
    );
  }
  const nav = [];
  if (safePage > 0) nav.push({ text: '◀ Prev', callback_data: `s:ct:${stateId}:${safePage - 1}` });
  if (safePage < totalPages - 1) nav.push({ text: 'Next ▶', callback_data: `s:ct:${stateId}:${safePage + 1}` });
  if (nav.length) rows.push(nav);
  rows.push([{ text: '⬅ States', callback_data: 's:st:0' }]);
  return {
    text: `🏙️ <b>SPOM Step 2/2 — Select City (${escapeTgHtml(spomStateNameFor(stateId))})</b>\nPage ${safePage + 1} of ${totalPages}`,
    reply_markup: { inline_keyboard: rows },
  };
}

function buildSpomCentresView({ stateId, cityId, cityName, centres, summary }) {
  const watchedSet = new Set((summary.spomWatches || []).map((w) => `${w.city_id}:${w.centre_id}`));
  const isWatchingCity = watchedSet.has(`${cityId}:ALL`);

  const lines = [
    `🗓️ <b>SPOM Exam Slots — ${escapeTgHtml(cityName)}</b>`,
    '',
  ];
  const keyboard = [
    [
      {
        text: isWatchingCity
          ? `✓ Monitoring All Centres in ${cityName}`
          : `🔔 Monitor All Centres in ${cityName}`,
        callback_data: `s:wa:${stateId}:${cityId}`,
      },
    ],
  ];

  if (!centres.length) {
    lines.push('<i>No SPOM test centres listed for this city right now.</i>');
  } else {
    centres.slice(0, 8).forEach((c, idx) => {
      const openDates = (c.dates || []).filter((d) => d.totalSeats > 0);
      const datePreview = openDates.length
        ? openDates.slice(0, 3).map((d) => `${displayDate(d.date)} (${d.totalSeats})`).join(', ')
        : ((c.dates || []).length ? `${c.dates.length} full date(s)` : 'No dates listed');
      lines.push(
        `${idx + 1}. <b>${escapeTgHtml(c.centreName)}</b> — <b>${c.totalSeats} seats</b>\n   <i>${escapeTgHtml(datePreview)}</i>`,
      );
      const watched = watchedSet.has(`${cityId}:${c.centreId}`);
      keyboard.push([
        {
          text: watched
            ? `✓ Monitoring ${c.centreName.slice(0, 26)}`
            : `📌 Monitor ${c.centreName.slice(0, 26)} (${c.totalSeats})`,
          callback_data: `s:wc:${stateId}:${cityId}:${c.centreId}`,
        },
      ]);
    });
  }

  keyboard.push([
    { text: '🔄 Refresh', callback_data: `s:ref:${stateId}:${cityId}` },
    { text: '⬅ Cities', callback_data: `s:ct:${stateId}:0` },
  ]);
  keyboard.push([
    { text: '📋 My watchlist', callback_data: 'm:list' },
    { text: '🏠 Main Menu', callback_data: 'm:home' },
  ]);

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboard } };
}

export async function handleTelegramWebhook({
  update,
  store,
  env,
  tg,
  originUrl,
  sanitizeProfileId,
  promptToJoinChannel,
  formatTelegramSummary,
}) {
  const icaiUrl = env.ICAI_URL || ICAI_URL;
  const channelUrl = await store.getMeta('tg_channel_url');

  // 1. Handle Inline Button Clicks
  if (update.callback_query) {
    const cb = update.callback_query;
    const userId = cb.from?.id;
    const chatId = String(cb.message?.chat?.id || userId || '');
    // Alert buttons open a new view so the original seat alert stays in the chat.
    const fromAlert = typeof cb.data === 'string' && cb.data.startsWith('a:');
    const messageId = fromAlert ? null : cb.message?.message_id;
    const dataStr = fromAlert ? cb.data.slice(2) : String(cb.data || '');
    const label = cb.from?.username || cb.from?.first_name || `Chat ${chatId}`;

    if (!tg.botToken || !userId || cb.message?.chat?.type !== 'private' || chatId !== String(userId)) return;

    // Enforce channel membership first
    if (tg.defaultChatId) {
      const mem = await checkChannelMembership(tg.botToken, tg.defaultChatId, userId);
      if (!mem.joined) {
        await answerCallbackQuery(tg.botToken, cb.id, 'Please join the channel first!', true);
        if (!dataStr.startsWith('verify:')) {
          await promptToJoinChannel(tg, channelUrl, chatId, '');
        }
        return;
      }
    }

    if (dataStr.startsWith('verify:')) {
      const param = dataStr.slice('verify:'.length).trim();
      const pid = await ensureTelegramProfile(store, chatId, userId, label, param);
      await answerCallbackQuery(tg.botToken, cb.id, 'Verified! Alerts activated.');
      const summary = await store.getProfileSummary(pid);
      const view = buildMainMenu(summary, originUrl, pid);
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    const subscriber = await store.getTelegramSubscriberByChatId(chatId);
    if (!subscriber?.profile_id) {
      await answerCallbackQuery(tg.botToken, cb.id, 'Send /start to resume alerts.', true);
      return;
    }
    const pid = subscriber.profile_id;

    if (dataStr === 'm:home') {
      await answerCallbackQuery(tg.botToken, cb.id);
      const summary = await store.getProfileSummary(pid);
      const view = buildMainMenu(summary, originUrl, pid);
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr === 'm:list') {
      await answerCallbackQuery(tg.botToken, cb.id);
      const summary = await store.getProfileSummary(pid);
      const view = buildListView(summary, originUrl, pid);
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr === 'w:reg') {
      await answerCallbackQuery(tg.botToken, cb.id);
      const view = buildRegionsView();
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('s:st:')) {
      const page = Number(dataStr.split(':')[2] || 0);
      await answerCallbackQuery(tg.botToken, cb.id);
      const view = buildSpomStatesView(page);
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    const proxyOpts = { proxyUrl: env?.SPOM_PROXY_URL || '', proxyKey: env?.SPOM_PROXY_KEY || '' };

    if (dataStr.startsWith('s:ct:')) {
      const [, , stateId, pageStr] = dataStr.split(':');
      await answerCallbackQuery(tg.botToken, cb.id, 'Loading SPOM cities…');
      const cities = await getSpomCitiesCached(store, stateId, proxyOpts);
      const view = buildSpomCitiesView(stateId, cities, Number(pageStr || 0));
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('s:view:') || dataStr.startsWith('s:ref:')) {
      const force = dataStr.startsWith('s:ref:');
      const [, , stateId, cityId] = dataStr.split(':');
      await answerCallbackQuery(tg.botToken, cb.id, force ? 'Refreshing SPOM slots…' : 'Checking SPOM centres…');
      const cities = await getSpomCitiesCached(store, stateId, proxyOpts);
      const cityName = cities.find((c) => c.id === cityId)?.name || `City ${cityId}`;
      const avail = await getSpomAvailabilityCachedOrLive(store, stateId, cityId, force, proxyOpts);
      const summary = await store.getProfileSummary(pid);
      const view = buildSpomCentresView({ stateId, cityId, cityName, centres: avail.centres || [], summary });
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('s:wa:')) {
      const [, , stateId, cityId] = dataStr.split(':');
      const cities = await getSpomCitiesCached(store, stateId, proxyOpts);
      const cityName = cities.find((c) => c.id === cityId)?.name || `City ${cityId}`;
      const avail = await getSpomAvailabilityCachedOrLive(store, stateId, cityId, false, proxyOpts);
      const watchId = `${pid}::spom::${cityId}:ALL`;
      const summaryBefore = await store.getProfileSummary(pid);
      const already = (summaryBefore.spomWatches || []).some((w) => w.id === watchId);
      if (already) {
        await store.removeSpomWatch(pid, watchId);
        await answerCallbackQuery(tg.botToken, cb.id, `Stopped SPOM watch for ${cityName}`);
      } else {
        await store.addSpomWatch(
          pid,
          {
            countryId: '1',
            countryName: 'India',
            stateId,
            stateName: spomStateNameFor(stateId),
            cityId,
            cityName,
            centreId: 'ALL',
            centreName: 'All Test Centres',
          },
          avail.centres || [],
        );
        await answerCallbackQuery(tg.botToken, cb.id, `Monitoring all SPOM centres in ${cityName}!`);
      }
      const summary = await store.getProfileSummary(pid);
      const view = buildSpomCentresView({ stateId, cityId, cityName, centres: avail.centres || [], summary });
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('s:wc:')) {
      const [, , stateId, cityId, centreId] = dataStr.split(':');
      const cities = await getSpomCitiesCached(store, stateId, proxyOpts);
      const cityName = cities.find((c) => c.id === cityId)?.name || `City ${cityId}`;
      const avail = await getSpomAvailabilityCachedOrLive(store, stateId, cityId, false, proxyOpts);
      const centre = (avail.centres || []).find((c) => String(c.centreId) === String(centreId));
      const watchId = `${pid}::spom::${cityId}:${centreId}`;
      const summaryBefore = await store.getProfileSummary(pid);
      const already = (summaryBefore.spomWatches || []).some((w) => w.id === watchId);
      if (already) {
        await store.removeSpomWatch(pid, watchId);
        await answerCallbackQuery(tg.botToken, cb.id, 'Stopped centre monitor.');
      } else {
        await store.addSpomWatch(
          pid,
          {
            countryId: '1',
            countryName: 'India',
            stateId,
            stateName: spomStateNameFor(stateId),
            cityId,
            cityName,
            centreId,
            centreName: centre?.centreName || `Centre ${centreId}`,
          },
          centre ? [centre] : [],
        );
        await answerCallbackQuery(tg.botToken, cb.id, `Monitoring ${centre?.centreName || 'centre'}!`);
      }
      const summary = await store.getProfileSummary(pid);
      const view = buildSpomCentresView({ stateId, cityId, cityName, centres: avail.centres || [], summary });
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('d:s:')) {
      const [, , cityId, centreId] = dataStr.split(':');
      await store.removeSpomWatch(pid, `${pid}::spom::${cityId}:${centreId}`);
      await answerCallbackQuery(tg.botToken, cb.id, 'SPOM monitor removed.');
      const summary = await store.getProfileSummary(pid);
      const view = buildListView(summary, originUrl, pid);
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('w:pou:')) {
      const [, , regionId, pageStr] = dataStr.split(':');
      await answerCallbackQuery(tg.botToken, cb.id, 'Loading cities…');
      const pous = await getPousCached(store, regionId, icaiUrl);
      const view = buildPousView(regionId, pous, Number(pageStr || 0));
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('w:crs:')) {
      const [, , regionId, pouId] = dataStr.split(':');
      await answerCallbackQuery(tg.botToken, cb.id);
      const pous = await getPousCached(store, regionId, icaiUrl);
      const pouName = pous.find((p) => p.id === pouId)?.name || `City ${pouId}`;
      const view = buildCoursesView(regionId, pouId, pouName);
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('w:view:') || dataStr.startsWith('w:ref:')) {
      const force = dataStr.startsWith('w:ref:');
      const [, , regionId, pouId, courseId] = dataStr.split(':');
      await answerCallbackQuery(tg.botToken, cb.id, force ? 'Refreshing live seats…' : 'Fetching batches…');
      const pous = await getPousCached(store, regionId, icaiUrl);
      const pouName = pous.find((p) => p.id === pouId)?.name || `City ${pouId}`;
      const batches = await getBatchesCachedOrLive(store, regionId, pouId, courseId, icaiUrl, force);
      const summary = { ...(await store.getProfileSummary(pid)), profileId: pid };
      const view = buildBatchesView({ regionId, pouId, pouName, courseId, batches, summary });
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('w:addc:')) {
      const [, , regionId, pouId, courseId] = dataStr.split(':');
      const pous = await getPousCached(store, regionId, icaiUrl);
      const pouName = pous.find((p) => p.id === pouId)?.name || `City ${pouId}`;
      const batches = await getBatchesCachedOrLive(store, regionId, pouId, courseId, icaiUrl, false);
      const watchId = `${pid}::${regionId}:${pouId}:${courseId}`;
      const summaryBefore = await store.getProfileSummary(pid);
      const already = summaryBefore.watches.some((w) => w.id === watchId);

      if (already) {
        await store.removeCityWatch(pid, watchId);
        await answerCallbackQuery(tg.botToken, cb.id, `Removed watch for ${pouName}`);
      } else {
        await store.addCityWatch(
          pid,
          {
            regionId,
            regionName: regionNameFor(regionId),
            pouId,
            pouName,
            courseId,
            courseName: courseNameFor(courseId),
          },
          batches,
        );
        await answerCallbackQuery(tg.botToken, cb.id, `Now watching ${pouName}!`);
      }

      const summary = { ...(await store.getProfileSummary(pid)), profileId: pid };
      const view = buildBatchesView({ regionId, pouId, pouName, courseId, batches, summary });
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('w:pin:')) {
      const [, , regionId, pouId, courseId, batchHash] = dataStr.split(':');

      const pous = await getPousCached(store, regionId, icaiUrl);
      const pouName = pous.find((p) => p.id === pouId)?.name || `City ${pouId}`;
      const batches = await getBatchesCachedOrLive(store, regionId, pouId, courseId, icaiUrl, false);
      const batch = batches.find(b => shortHash8(b.batchNo) === batchHash);

      if (!batch) {
        await answerCallbackQuery(tg.botToken, cb.id, 'Batch list changed — refreshing…', true);
      } else {
        const summaryBefore = await store.getProfileSummary(pid);
        const already = summaryBefore.pins.some((p) => p.batch_no === batch.batchNo);
        if (already) {
          await store.unpinBatch(pid, batch.batchNo);
          await answerCallbackQuery(tg.botToken, cb.id, `Stopped monitoring ${batch.batchNo}`);
        } else {
          await store.pinBatch(pid, {
            ...batch,
            regionId,
            regionName: regionNameFor(regionId),
            pouId,
            pouName: batch.pouName || pouName,
            courseId: batch.courseId || courseId,
          });
          await answerCallbackQuery(tg.botToken, cb.id, `Monitoring ${batch.batchNo}!`);
        }
      }

      const summary = { ...(await store.getProfileSummary(pid)), profileId: pid };
      const view = buildBatchesView({ regionId, pouId, pouName, courseId, batches, summary });
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('d:w:')) {
      const [, , regionId, pouId, courseId] = dataStr.split(':');
      await store.removeCityWatch(pid, `${pid}::${regionId}:${pouId}:${courseId}`);
      await answerCallbackQuery(tg.botToken, cb.id, 'City watch removed.');
      const summary = await store.getProfileSummary(pid);
      const view = buildListView(summary, originUrl, pid);
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    if (dataStr.startsWith('d:p:')) {
      const hash = dataStr.slice('d:p:'.length);
      const summaryBefore = await store.getProfileSummary(pid);
      const match = summaryBefore.pins.find((p) => shortHash8(p.batch_no) === hash);
      if (match) {
        await store.unpinBatch(pid, match.batch_no);
        await answerCallbackQuery(tg.botToken, cb.id, `Removed ${match.batch_no}`);
      } else {
        await answerCallbackQuery(tg.botToken, cb.id);
      }
      const summary = await store.getProfileSummary(pid);
      const view = buildListView(summary, originUrl, pid);
      await editTelegramMessage(tg.botToken, chatId, messageId, view.text, { reply_markup: view.reply_markup });
      return;
    }

    await answerCallbackQuery(tg.botToken, cb.id);
    return;
  }

  // 2. Handle private chat commands
  const msg = update.message;
  if (!msg?.chat?.id || msg.chat.type !== 'private' || !tg.botToken) return;
  if (msg.from?.id && msg.from.id !== msg.chat.id) return;

  const chatId = String(msg.chat.id);
  const userId = msg.from?.id || chatId;
  const text = String(msg.text || '').trim();
  const label = msg.chat.username || msg.chat.first_name || `Chat ${chatId}`;

  const command = text.split(/\s/, 1)[0].split('@')[0].toLowerCase();
  if (command === '/stop') {
    await store.pauseTelegramSubscriber(chatId);
    await sendTelegramMessage(tg.botToken, chatId, '🔕 Telegram alerts paused. Your watchlist is saved.\nSend /start to resume.');
    return;
  }

  if (command === '/help') {
    await sendTelegramMessage(tg.botToken, chatId, [
      '<b>ICAI Batch Monitor</b>',
      '',
      '/start — Activate alerts or link your website profile',
      '/menu — Open the main menu',
      '/watch — Choose a region, city and course. Watch a city for new batches or a batch for seat changes.',
      '/spom — Watch an exam city or test centre',
      '/list — Review or remove watches',
      '/stop — Pause Telegram alerts. Send /start to resume.',
      '',
      'Use Check seats on an alert to refresh availability. Register through the ICAI portal.',
    ].join('\n'));
    return;
  }

  // Extract optional deep-link profile param on /start (ignore reserved entry tags like "channel")
  const rawStartParam = command === '/start' ? text.split(/\s+/, 2)[1] || '' : '';
  const validParam =
    rawStartParam &&
    !RESERVED_START_PARAMS.has(rawStartParam.toLowerCase()) &&
    /^[a-zA-Z0-9_-]{4,48}$/.test(rawStartParam)
      ? sanitizeProfileId(rawStartParam)
      : '';

  if (tg.defaultChatId) {
    const mem = await checkChannelMembership(tg.botToken, tg.defaultChatId, userId);
    if (!mem.joined) {
      await promptToJoinChannel(tg, channelUrl, chatId, validParam);
      return;
    }
  }

  const existing = command === '/start' ? null : await store.getTelegramSubscriberByChatId(chatId);
  if (!existing?.profile_id && command !== '/start') {
    await sendTelegramMessage(tg.botToken, chatId, 'Send /start to activate alerts or /help for instructions.');
    return;
  }
  const pid = command === '/start'
    ? await ensureTelegramProfile(store, chatId, userId, label, validParam)
    : existing.profile_id;

  if (command === '/watch') {
    const view = buildRegionsView();
    await sendTelegramMessage(tg.botToken, chatId, view.text, { reply_markup: view.reply_markup });
    return;
  }

  if (command === '/spom') {
    const view = buildSpomStatesView(0);
    await sendTelegramMessage(tg.botToken, chatId, view.text, { reply_markup: view.reply_markup });
    return;
  }

  if (command === '/list') {
    const summary = await store.getProfileSummary(pid);
    const view = buildListView(summary, originUrl, pid);
    await sendTelegramMessage(tg.botToken, chatId, view.text, { reply_markup: view.reply_markup });
    return;
  }

  if (command !== '/start' && command !== '/menu') {
    await sendTelegramMessage(tg.botToken, chatId, 'Use /menu to open your watchlist or /help for commands.');
    return;
  }
  // /start and /menu show the interactive menu.
  const summary = await store.getProfileSummary(pid);
  if (validParam && (summary.watches.length || summary.pins.length || summary.spomWatches?.length)) {
    await sendTelegramMessage(
      tg.botToken,
      chatId,
      formatTelegramSummary(summary, `${originUrl}/?p=${encodeURIComponent(pid)}`),
    );
  }
  const view = buildMainMenu(summary, originUrl, pid);
  await sendTelegramMessage(tg.botToken, chatId, view.text, { reply_markup: view.reply_markup });
}
