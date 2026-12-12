import {
  COURSES,
  REGIONS,
  ICAI_URL,
  fetchPous,
  fetchBatchesForList,
} from './icai.js';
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
  const existing = await store.getTelegramSubscriberByChatId(chatId);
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
  const text = [
    '📡 <b>ICAI Batch Monitor</b>',
    '',
    `📌 <b>Currently Monitoring:</b> ${summary.pins.length} batch(es) <i>(seat change alerts)</i>`,
    `🏙️ <b>Monitoring Batches in City:</b> ${summary.watches.length} city rule(s) <i>(new batch launch alerts)</i>`,
    '',
    'Choose an option below to set up or manage your alerts:',
  ].join('\n');

  const keyboard = [
    [{ text: '🔍 Find Batches & Set Alerts', callback_data: 'w:reg' }],
    [{ text: `📋 Currently Monitoring (${summary.pins.length}) & Cities (${summary.watches.length})`, callback_data: 'm:list' }],
    [{ text: '🌐 Open Website Dashboard (Synced)', url: syncUrl }],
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
          ? '✓ Monitoring New Batches in This City'
          : '🔔 Alert Me for New Batches in This City',
        callback_data: `w:addc:${regionId}:${pouId}:${courseId}`,
      },
    ],
  ];

  if (!batches.length) {
    lines.push('<i>No batches listed right now. Tap "Alert Me for New Batches in This City" above to get notified the instant ICAI opens one!</i>');
  } else {
    const shown = batches.slice(0, 8);
    shown.forEach((b, idx) => {
      const seats = Number(b.availableSeats ?? 0);
      const dates = b.fromDate ? `${escapeTgHtml(b.fromDate)}${b.toDate ? ` – ${escapeTgHtml(b.toDate)}` : ''}` : '';
      const schedule = [
        dates ? `🗓 ${dates}` : '',
        b.batchTime ? `⏰ ${escapeTgHtml(b.batchTime)}` : '',
        b.openFor ? escapeTgHtml(b.openFor) : '',
      ].filter(Boolean).join(' · ');
      lines.push(
        `${idx + 1}. <code>${escapeTgHtml(b.batchNo)}</code> — <b>${seats} seats</b>${schedule ? `\n   ${schedule}` : ''}`,
      );

      const pinned = pinnedSet.has(b.batchNo);
      keyboard.push([
        {
          text: pinned ? `✓ Currently Monitoring ${b.batchNo} (${seats} seats)` : `📌 Monitor Seats: ${b.batchNo} (${seats} left)`,
          callback_data: `w:pin:${regionId}:${pouId}:${courseId}:${idx}`,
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
    { text: '📋 Currently Monitoring', callback_data: 'm:list' },
    { text: '🏠 Main Menu', callback_data: 'm:home' },
  ]);

  return { text: lines.join('\n'), reply_markup: { inline_keyboard: keyboard } };
}

function buildListView(summary, originUrl, profileId) {
  const parts = ['📋 <b>Your Active Alerts</b>'];
  const keyboard = [];

  if (summary.pins.length) {
    parts.push('\n📌 <b>Currently Monitoring (Seat Change Alerts)</b>');
    for (const p of summary.pins) {
      const dates = p.from_date ? `${escapeTgHtml(p.from_date)}${p.to_date ? ` – ${escapeTgHtml(p.to_date)}` : ''}` : '';
      const loc = [
        p.pou_name ? escapeTgHtml(p.pou_name) : '',
        p.course_name ? escapeTgHtml(p.course_name) : '',
      ].filter(Boolean).join(' · ');
      const schedule = [
        dates ? `🗓 ${dates}` : '',
        p.batch_time ? `⏰ ${escapeTgHtml(p.batch_time)}` : '',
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
  } else {
    parts.push('\n📌 <b>Currently Monitoring:</b> <i>No specific batches selected yet</i>');
  }

  if (summary.watches.length) {
    parts.push('\n🏙️ <b>Monitoring Batches in City (New Launch Alerts)</b>');
    for (const w of summary.watches) {
      parts.push(`• <b>${escapeTgHtml(w.pou_name)}</b> — Alerts when new ${escapeTgHtml(w.course_name)} batches open`);
      keyboard.push([
        {
          text: `🗑️ Stop City Alert: ${w.pou_name} (${courseShortFor(w.course_id)})`,
          callback_data: `d:w:${w.region_id}:${w.pou_id}:${w.course_id}`,
        },
      ]);
    }
  } else {
    parts.push('\n🏙️ <b>Monitoring Batches in City:</b> <i>No cities selected yet</i>');
  }

  keyboard.push([
    { text: '🔍 Find Batches / Add City', callback_data: 'w:reg' },
    { text: '🏠 Main Menu', callback_data: 'm:home' },
  ]);
  keyboard.push([{ text: '🌐 Open Synced Website', url: `${originUrl}/?p=${encodeURIComponent(profileId)}` }]);

  return { text: parts.join('\n'), reply_markup: { inline_keyboard: keyboard } };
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
    const messageId = cb.message?.message_id;
    const dataStr = String(cb.data || '');
    const label = cb.from?.username || cb.from?.first_name || `Chat ${chatId}`;

    if (!tg.botToken || !userId || !chatId) return;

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

    const pid = await ensureTelegramProfile(store, chatId, userId, label);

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
      const [, , regionId, pouId, courseId, idxStr] = dataStr.split(':');
      const idx = Number(idxStr);
      const pous = await getPousCached(store, regionId, icaiUrl);
      const pouName = pous.find((p) => p.id === pouId)?.name || `City ${pouId}`;
      const batches = await getBatchesCachedOrLive(store, regionId, pouId, courseId, icaiUrl, false);
      const batch = batches[idx];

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

  // 2. Handle Slash Commands (/start, /watch, /list, /stop)
  const msg = update.message || update.channel_post;
  if (!msg?.chat?.id || msg.chat.type === 'channel' || !tg.botToken) return;

  const chatId = String(msg.chat.id);
  const userId = msg.from?.id || chatId;
  const text = String(msg.text || '').trim();
  const label = msg.chat.username || msg.chat.first_name || `Chat ${chatId}`;

  if (text.startsWith('/stop')) {
    await store.removeTelegramSubscriber(chatId);
    await sendTelegramMessage(tg.botToken, chatId, '🔕 Unsubscribed from personal ICAI Batch Monitor alerts.\n\nSend /start anytime to reactivate.');
    return;
  }

  // Extract optional deep-link profile param on /start (ignore reserved entry tags like "channel")
  const rawStartParam = text.startsWith('/start') ? text.slice('/start'.length).trim() : '';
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

  const pid = await ensureTelegramProfile(store, chatId, userId, label, validParam);

  if (text.startsWith('/watch')) {
    const view = buildRegionsView();
    await sendTelegramMessage(tg.botToken, chatId, view.text, { reply_markup: view.reply_markup });
    return;
  }

  if (text.startsWith('/list')) {
    const summary = await store.getProfileSummary(pid);
    const view = buildListView(summary, originUrl, pid);
    await sendTelegramMessage(tg.botToken, chatId, view.text, { reply_markup: view.reply_markup });
    return;
  }

  // Default /start (or any text): show interactive menu + current summary if deep-linked
  const summary = await store.getProfileSummary(pid);
  if (validParam && (summary.watches.length || summary.pins.length)) {
    await sendTelegramMessage(
      tg.botToken,
      chatId,
      formatTelegramSummary(summary, `${originUrl}/?p=${encodeURIComponent(pid)}`),
    );
  }
  const view = buildMainMenu(summary, originUrl, pid);
  await sendTelegramMessage(tg.botToken, chatId, view.text, { reply_markup: view.reply_markup });
}
