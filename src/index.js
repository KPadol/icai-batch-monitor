import {
  COURSES,
  REGIONS,
  ICAI_URL,
  fetchPous,
  fetchBatchesForList,
} from './icai.js';
import {
  formatAlertContent,
  formatBatchDetailsLines,
  escapeTgHtml,
  matchesSubscriberScope,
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
    }
  } else {
    parts.push('\n📌 <b>Currently Monitoring:</b> <i>No specific batches selected yet</i>');
  }

  if (summary.watches.length) {
    parts.push('\n🏙️ <b>Monitoring Batches in City (New Launch Alerts)</b>');
    for (const w of summary.watches) {
      parts.push(`• <b>${escapeTgHtml(w.pou_name)}</b> — Alerts when new ${escapeTgHtml(w.course_name)} batches open`);
    }
  } else {
    parts.push('\n🏙️ <b>Monitoring Batches in City:</b> <i>No cities selected yet</i>');
  }

  parts.push(`\n🔗 <a href="${originUrl}">Open Website</a> • /watch (Add Alerts) · /list (Manage) · /stop`);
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
    subs.map(async (s) => {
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

async function dispatchPollEvents(store, env, events) {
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
    if (publicNtfyTopic && (tg.channelMode !== 'admin' || matchedSet.has('admin'))) {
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
      const sentChats = new Set();
      const targets = [];

      if (tg.defaultChatId) {
        const channelScope = tg.channelMode === 'admin'
          ? { mode: 'profile' }
          : { mode: 'all' };
        targets.push({ chatId: tg.defaultChatId, profile_id: 'admin', scope: channelScope, isChannel: true });
      }

      for (const s of tg.subscribers) {
        targets.push({ chatId: s.chat_id, profile_id: s.profile_id, scope: s.scope });
      }

      for (const t of targets) {
        if (sentChats.has(t.chatId)) continue;
        if (!matchesSubscriberScope(t.scope, ev, t.profile_id)) continue;
        if (!t.isChannel && tg.defaultChatId) {
          const mem = await checkChannelMembership(tg.botToken, tg.defaultChatId, t.chatId);
          if (!mem.joined && (mem.status === 'left' || mem.status === 'kicked')) {
            continue;
          }
        }
        sentChats.add(t.chatId);
        const res = await sendTelegramMessage(tg.botToken, t.chatId, telegramHtml);
        if (res.ok) tgSent++;
      }
    }

    await store.markAlertDelivery(ev.id, pushSent, tgSent);
  }
}

export async function runPollCycle(env) {
  const store = getStore(env);
  const plan = await store.getPollPlan();
  if (!plan.length) {
    await store.recordPollStatus('idle', 'No active city watches or pinned batches');
    return { checkedGroups: 0, batchesSeen: 0, alertsTriggered: 0 };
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

  const events = await store.applyPollResults(batchesByTarget);
  await dispatchPollEvents(store, env, events);

  const summary = errors.length
    ? `Checked ${plan.length} center(s), ${batchesSeen} batches; ${errors.length} error(s): ${errors[0]}`
    : `Checked ${plan.length} center(s), ${batchesSeen} batches, ${events.length} alert(s)`;

  await store.recordPollStatus(errors.length ? 'partial_error' : 'ok', summary);

  return {
    checkedGroups: plan.length,
    batchesSeen,
    alertsTriggered: events.length,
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
          '🏙️ <b>Monitoring Batches in City (New Launch Alerts)</b>',
          `• <b>City:</b> ${escapeTgHtml(saved.pou_name)} (${escapeTgHtml(saved.region_name)})`,
          `• <b>Course:</b> ${escapeTgHtml(saved.course_name)}`,
        ];
        if (previewBatches.length) {
          watchMsgParts.push(`\n<b>Current Batches (${seededCount}):</b>`);
          previewBatches.forEach((b, idx) => {
            const dates = b.fromDate ? `${escapeTgHtml(b.fromDate)}${b.toDate ? ` to ${escapeTgHtml(b.toDate)}` : ''}` : '';
            const details = [
              b.batchTime ? `Timing: ${escapeTgHtml(b.batchTime)}` : '',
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
              `🗑️ <b>Stopped Monitoring Batches in City</b>\n• <b>City:</b> ${escapeTgHtml(res.watch.pou_name)}\n• <b>Course:</b> ${escapeTgHtml(res.watch.course_name)}`,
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
              '📌 <b>Added to Currently Monitoring</b>',
              '',
              formatBatchDetailsLines({ ...saved, seatsLabel: `${saved.last_seats} seats` }),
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
                '✖️ <b>Removed from Currently Monitoring</b>',
                '',
                formatBatchDetailsLines({ ...res.pin, seatsLabel: `${res.pin.last_seats} seats` }),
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
          scope: body.scope || { mode: 'profile' },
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
            await setTelegramCommands(cleanToken);
          } catch {
            // Webhook setup may fail on localhost HTTP; still save token cleanly
          }
        }

        await store.setTelegramConfig({
          botToken: cleanToken,
          botUsername,
          defaultChatId: body.defaultChatId !== undefined ? String(body.defaultChatId).trim() : undefined,
          channelUrl: body.channelUrl !== undefined ? String(body.channelUrl).trim() : undefined,
          channelMode: body.channelMode !== undefined ? String(body.channelMode).trim() : undefined,
        });

        return json({ ok: true, botUsername });
      }

      if (path === '/api/telegram/subscribers' && request.method === 'POST') {
        if (!isAuthorizedAdmin(request, env)) return adminForbidden(env);
        const body = await request.json();
        if (!body.chatId) return json({ error: 'chatId required' }, 400);
        const saved = await store.registerTelegramSubscriber({
          chatId: String(body.chatId).trim(),
          profileId: sanitizeProfileId(body.profileId || 'default'),
          label: body.label || 'Student Chat',
          scope: body.scope || { mode: 'profile' },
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
          `✅ <b>ICAI Batch Monitor Connected!</b>\nInstant alerts for new ICAI batches & seat changes are active.\n<a href="${url.origin}">Open Dashboard</a>`,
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
          '📌 <b>Welcome to ICAI Batch Alerts!</b>',
          '',
          'This channel posts live ICITSS / AICITSS updates every 2 minutes whenever new batches launch or cancelled seats reopen (0 → &gt;0).',
          '',
          '🎯 <b>Want Personal Alerts Only for Your City &amp; Batches?</b>',
          '1. Stay joined to this channel.',
          '2. Tap <b>🤖 Set Up My Personal Alerts</b> below to start the bot.',
          '3. Use either or both alert modes:',
          '   • <b>Currently Monitoring</b> — Track seat changes in a specific batch (Start/End dates &amp; timings shown).',
          '   • <b>Monitoring Batches in City</b> — Get alerted the instant ICAI opens a new batch in your city.',
          '',
          '<b>Bot Commands:</b>',
          '• /watch — Find batches &amp; add alerts',
          '• /list — View Currently Monitoring &amp; City alerts',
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
          originUrl: url.origin,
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
  },
};
