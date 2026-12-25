import {
  COURSES,
  REGIONS,
  ICAI_URL,
  fetchPous,
  fetchBatchesForList,
} from './icai.js';
import {
  SPOM_COUNTRIES,
  SPOM_INDIA_STATES,
  SPOM_URL,
  fetchSpomStates,
  fetchSpomCities,
  fetchSpomCentres,
  fetchSpomCityAvailability,
  fetchSpomTimeSlots,
} from './spom.js';
import {
  formatAlertContent,
  formatBatchDetailsLines,
  escapeTgHtml,
  matchesSubscriberScope,
  isPrivateTelegramChat,
  privateAlertRecipients,
  telegramAlertButtons,
  sendWebPushAlert,
  sendTelegramMessage,
  checkChannelMembership,
  fetchTelegramBotInfo,
  setTelegramWebhook,
  setTelegramCommands,
  normalizeNtfyTopic,
  buildNtfyActionUrls,
  buildNtfyWelcomeNotice,
  buildNtfyListNotice,
  sendNtfyAlert,
  sendNtfyNotice,
} from './notify.js';
import { displayDate, displayTime } from '../public/finder.js';
import { handleTelegramWebhook } from './tgbot.js';
import { MonitorStore } from './store.js';

export { MonitorStore };

function getStore(env) {
  const id = env.MONITOR_STORE.idFromName('global-icai-monitor');
  return env.MONITOR_STORE.get(id);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function spomProxyOpts(env) {
  return {
    proxyUrl: env?.SPOM_PROXY_URL || '',
    proxyKey: env?.SPOM_PROXY_KEY || '',
  };
}

function resolvePublicOrigin(env, urlOrigin = '') {
  if (urlOrigin && !urlOrigin.includes('.workers.dev')) return urlOrigin;
  return env.PUBLIC_URL || 'https://icai-batch-monitor.pages.dev';
}

export function sanitizeProfileId(raw) {
  const val = String(raw || '').trim();
  if (/^[a-zA-Z0-9_-]{4,48}$/.test(val)) return val;
  return 'default';
}

function getProfileId(request, url) {
  const fromHeader = request.headers.get('X-Profile-Id');
  const fromQuery = url.searchParams.get('profile');
  return sanitizeProfileId(fromHeader || fromQuery || 'default');
}

export function isAuthorizedAdmin(request, env) {
  const expected = env?.ADMIN_KEY;
  if (!expected || typeof expected !== 'string' || expected.length < 4) {
    return false;
  }
  const provided = request.headers.get('X-Admin-Key') || '';
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

function adminForbidden(env) {
  if (!env?.ADMIN_KEY) {
    return json({ error: 'Admin access locked. Set ADMIN_KEY via: npx wrangler secret put ADMIN_KEY' }, 403);
  }
  return json({ error: 'Invalid admin key' }, 401);
}

function courseNameFor(courseId) {
  if (String(courseId) === 'ALL') return 'All ICITSS / AICITSS Courses';
  return COURSES.find((c) => c.id === String(courseId))?.name || `Course ${courseId}`;
}

function formatTelegramSummary(summary, originUrl) {
  const parts = ['✅ <b>Connected to Your ICAI Batch Monitor</b>'];

  if (summary.pins.length) {
    parts.push('\n📌 <b>Currently Monitoring (Seat Change Alerts)</b>');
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
    }
  } else {
    parts.push('\n📌 <b>Currently Monitoring:</b> <i>No specific batches selected yet</i>');
  }

  if (summary.watches.length) {
    parts.push('\n🏙️ <b>Watching new batches</b>');
    for (const w of summary.watches) {
      parts.push(`• <b>${escapeTgHtml(w.pou_name)}</b> — Alerts when new ${escapeTgHtml(w.course_name)} batches open`);
    }
  } else {
    parts.push('\n🏙️ <b>Monitoring Batches in City:</b> <i>No cities selected yet</i>');
  }

  const spomWatches = summary.spomWatches || [];
  if (spomWatches.length) {
    parts.push('\n🗓️ <b>SPOM Exam Monitor (Slot Alerts)</b>');
    for (const s of spomWatches) {
      const openInfo = s.open_dates_count > 0
        ? `${s.total_open_seats} seats (${s.open_dates_count} date${s.open_dates_count === 1 ? '' : 's'})`
        : '0 open seats right now';
      parts.push(`• <b>${escapeTgHtml(s.city_name)}</b> — ${escapeTgHtml(s.centre_name)} (${escapeTgHtml(openInfo)})`);
    }
  }

  parts.push(`\n🔗 <a href="${originUrl}">Open Website</a> • /watch · /spom · /list · /stop`);
  return parts.join('\n');
}

function resolveChannelLink(tg, storedChannelUrl) {
  if (storedChannelUrl) return storedChannelUrl;
  if (tg.defaultChatId && tg.defaultChatId.startsWith('@')) {
    return `https://t.me/${tg.defaultChatId.slice(1)}`;
  }
  return '';
}

async function promptToJoinChannel(tg, storedChannelUrl, chatId, profileId = '') {
  const channelLink = resolveChannelLink(tg, storedChannelUrl);
  const buttons = [];
  if (channelLink) {
    buttons.push([{ text: `📢 Join ${tg.defaultChatId || 'Alert Channel'}`, url: channelLink }]);
  }
  buttons.push([{ text: '✅ I Joined — Verify & Activate', callback_data: `verify:${profileId || ''}` }]);

  await sendTelegramMessage(
    tg.botToken,
    chatId,
    [
      '🔒 <b>Channel Membership Required</b>',
      '',
      `Please join ${tg.defaultChatId ? `<b>${escapeTgHtml(tg.defaultChatId)}</b>` : 'our official channel'} first to activate personal bot alerts.`,
      '',
      '1. Tap <b>Join</b> below',
      '2. Come back and tap <b>I Joined — Verify &amp; Activate</b>',
    ].join('\n'),
    { reply_markup: { inline_keyboard: buttons } },
  );
}

async function notifyProfileTelegram(store, env, profileId, htmlText) {
  const tg = await store.getTelegramRuntime(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
  if (!tg.botToken) return;
  const subs = await store.getTelegramSubscribersByProfile(profileId);
  if (!subs.length) return;
  await Promise.all(
    subs.filter(s => isPrivateTelegramChat(s.chat_id)).map(async (s) => {
      if (tg.defaultChatId) {
        const mem = await checkChannelMembership(tg.botToken, tg.defaultChatId, s.chat_id);
        if (!mem.joined && (mem.status === 'left' || mem.status === 'kicked')) {
          return;
        }
      }
      await sendTelegramMessage(tg.botToken, s.chat_id, htmlText);
    }),
  );
}

function jsonCors(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}

function buildPollGroupsFromItems(watches = [], pins = []) {
  const grouped = new Map();
  for (const w of watches) {
    const key = `${w.region_id}:${w.pou_id}`;
    if (!grouped.has(key)) grouped.set(key, { regionId: w.region_id, pouId: w.pou_id, courseSet: new Set() });
    if (w.course_id === 'ALL') {
      COURSES.forEach((c) => grouped.get(key).courseSet.add(c.id));
    } else {
      grouped.get(key).courseSet.add(w.course_id);
    }
  }
  for (const p of pins) {
    const key = `${p.region_id}:${p.pou_id}`;
    if (!grouped.has(key)) grouped.set(key, { regionId: p.region_id, pouId: p.pou_id, courseSet: new Set() });
    grouped.get(key).courseSet.add(p.course_id);
  }
  return Array.from(grouped.values()).map((g) => ({
    regionId: g.regionId,
    pouId: g.pouId,
    courseIds: Array.from(g.courseSet),
  }));
}

export async function dispatchPollEvents(store, env, events) {
  if (!events.length) return;
  const vapidKeys = await store.getVapidKeys(
    env.VAPID_PUBLIC_KEY,
    env.VAPID_PRIVATE_KEY,
    env.VAPID_SUBJECT || 'mailto:alerts@icai-batch-monitor.local',
  );
  const pushSubs = await store.getPushSubscriptions();
  const tg = await store.getTelegramRuntime(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
  const ntfySubs = await store.getActiveNtfySubscribers();
  const ntfyBaseUrl = env.NTFY_BASE_URL || 'https://ntfy.sh';
  const ntfyToken = env.NTFY_TOKEN || '';
  const publicNtfyTopic = normalizeNtfyTopic(env.NTFY_TOPIC || '');
  const publicOrigin = resolvePublicOrigin(env);

  for (const ev of events) {
    const { pushPayload, telegramHtml } = formatAlertContent(ev);
    let pushSent = 0;
    let tgSent = 0;

    await Promise.all(
      pushSubs
        .filter((sub) => matchesSubscriberScope(sub.scope, ev, sub.profile_id))
        .map(async (sub) => {
          const res = await sendWebPushAlert(sub, pushPayload, vapidKeys);
          if (res.ok) pushSent++;
          if (res.expired) await store.removePushSubscription(sub.endpoint);
        }),
    );

    const matchedSet = new Set(ev.matchedProfileIds || []);
    const sentNtfyTopics = new Set();
    const ntfyTargets = ntfySubs
      .filter((sub) => sub.topic && matchedSet.has(sub.profile_id))
      .map((sub) => ({
        topic: sub.topic,
        manageUrl: `${publicOrigin}/?p=${encodeURIComponent(sub.profile_id)}`,
        actionUrls: buildNtfyActionUrls({
          publicOrigin,
          profileId: sub.profile_id,
          topic: sub.topic,
          actionToken: sub.action_token,
        }),
      }));
    if (publicNtfyTopic && (!tg.publicNtfyAdminOnly || matchedSet.has('admin'))) {
      ntfyTargets.push({ topic: publicNtfyTopic, manageUrl: publicOrigin, actionUrls: null });
    }
    for (const target of ntfyTargets) {
      if (sentNtfyTopics.has(target.topic)) continue;
      sentNtfyTopics.add(target.topic);
      const res = await sendNtfyAlert({
        topic: target.topic,
        event: ev,
        manageUrl: target.manageUrl,
        actionUrls: target.actionUrls,
        token: ntfyToken,
        baseUrl: ntfyBaseUrl,
      });
      if (res.ok) pushSent++;
    }

    if (tg.botToken) {
      // The configured channel is used for membership checks only during delivery.
      // Match profiles even if a legacy subscriber has a broad scope.
      for (const chatId of privateAlertRecipients(tg.subscribers, matchedSet)) {
        if (tg.defaultChatId) {
          const mem = await checkChannelMembership(tg.botToken, tg.defaultChatId, chatId);
          if (!mem.joined && (mem.status === 'left' || mem.status === 'kicked')) {
            continue;
          }
        }
        const res = await sendTelegramMessage(tg.botToken, chatId, telegramHtml, {
          reply_markup: telegramAlertButtons(ev),
        });
        if (res.ok) tgSent++;
      }
    }

    await store.markAlertDelivery(ev.id, pushSent, tgSent);
  }
}

async function enrichSpomTimeSlots(spomEvents, maxLookups = 4) {
  let fetched = 0;
  for (const ev of spomEvents) {
    if (fetched >= maxLookups) break;
    if (!ev.newSeats || ev.newSeats <= 0 || !ev.examDate || !ev.centreId || !ev.cityId || !ev.stateId) continue;
    fetched++;
    try {
      ev.timeSlots = await fetchSpomTimeSlots({
        countryId: ev.countryId || '1',
        stateId: ev.stateId,
        cityId: ev.cityId,
        centreId: ev.centreId,
        examDate: ev.examDate,
        ...spomProxyOpts(env),
      });
    } catch {
      // Non-fatal: still alert with total seats for the date
    }
  }
}

// Refresh the menu once per revision, including bots configured before this release.
export async function syncTelegramMenu(store, env) {
  const key = 'tg_menu_revision';
  const revision = 'private-alerts-v1';
  if (await store.getMeta(key) === revision) return;
  const tg = await store.getTelegramRuntime(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
  if (tg.botToken && await setTelegramCommands(tg.botToken)) {
    await store.setMeta(key, revision);
  }
}

export async function runPollCycle(env) {
  const store = getStore(env);
  const plan = await store.getPollPlan();
  const spomPlan = await store.getSpomPollPlan();

  if (!plan.length && !spomPlan.length) {
    await store.recordPollStatus('idle', 'No active batch or SPOM monitors');
    return { checkedGroups: 0, batchesSeen: 0, spomCitiesChecked: 0, spomCentresSeen: 0, alertsTriggered: 0 };
  }

  const batchesByTarget = [];
  let batchesSeen = 0;
  const errors = [];

  for (const group of plan) {
    try {
      const { batchesByCourse } = await fetchBatchesForList(
        group.regionId,
        group.pouId,
        group.courseIds,
        env.ICAI_URL || ICAI_URL,
      );
      for (const courseId of group.courseIds) {
        const list = batchesByCourse[courseId] || [];
        batchesSeen += list.length;
        batchesByTarget.push({
          regionId: group.regionId,
          pouId: group.pouId,
          courseId,
          courseName: courseNameFor(courseId),
          batches: list,
        });
      }
    } catch (err) {
      errors.push(`${group.regionId}:${group.pouId} -> ${err?.message || String(err)}`);
    }
  }

  const events = plan.length ? await store.applyPollResults(batchesByTarget) : [];
  await dispatchPollEvents(store, env, events);

  const centresByCity = [];
  let spomCentresSeen = 0;
  for (const spomGroup of spomPlan) {
    try {
      let cachedCentres = await store.getCachedSpomList(`centres_${spomGroup.cityId}`);
      if (!cachedCentres?.length) {
        cachedCentres = await fetchSpomCentres(spomGroup.cityId, spomProxyOpts(env));
        await store.setCachedSpomList(`centres_${spomGroup.cityId}`, cachedCentres);
      }
      const targetList = spomGroup.allCentres
        ? cachedCentres
        : cachedCentres.filter((c) => spomGroup.centreIds.includes(String(c.id)));
      const { centres } = await fetchSpomCityAvailability({
        cityId: spomGroup.cityId,
        centreId: 'ALL',
        centres: targetList,
        ...spomProxyOpts(env),
      });
      spomCentresSeen += centres.length;
      centresByCity.push({
        countryId: spomGroup.countryId,
        stateId: spomGroup.stateId,
        stateName: spomGroup.stateName,
        cityId: spomGroup.cityId,
        cityName: spomGroup.cityName,
        centres,
      });
    } catch (err) {
      errors.push(`SPOM ${spomGroup.cityName || spomGroup.cityId} -> ${err?.message || String(err)}`);
    }
  }

  const spomEvents = centresByCity.length ? await store.applySpomPollResults(centresByCity) : [];
  if (spomEvents.length) {
    await enrichSpomTimeSlots(spomEvents, 4);
    await dispatchPollEvents(store, env, spomEvents);
  }

  const totalAlerts = events.length + spomEvents.length;
  const summary = errors.length
    ? `Checked ${plan.length} ICAI (${batchesSeen} batches) + ${spomPlan.length} SPOM (${spomCentresSeen} centres); ${errors.length} error(s): ${errors[0]}`
    : `Checked ${plan.length} ICAI (${batchesSeen} batches) + ${spomPlan.length} SPOM (${spomCentresSeen} centres), ${totalAlerts} alert(s)`;

  await store.recordPollStatus(errors.length ? 'partial_error' : 'ok', summary);

  return {
    checkedGroups: plan.length,
    batchesSeen,
    spomCitiesChecked: spomPlan.length,
    spomCentresSeen,
    alertsTriggered: totalAlerts,
    errors,
  };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/api/health') {
      return json({ ok: true, time: new Date().toISOString() });
    }

    const store = getStore(env);

    try {
      if (path === '/api/meta' && request.method === 'GET') {
        const vapid = await store.getVapidKeys(
          env.VAPID_PUBLIC_KEY,
          env.VAPID_PRIVATE_KEY,
          env.VAPID_SUBJECT || 'mailto:alerts@icai-batch-monitor.local',
        );
        return json({
          regions: REGIONS,
          courses: COURSES,
          icaiUrl: env.ICAI_URL || ICAI_URL,
          spomUrl: SPOM_URL,
          spomCountries: SPOM_COUNTRIES,
          spomIndiaStates: SPOM_INDIA_STATES,
          vapidPublicKey: vapid.publicKey,
        });
      }

      if (path === '/api/state' && request.method === 'GET') {
        const profileId = getProfileId(request, url);
        const state = await store.getDashboardState(
          profileId,
          env.TELEGRAM_BOT_TOKEN,
          env.TELEGRAM_CHAT_ID,
        );
        return json(state);
      }

      if (path === '/api/profile/register' && request.method === 'POST') {
        const body = await request.json();
        const currentProfileId = getProfileId(request, url);
        const profile = await store.registerStudentProfile({
          handle: body.handle,
          displayName: body.displayName,
          passcode: body.passcode,
          currentProfileId: currentProfileId !== 'default' ? currentProfileId : undefined,
        });
        return json({ profile });
      }

      if (path === '/api/profile/login' && request.method === 'POST') {
        const body = await request.json();
        const profile = await store.loginStudentProfile({
          handle: body.handle,
          passcode: body.passcode,
        });
        return json({ profile });
      }

      if (path === '/api/icai/pous' && request.method === 'GET') {
        const regionId = url.searchParams.get('region');
        const refresh = url.searchParams.get('refresh') === '1';
        if (!regionId) return json({ error: 'Missing region parameter' }, 400);

        if (!refresh) {
          const cached = await store.getCachedPous(regionId);
          if (cached) {
            return json({ ...cached, fromCache: true });
          }
        }

        const data = await fetchPous(regionId, env.ICAI_URL || ICAI_URL);
        await store.setCachedPous(regionId, data);
        return json({ ...data, fromCache: false });
      }

      if (path === '/api/icai/batches' && request.method === 'GET') {
        const regionId = url.searchParams.get('region');
        const pouId = url.searchParams.get('pou');
        const courseId = url.searchParams.get('course') || '45';
        const cacheOnly = url.searchParams.get('cacheOnly') === '1';
        const force = url.searchParams.get('force') === '1';
        if (!regionId || !pouId) {
          return json({ error: 'Missing region or pou parameter' }, 400);
        }

        const cached = await store.getCachedBatches(regionId, pouId, courseId);
        if (cacheOnly || (!force && cached.fresh)) {
          return json({
            regionId,
            pouId,
            courseId,
            batches: cached.batches,
            fromCache: true,
            fresh: cached.fresh,
            fetchedAt: cached.cachedAt ? new Date(cached.cachedAt).toISOString() : null,
          });
        }

        const courseIds = courseId === 'ALL' ? COURSES.map((c) => c.id) : [courseId];
        const { batchesByCourse } = await fetchBatchesForList(
          regionId,
          pouId,
          courseIds,
          env.ICAI_URL || ICAI_URL,
        );
        const batches = [];
        for (const cid of courseIds) {
          for (const b of batchesByCourse[cid] || []) {
            batches.push({ ...b, regionId, pouId, courseId: cid });
          }
        }
        await store.cacheLiveBatches(regionId, pouId, courseId, batches);
        return json({ regionId, pouId, courseId, batches, fromCache: false, fetchedAt: new Date().toISOString() });
      }

      if (path === '/api/spom/states' && request.method === 'GET') {
        const countryId = url.searchParams.get('country') || '1';
        const refresh = url.searchParams.get('refresh') === '1';
        if (countryId === '1') {
          return json({ countryId, states: SPOM_INDIA_STATES, fromCache: true });
        }
        if (!refresh) {
          const cached = await store.getCachedSpomList(`states_${countryId}`);
          if (cached) return json({ countryId, states: cached, fromCache: true });
        }
        const states = await fetchSpomStates(countryId, spomProxyOpts(env));
        await store.setCachedSpomList(`states_${countryId}`, states);
        return json({ countryId, states, fromCache: false });
      }

      if (path === '/api/spom/cities' && request.method === 'GET') {
        const stateId = url.searchParams.get('state');
        const refresh = url.searchParams.get('refresh') === '1';
        if (!stateId) return json({ error: 'Missing state parameter' }, 400);
        if (!refresh) {
          const cached = await store.getCachedSpomList(`cities_${stateId}`);
          if (cached) return json({ stateId, cities: cached, fromCache: true });
        }
        const cities = await fetchSpomCities(stateId, spomProxyOpts(env));
        await store.setCachedSpomList(`cities_${stateId}`, cities);
        return json({ stateId, cities, fromCache: false });
      }

      if (path === '/api/spom/centres' && request.method === 'GET') {
        const cityId = url.searchParams.get('city');
        const refresh = url.searchParams.get('refresh') === '1';
        if (!cityId) return json({ error: 'Missing city parameter' }, 400);
        if (!refresh) {
          const cached = await store.getCachedSpomList(`centres_${cityId}`);
          if (cached) return json({ cityId, centres: cached, fromCache: true });
        }
        const centres = await fetchSpomCentres(cityId, spomProxyOpts(env));
        await store.setCachedSpomList(`centres_${cityId}`, centres);
        return json({ cityId, centres, fromCache: false });
      }

      if (path === '/api/spom/availability' && request.method === 'GET') {
        const countryId = url.searchParams.get('country') || '1';
        const stateId = url.searchParams.get('state') || '';
        const cityId = url.searchParams.get('city');
        const centreId = url.searchParams.get('centre') || 'ALL';
        const cacheOnly = url.searchParams.get('cacheOnly') === '1';
        const force = url.searchParams.get('force') === '1';
        if (!cityId) return json({ error: 'Missing city parameter' }, 400);

        const cached = await store.getCachedSpomAvailability(cityId, centreId);
        const allCached = !cached && centreId !== 'ALL'
          ? await store.getCachedSpomAvailability(cityId, 'ALL')
          : null;
        const effectiveCached = cached || (allCached
          ? {
              ...allCached,
              centres: (allCached.centres || []).filter((c) => String(c.centreId) === String(centreId)),
            }
          : null);
        if (cacheOnly || (!force && effectiveCached?.fresh)) {
          return json({
            cityId,
            centreId,
            centres: effectiveCached?.centres || [],
            allCentres: effectiveCached?.allCentres || [],
            fromCache: true,
            fresh: Boolean(effectiveCached?.fresh),
            fetchedAt: effectiveCached?.fetchedAt || null,
          });
        }

        try {
          let cityCentres = await store.getCachedSpomList(`centres_${cityId}`);
          if (!cityCentres?.length || force) {
            cityCentres = await fetchSpomCentres(cityId, spomProxyOpts(env));
            await store.setCachedSpomList(`centres_${cityId}`, cityCentres);
          }

          const live = await fetchSpomCityAvailability({
            cityId,
            centreId,
            centres: cityCentres,
            ...spomProxyOpts(env),
          });
          const enriched = live.centres.map((c) => ({ ...c, countryId, stateId }));
          const fetchedAt = await store.setCachedSpomAvailability(cityId, centreId, enriched, live.allCentres);
          return json({
            cityId,
            centreId,
            centres: enriched,
            allCentres: live.allCentres,
            fromCache: false,
            fetchedAt,
          });
        } catch (err) {
          if (effectiveCached?.centres?.length) {
            return json({
              cityId,
              centreId,
              centres: effectiveCached.centres,
              allCentres: effectiveCached.allCentres || [],
              fromCache: true,
              stale: true,
              fetchedAt: effectiveCached.fetchedAt || null,
            });
          }
          throw err;
        }
      }

      if (path === '/api/spom/timeslots' && request.method === 'GET') {
        const countryId = url.searchParams.get('country') || '1';
        const stateId = url.searchParams.get('state');
        const cityId = url.searchParams.get('city');
        const centreId = url.searchParams.get('centre');
        const examDate = url.searchParams.get('date');
        if (!stateId || !cityId || !centreId || !examDate) {
          return json({ error: 'state, city, centre, and date parameters are required' }, 400);
        }
        const slots = await fetchSpomTimeSlots({ countryId, stateId, cityId, centreId, examDate, ...spomProxyOpts(env) });
        return json({ countryId, stateId, cityId, centreId, examDate, slots });
      }

      if (path === '/api/spom/poll-targets' && request.method === 'GET') {
        if (!isAuthorizedAdmin(request, env)) return adminForbidden(env);
        const targets = await store.getSpomPollPlan();
        return json({ targets });
      }

      if (path === '/api/spom/ingest' && request.method === 'POST') {
        if (!isAuthorizedAdmin(request, env)) return adminForbidden(env);
        const body = await request.json();
        if (body.lists && typeof body.lists === 'object') {
          for (const [k, items] of Object.entries(body.lists)) {
            if (Array.isArray(items)) {
              await store.setCachedSpomList(k, items);
            }
          }
        }
        const centresByCity = Array.isArray(body.centresByCity) ? body.centresByCity : [];
        for (const group of centresByCity) {
          if (group.cityId && Array.isArray(group.centres)) {
            await store.setCachedSpomAvailability(
              group.cityId,
              'ALL',
              group.centres,
              group.allCentres || group.centres.map((c) => ({ id: c.centreId, name: c.centreName })),
            );
          }
        }
        const spomEvents = centresByCity.length ? await store.applySpomPollResults(centresByCity) : [];
        if (spomEvents.length) {
          await dispatchPollEvents(store, env, spomEvents);
        }
        return json({ ok: true, alertsTriggered: spomEvents.length });
      }

      if (path === '/api/spom/watches' && request.method === 'POST') {
        const body = await request.json();
        const profileId = isAuthorizedAdmin(request, env) && body.asAdmin
          ? 'admin'
          : sanitizeProfileId(body.profileId || getProfileId(request, url));
        const {
          countryId = '1',
          countryName = 'India',
          stateId,
          stateName = '',
          cityId,
          cityName,
          centreId = 'ALL',
          centreName,
          initialCentres: clientCentres,
        } = body;
        if (!stateId || !cityId) {
          return json({ error: 'stateId and cityId are required' }, 400);
        }

        let initialCentres = Array.isArray(clientCentres) ? clientCentres : null;
        if (!initialCentres) {
          const cached = await store.getCachedSpomAvailability(cityId, centreId);
          if (cached?.fresh && Array.isArray(cached.centres)) {
            initialCentres = cached.centres;
          }
        }
        if (!initialCentres) {
          try {
            let cityCentres = await store.getCachedSpomList(`centres_${cityId}`);
            if (!cityCentres?.length) {
              cityCentres = await fetchSpomCentres(cityId, spomProxyOpts(env));
              await store.setCachedSpomList(`centres_${cityId}`, cityCentres);
            }
            const live = await fetchSpomCityAvailability({ cityId, centreId, centres: cityCentres, ...spomProxyOpts(env) });
            initialCentres = live.centres;
          } catch {
            initialCentres = null;
          }
        }

        const saved = await store.addSpomWatch(
          profileId,
          { countryId, countryName, stateId, stateName, cityId, cityName, centreId, centreName },
          initialCentres,
        );

        const openCentres = (initialCentres || []).filter((c) => c.totalSeats > 0);
        const totalOpenSeats = (initialCentres || []).reduce((acc, c) => acc + Number(c.totalSeats || 0), 0);
        const msgParts = [
          '🗓️ <b>Watching SPOM dates</b>',
          `• <b>City:</b> ${escapeTgHtml(saved.city_name)}${saved.state_name ? ` (${escapeTgHtml(saved.state_name)})` : ''}`,
          `• <b>Test Centre:</b> ${escapeTgHtml(saved.centre_name)}`,
        ];
        if (openCentres.length) {
          msgParts.push(`\n<b>Currently Open (${totalOpenSeats} seats):</b>`);
          openCentres.slice(0, 6).forEach((c) => {
            const openDates = (c.dates || []).filter((d) => d.totalSeats > 0).slice(0, 3)
              .map((d) => `${d.date} (${d.totalSeats})`).join(', ');
            msgParts.push(`• <b>${escapeTgHtml(c.centreName)}</b>: ${escapeTgHtml(openDates)}`);
          });
        } else {
          msgParts.push('\n<i>No open SPOM seats right now — you will be alerted the instant slots open or become available.</i>');
        }
        ctx.waitUntil(notifyProfileTelegram(store, env, profileId, msgParts.join('\n')));
        return json({ watch: saved });
      }

      if (path.startsWith('/api/spom/watches/') && request.method === 'DELETE') {
        const profileId = getProfileId(request, url);
        const id = decodeURIComponent(path.slice('/api/spom/watches/'.length));
        const res = await store.removeSpomWatch(profileId, id);
        if (res.watch) {
          ctx.waitUntil(
            notifyProfileTelegram(
              store,
              env,
              profileId,
              `🗑️ <b>SPOM watch removed</b>\n• <b>City:</b> ${escapeTgHtml(res.watch.city_name)}\n• <b>Centre:</b> ${escapeTgHtml(res.watch.centre_name)}`,
            ),
          );
        }
        return json({ deleted: res.deleted });
      }

      if (path === '/api/watches' && request.method === 'POST') {
        const body = await request.json();
        const profileId = isAuthorizedAdmin(request, env) && body.asAdmin
          ? 'admin'
          : sanitizeProfileId(body.profileId || getProfileId(request, url));
        const { regionId, regionName, pouId, pouName, courseId, courseName, initialBatches: clientBatches } = body;
        if (!regionId || !pouId || !courseId) {
          return json({ error: 'regionId, pouId, and courseId are required' }, 400);
        }

        let initialBatches = Array.isArray(clientBatches) ? clientBatches : null;
        if (!initialBatches) {
          const cached = await store.getCachedBatches(regionId, pouId, courseId);
          if (cached.fresh && cached.batches.length) {
            initialBatches = cached.batches;
          }
        }
        if (!initialBatches) {
          try {
            const courseIds = courseId === 'ALL' ? COURSES.map((c) => c.id) : [String(courseId)];
            const { batchesByCourse } = await fetchBatchesForList(
              regionId,
              pouId,
              courseIds,
              env.ICAI_URL || ICAI_URL,
            );
            initialBatches = [];
            for (const cid of courseIds) {
              for (const b of batchesByCourse[cid] || []) {
                initialBatches.push({ ...b, courseId: cid });
              }
            }
          } catch {
            initialBatches = null;
          }
        }

        const saved = await store.addCityWatch(
          profileId,
          {
            regionId,
            regionName: regionName || REGIONS.find((r) => r.id === String(regionId))?.name || regionId,
            pouId,
            pouName: pouName || `POU ${pouId}`,
            courseId,
            courseName: courseName || courseNameFor(courseId),
          },
          initialBatches,
        );
        const seededCount = initialBatches ? initialBatches.length : 0;
        const previewBatches = Array.isArray(initialBatches) ? initialBatches.slice(0, 8) : [];
        const watchMsgParts = [
          '🏙️ <b>Watching new batches</b>',
          `• <b>City:</b> ${escapeTgHtml(saved.pou_name)} (${escapeTgHtml(saved.region_name)})`,
          `• <b>Course:</b> ${escapeTgHtml(saved.course_name)}`,
        ];
        if (previewBatches.length) {
          watchMsgParts.push(`\n<b>Current Batches (${seededCount}):</b>`);
          previewBatches.forEach((b, idx) => {
            const dates = b.fromDate ? `${escapeTgHtml(displayDate(b.fromDate))}${b.toDate ? ` to ${escapeTgHtml(displayDate(b.toDate))}` : ''}` : '';
            const details = [
              b.batchTime ? `Timing: ${escapeTgHtml(displayTime(b.batchTime))}` : '',
              dates ? `Dates: ${dates}` : '',
              b.openFor ? escapeTgHtml(b.openFor) : '',
            ].filter(Boolean).join(' | ');
            watchMsgParts.push(
              `${idx + 1}. <code>${escapeTgHtml(b.batchNo)}</code> — <b>${escapeTgHtml(b.availableSeats ?? 0)} seats</b>${details ? `\n   ${details}` : ''}`,
            );
          });
        } else {
          watchMsgParts.push('\n<i>No active batches yet — you will be alerted the moment one opens.</i>');
        }
        ctx.waitUntil(notifyProfileTelegram(store, env, profileId, watchMsgParts.join('\n')));
        return json({ watch: saved, seededCount });
      }

      if (path.startsWith('/api/watches/') && request.method === 'DELETE') {
        const profileId = getProfileId(request, url);
        const id = decodeURIComponent(path.slice('/api/watches/'.length));
        const res = await store.removeCityWatch(profileId, id);
        if (res.watch) {
          ctx.waitUntil(
            notifyProfileTelegram(
              store,
              env,
              profileId,
              `🗑️ <b>City watch removed</b>\n• <b>City:</b> ${escapeTgHtml(res.watch.pou_name)}\n• <b>Course:</b> ${escapeTgHtml(res.watch.course_name)}`,
            ),
          );
        }
        return json({ deleted: res.deleted });
      }

      if (path === '/api/pins' && request.method === 'POST') {
        const body = await request.json();
        const profileId = isAuthorizedAdmin(request, env) && body.asAdmin
          ? 'admin'
          : sanitizeProfileId(body.profileId || getProfileId(request, url));
        if (!body.batchNo || !body.regionId || !body.pouId || !body.courseId) {
          return json({ error: 'batchNo, regionId, pouId, and courseId are required' }, 400);
        }
        const saved = await store.pinBatch(profileId, body);
        ctx.waitUntil(
          notifyProfileTelegram(
            store,
            env,
            profileId,
            [
              '📌 <b>Watching batch seats</b>',
              '',
              formatBatchDetailsLines(saved),
              '',
              `🔗 <a href="${env.ICAI_URL || ICAI_URL}">Open ICAI Registration</a>`,
            ].join('\n'),
          ),
        );
        return json({ pin: saved });
      }

      if (path.startsWith('/api/pins/') && request.method === 'DELETE') {
        const profileId = getProfileId(request, url);
        const batchNo = decodeURIComponent(path.slice('/api/pins/'.length));
        const res = await store.unpinBatch(profileId, batchNo);
        if (res.pin) {
          ctx.waitUntil(
            notifyProfileTelegram(
              store,
              env,
              profileId,
              [
                '✖️ <b>Batch watch removed</b>',
                '',
                formatBatchDetailsLines(res.pin),
              ].join('\n'),
            ),
          );
        }
        return json({ deleted: res.deleted });
      }

      if (path === '/api/push/subscribe' && request.method === 'POST') {
        const body = await request.json();
        const profileId = sanitizeProfileId(body.profileId || getProfileId(request, url));
        const sub = body.subscription || body;
        if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
          return json({ error: 'Invalid PushSubscription object' }, 400);
        }
        const saved = await store.savePushSubscription({
          profileId,
          endpoint: sub.endpoint,
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth,
          scope: { mode: 'profile' },
          label: body.label || '',
        });
        if (body.explicit) {
          ctx.waitUntil(
            notifyProfileTelegram(
              store,
              env,
              profileId,
              '🔔 <b>Phone Push Alerts Enabled</b> on your device/PWA.',
            ),
          );
        }
        return json(saved);
      }

      if (path === '/api/push/unsubscribe' && request.method === 'POST') {
        const body = await request.json();
        const profileId = getProfileId(request, url);
        if (!body.endpoint) return json({ error: 'endpoint required' }, 400);
        const res = await store.removePushSubscription(body.endpoint);
        ctx.waitUntil(
          notifyProfileTelegram(
            store,
            env,
            profileId,
            '🔕 <b>Phone Push Alerts Turned Off</b> on your device/PWA.',
          ),
        );
        return json(res);
      }

      if (path === '/api/push/test' && request.method === 'POST') {
        const body = await request.json();
        const sub = body.subscription || body;
        if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
          return json({ error: 'Invalid PushSubscription object' }, 400);
        }
        const vapidKeys = await store.getVapidKeys(
          env.VAPID_PUBLIC_KEY,
          env.VAPID_PRIVATE_KEY,
          env.VAPID_SUBJECT || 'mailto:alerts@icai-batch-monitor.local',
        );
        const res = await sendWebPushAlert(
          { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
          {
            title: 'ICAI Batch Monitor — Alerts Active!',
            body: 'You will get instant alerts for your watched cities & pinned batches.',
            tag: 'icai-test-push',
            url: url.origin,
          },
          vapidKeys,
        );
        return json(res, res.ok ? 200 : 502);
      }

      if (path === '/api/ntfy/subscribe' && request.method === 'POST') {
        const body = await request.json();
        const profileId = sanitizeProfileId(body.profileId || getProfileId(request, url));
        const cleanTopic = normalizeNtfyTopic(body.topic);
        if (!cleanTopic) {
          return json({ error: 'Topic must be 6–64 characters (letters, numbers, - or _)' }, 400);
        }
        const saved = await store.saveProfileNtfy(profileId, cleanTopic, true);
        const ntfyBaseUrl = env.NTFY_BASE_URL || 'https://ntfy.sh';
        const ntfyToken = env.NTFY_TOKEN || '';
        const publicOrigin = resolvePublicOrigin(env, url.origin);
        let firstPushOk = false;
        let firstPushStatus = 0;
        let firstPushError = null;
        let firstPushPayload = null;
        if (body.silent !== true) {
          const summary = await store.getProfileSummary(profileId);
          const manageUrl = `${publicOrigin}/?p=${encodeURIComponent(profileId)}`;
          const actionUrls = buildNtfyActionUrls({
            publicOrigin,
            profileId,
            topic: cleanTopic,
            actionToken: saved.action_token,
          });
          const welcome = buildNtfyWelcomeNotice(summary, manageUrl, actionUrls);
          firstPushPayload = { topic: cleanTopic, ...welcome };
          const pushRes = await sendNtfyNotice({
            topic: cleanTopic,
            token: ntfyToken,
            baseUrl: ntfyBaseUrl,
            ...welcome,
          });
          firstPushOk = Boolean(pushRes.ok);
          firstPushStatus = pushRes.status || 0;
          firstPushError = pushRes.error || null;
        }
        return json({
          ntfy: { topic: saved.topic, active: Boolean(saved.active) },
          firstPushOk,
          firstPushStatus,
          firstPushError,
          firstPushPayload: firstPushOk ? null : firstPushPayload,
          ntfyBaseUrl,
        });
      }

      if (path === '/api/ntfy/action') {
        if (request.method === 'OPTIONS') {
          return jsonCors({ ok: true });
        }
        if (request.method !== 'POST' && request.method !== 'GET') {
          return jsonCors({ error: 'Method not allowed' }, 405);
        }
        const profileId = sanitizeProfileId(url.searchParams.get('p') || '');
        const cleanTopic = normalizeNtfyTopic(url.searchParams.get('t') || '');
        const token = String(url.searchParams.get('k') || '').trim();
        const cmd = String(url.searchParams.get('cmd') || 'list').trim().toLowerCase();

        if (!cleanTopic || !(await store.verifyNtfyActionToken(profileId, cleanTopic, token))) {
          return jsonCors({ error: 'Unauthorized ntfy action' }, 403);
        }

        const ntfyBaseUrl = env.NTFY_BASE_URL || 'https://ntfy.sh';
        const ntfyToken = env.NTFY_TOKEN || '';
        const publicOrigin = resolvePublicOrigin(env, url.origin);
        const manageUrl = `${publicOrigin}/?p=${encodeURIComponent(profileId)}`;
        const actionUrls = buildNtfyActionUrls({
          publicOrigin,
          profileId,
          topic: cleanTopic,
          actionToken: token,
        });

        let summary = await store.getProfileSummary(profileId);
        let title = 'ICAI Batch Monitor — Your List';

        if (cmd === 'refresh') {
          const groups = buildPollGroupsFromItems(summary.watches, summary.pins);
          if (groups.length) {
            const batchesByTarget = [];
            for (const g of groups) {
              try {
                const { batchesByCourse } = await fetchBatchesForList(
                  g.regionId,
                  g.pouId,
                  g.courseIds,
                  env.ICAI_URL || ICAI_URL,
                );
                for (const cid of g.courseIds) {
                  batchesByTarget.push({
                    regionId: g.regionId,
                    pouId: g.pouId,
                    courseId: cid,
                    courseName: courseNameFor(cid),
                    batches: batchesByCourse[cid] || [],
                  });
                }
              } catch {
                // Keep partial results if ICAI is slow on one center
              }
            }
            if (batchesByTarget.length) {
              const events = await store.applyPollResults(batchesByTarget);
              await dispatchPollEvents(store, env, events);
              summary = await store.getProfileSummary(profileId);
            }
          }
          if ((summary.spomWatches || []).length) {
            const seenCities = new Set();
            const centresByCity = [];
            for (const sw of summary.spomWatches) {
              const key = `${sw.city_id}:${sw.centre_id}`;
              if (seenCities.has(key)) continue;
              seenCities.add(key);
              try {
                let cityCentres = await store.getCachedSpomList(`centres_${sw.city_id}`);
                if (!cityCentres?.length) {
                  cityCentres = await fetchSpomCentres(sw.city_id, spomProxyOpts(env));
                  await store.setCachedSpomList(`centres_${sw.city_id}`, cityCentres);
                }
                const live = await fetchSpomCityAvailability({
                  cityId: sw.city_id,
                  centreId: sw.centre_id,
                  centres: cityCentres,
                  ...spomProxyOpts(env),
                });
                centresByCity.push({
                  countryId: sw.country_id,
                  stateId: sw.state_id,
                  stateName: sw.state_name,
                  cityId: sw.city_id,
                  cityName: sw.city_name,
                  centres: live.centres,
                });
              } catch {
                // Non-fatal
              }
            }
            if (centresByCity.length) {
              const spomEvents = await store.applySpomPollResults(centresByCity);
              if (spomEvents.length) {
                await enrichSpomTimeSlots(spomEvents, 2);
                await dispatchPollEvents(store, env, spomEvents);
              }
              summary = await store.getProfileSummary(profileId);
            }
          }
          title = `Live Check — ${new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })} IST`;
        }

        const listNotice = buildNtfyListNotice({ summary, manageUrl, actionUrls, title });
        const pushed = await sendNtfyNotice({
          topic: cleanTopic,
          token: ntfyToken,
          baseUrl: ntfyBaseUrl,
          ...listNotice,
        });
        return jsonCors({ ok: pushed.ok, status: pushed.status, error: pushed.error, cmd });
      }

      if (path === '/api/ntfy/subscribe' && request.method === 'DELETE') {
        const profileId = getProfileId(request, url);
        return json(await store.disableProfileNtfy(profileId));
      }

      if (path === '/api/admin/verify' && request.method === 'GET') {
        if (!isAuthorizedAdmin(request, env)) return adminForbidden(env);
        return json({ ok: true });
      }

      if (path === '/api/telegram/config' && request.method === 'POST') {
        if (!isAuthorizedAdmin(request, env)) return adminForbidden(env);
        const body = await request.json();
        let botUsername = undefined;
        const cleanToken = body.botToken ? String(body.botToken).trim() : undefined;

        if (cleanToken) {
          const info = await fetchTelegramBotInfo(cleanToken);
          botUsername = info.username || '';
          try {
            await setTelegramWebhook(cleanToken, `${url.origin}/api/telegram/webhook`);
          } catch {
            // Webhook setup may fail on localhost HTTP; still save token cleanly
          }
        }

        await store.setTelegramConfig({
          botToken: cleanToken,
          botUsername,
          defaultChatId: body.defaultChatId !== undefined ? String(body.defaultChatId).trim() : undefined,
          channelUrl: body.channelUrl !== undefined ? String(body.channelUrl).trim() : undefined,
        });

        const runtime = await store.getTelegramRuntime(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
        const commandsUpdated = await setTelegramCommands(runtime.botToken).catch(() => false);
        return json({ ok: true, botUsername, commandsUpdated });
      }

      if (path === '/api/telegram/subscribers' && request.method === 'POST') {
        if (!isAuthorizedAdmin(request, env)) return adminForbidden(env);
        const body = await request.json();
        if (!isPrivateTelegramChat(body.chatId)) {
          return json({ error: 'A private Telegram user ID is required' }, 400);
        }
        const saved = await store.registerTelegramSubscriber({
          chatId: String(body.chatId).trim(),
          profileId: sanitizeProfileId(body.profileId || 'default'),
          label: body.label || 'Student Chat',
          scope: { mode: 'profile' },
        });
        return json(saved);
      }

      if (path.startsWith('/api/telegram/subscribers/') && request.method === 'DELETE') {
        if (!isAuthorizedAdmin(request, env)) return adminForbidden(env);
        const chatId = decodeURIComponent(path.slice('/api/telegram/subscribers/'.length));
        return json(await store.removeTelegramSubscriber(chatId));
      }

      if (path === '/api/telegram/test' && request.method === 'POST') {
        if (!isAuthorizedAdmin(request, env)) return adminForbidden(env);
        const body = await request.json().catch(() => ({}));
        const tg = await store.getTelegramRuntime(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
        const targetChat = body.chatId || tg.defaultChatId;
        if (!tg.botToken || !targetChat) {
          return json({ error: 'Configure Telegram Bot Token and a Channel/Chat ID first' }, 400);
        }
        const res = await sendTelegramMessage(
          tg.botToken,
          targetChat,
          `✅ <b>ICAI Batch Monitor Connected!</b>\nStudents receive batch and seat alerts in their private bot chats.\n<a href="${url.origin}">Open Dashboard</a>`,
        );
        return json(res, res.ok ? 200 : 502);
      }

      if (path === '/api/telegram/post-welcome' && request.method === 'POST') {
        if (!isAuthorizedAdmin(request, env)) return adminForbidden(env);
        const tg = await store.getTelegramRuntime(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
        if (!tg.botToken || !tg.defaultChatId) {
          return json({ error: 'Configure Bot Token and Channel ID first' }, 400);
        }

        const botUrl = tg.botUsername
          ? `https://t.me/${encodeURIComponent(tg.botUsername)}?start=channel`
          : url.origin;

        const welcomeHtml = [
          '📌 <b>Welcome to ICAI Batch &amp; SPOM Alerts!</b>',
          '',
          'The bot checks ICITSS, AICITSS and SPOM availability every 2 minutes and sends alerts privately for your watchlist.',
          '',
          '🎯 <b>Want Personal Alerts Only for Your City, Batches &amp; SPOM Centres?</b>',
          '1. Stay joined to this channel.',
          '2. Tap <b>🤖 Set Up My Personal Alerts</b> below to start the bot.',
          '3. Use any of these modes:',
          '   • <b>Currently Monitoring</b> — Track seat changes in a specific ICITSS/AICITSS batch.',
          '   • <b>Monitoring Batches in City</b> — Alert when ICAI opens a new batch in your city.',
          '   • <b>SPOM Exam Monitor</b> — Alert when SPOM exam slots open, reopen, change, or fill up.',
          '',
          '<b>Bot Commands:</b>',
          '• /watch — Find ICITSS/AICITSS batches',
          '• /spom — Monitor SPOM exam slots by city or centre',
          '• /list — View or remove active alerts',
          '• /menu — Open the main menu',
          '• /help — How to use the bot',
          '• /stop — Pause personal alerts',
        ].join('\n');

        const sent = await sendTelegramMessage(tg.botToken, tg.defaultChatId, welcomeHtml, {
          reply_markup: {
            inline_keyboard: [
              [{ text: '🤖 Set Up My Personal Alerts', url: botUrl }],
              [{ text: '🌐 Open Batch Monitor Website', url: url.origin }],
            ],
          },
        });

        if (sent.ok && sent.messageId) {
          await fetch(`https://api.telegram.org/bot${tg.botToken}/pinChatMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: tg.defaultChatId,
              message_id: sent.messageId,
              disable_notification: true,
            }),
          }).catch(() => {});
        }

        return json(sent, sent.ok ? 200 : 502);
      }

      if (path === '/api/telegram/webhook' && request.method === 'POST') {
        const update = await request.json().catch(() => ({}));
        const tg = await store.getTelegramRuntime(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
        await handleTelegramWebhook({
          update,
          store,
          env,
          tg,
          originUrl: resolvePublicOrigin(env, url.origin),
          sanitizeProfileId,
          promptToJoinChannel,
          formatTelegramSummary,
        });
        return json({ ok: true });
      }

      if (path === '/api/poll-now' && request.method === 'POST') {
        if (!isAuthorizedAdmin(request, env)) return adminForbidden(env);
        const result = await runPollCycle(env);
        return json(result);
      }

      if (path.startsWith('/api/')) {
        return json({ error: 'Not found' }, 404);
      }

      return env.ASSETS.fetch(request);
    } catch (err) {
      return json({ error: err?.message || String(err) }, 500);
    }
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runPollCycle(env));
    ctx.waitUntil(syncTelegramMenu(getStore(env), env).catch(() => {
      console.warn('Telegram command refresh failed. Will retry on the next poll.');
    }));
  },
};
