import { buildPushPayload } from '@block65/webcrypto-web-push';
import { ICAI_URL } from './icai.js';
import { SPOM_URL } from './spom.js';

export function escapeTgHtml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatBatchDetailsLines(b) {
  const batchNo = b.batchNo || b.batch_no || '-';
  const city = b.pouName || b.pou_name || '-';
  const course = b.courseName || b.course_name || '-';
  const seats = b.seatsLabel !== undefined
    ? b.seatsLabel
    : `${b.availableSeats ?? b.last_seats ?? 0} seats`;
  const from = b.fromDate || b.from_date || '';
  const to = b.toDate || b.to_date || '';
  const time = b.batchTime || b.batch_time || '';
  const openFor = b.openFor || b.open_for || '';

  const lines = [
    `<b>Batch:</b> <code>${escapeTgHtml(batchNo)}</code>`,
    `<b>Seats:</b> <b>${escapeTgHtml(seats)}</b>`,
    `<b>City:</b> ${escapeTgHtml(city)}`,
    `<b>Course:</b> ${escapeTgHtml(course)}`,
  ];
  if (time) lines.push(`<b>Timing:</b> ${escapeTgHtml(time)}`);
  if (from || to) lines.push(`<b>Dates:</b> ${escapeTgHtml(from)}${to ? ` → ${escapeTgHtml(to)}` : ''}`);
  if (openFor) lines.push(`<b>Open For:</b> ${escapeTgHtml(openFor)}`);
  return lines.join('\n');
}

export function formatSpomDetailsLines(ev) {
  const city = ev.cityName || 'SPOM City';
  const centre = ev.centreName || `Centre ${ev.centreId || ''}`;
  const seats = Number(ev.newSeats ?? 0);
  const prev = ev.prevSeats !== null && ev.prevSeats !== undefined ? Number(ev.prevSeats) : null;
  const seatsLabel = prev !== null ? `${prev} → ${seats} seats` : `${seats} seats`;

  const lines = [
    `<b>Exam Date:</b> <code>${escapeTgHtml(ev.examDate || '-')}</code>`,
    `<b>Available Seats:</b> <b>${escapeTgHtml(seatsLabel)}</b>`,
    `<b>City:</b> ${escapeTgHtml(city)}${ev.stateName ? ` (${escapeTgHtml(ev.stateName)})` : ''}`,
    `<b>Test Centre:</b> ${escapeTgHtml(centre)}`,
  ];
  if (ev.address) lines.push(`<b>Address:</b> ${escapeTgHtml(ev.address)}`);
  if (Array.isArray(ev.timeSlots) && ev.timeSlots.length) {
    const slotStr = ev.timeSlots
      .map((s) => `${escapeTgHtml(s.timeSlot)}: <b>${s.availableSeats}</b>`)
      .join(' · ');
    lines.push(`<b>Time Slots:</b> ${slotStr}`);
  } else if (ev.slotCount) {
    lines.push(`<b>Slots on Date:</b> ${ev.openSlotCount ?? 0} open / ${ev.slotCount} total`);
  }
  return lines.join('\n');
}

export function formatAlertContent(event) {
  const seats = Number(event.newSeats ?? 0);
  const prev = event.prevSeats !== null && event.prevSeats !== undefined ? Number(event.prevSeats) : null;

  if (String(event.eventType || '').startsWith('SPOM_')) {
    const city = event.cityName || 'SPOM City';
    const centre = event.centreName || 'Test Centre';
    const dateStr = event.examDate || '';
    let emoji = '📊';
    let title = `SPOM Seats Updated (${prev} → ${seats}) — ${centre}`;
    let body = `${city} • ${dateStr} • ${seats} seats available`;

    if (event.eventType === 'SPOM_NEW_SLOT') {
      emoji = '🗓️';
      title = `SPOM Slot Opened (${seats} seats) — ${centre}`;
      body = `${city} • ${dateStr} • ${seats} seats across ${event.slotCount || 1} slot(s)`;
    } else if (event.eventType === 'SPOM_SEAT_REOPENED') {
      emoji = '🚨';
      title = `SPOM Seats Available (${seats} left) — ${centre}`;
      body = `${city} • ${dateStr} went 0 → ${seats} seats!`;
    } else if (event.eventType === 'SPOM_FULL') {
      emoji = '🔒';
      title = `SPOM Slot Full (0 seats) — ${centre}`;
      body = `${city} • ${dateStr} at ${centre} is now full (0 seats).`;
    }

    const pushPayload = {
      title,
      body,
      tag: `spom-${event.centreId}-${dateStr}`,
      url: SPOM_URL,
      eventType: event.eventType,
      batchNo: `${centre} · ${dateStr}`,
      pouName: city,
      availableSeats: seats,
      timestamp: event.createdAt,
    };

    const telegramHtml = [
      `${emoji} <b>${escapeTgHtml(title)}</b>`,
      '',
      formatSpomDetailsLines(event),
      '',
      `🔗 <a href="${SPOM_URL}">Book SPOM Slot on ICAI Portal</a>`,
    ].join('\n');

    return { pushPayload, telegramHtml, title, body };
  }

  const city = event.pouName || 'ICAI Center';
  const course = event.courseName || 'ICITSS / AICITSS';

  let title;
  let body;
  let emoji;

  if (event.eventType === 'NEW_BATCH') {
    emoji = '🆕';
    title = `New Batch Opened — ${city}`;
    body = `${event.batchNo} • ${course} • ${seats} seats (${event.fromDate} to ${event.toDate}, ${event.batchTime})`;
  } else if (event.eventType === 'SEAT_REOPENED') {
    emoji = '🚨';
    title = `Seats Reopened (${seats} left) — ${city}`;
    body = `${event.batchNo} went 0 → ${seats} seats! ${course} (${event.fromDate})`;
  } else if (event.eventType === 'BATCH_FULL') {
    emoji = '🔒';
    title = `Batch Full (0 seats) — ${city}`;
    body = `${event.batchNo} (${course}) now has 0 seats.`;
  } else {
    emoji = '📊';
    title = `Seats Updated (${prev} → ${seats}) — ${city}`;
    body = `${event.batchNo} (${course}) now has ${seats} available seats.`;
  }

  const pushPayload = {
    title,
    body,
    tag: `icai-${event.batchNo}`,
    url: ICAI_URL,
    eventType: event.eventType,
    batchNo: event.batchNo,
    pouName: city,
    availableSeats: seats,
    timestamp: event.createdAt,
  };

  const seatsLabel = prev !== null ? `${prev} → ${seats} seats` : `${seats} seats`;
  const detailLines = formatBatchDetailsLines({
    ...event,
    pouName: city,
    courseName: course,
    seatsLabel,
  });

  const telegramHtml = [
    `${emoji} <b>${escapeTgHtml(title)}</b>`,
    '',
    detailLines,
    '',
    `🔗 <a href="${ICAI_URL}">Open ICAI Registration</a>`,
  ].join('\n');

  return { pushPayload, telegramHtml, title, body };
}

export function matchesSubscriberScope(scope, event, subscriberProfileId = '') {
  if (scope?.mode === 'all') return true;
  if (
    subscriberProfileId &&
    Array.isArray(event.matchedProfileIds) &&
    event.matchedProfileIds.includes(subscriberProfileId)
  ) {
    return true;
  }
  if (!scope || scope.mode === 'profile') return false;
  if (Array.isArray(scope.batchNos) && scope.batchNos.includes(event.batchNo)) {
    return true;
  }
  const exactKey = `${event.regionId}:${event.pouId}:${event.courseId}`;
  const allCourseKey = `${event.regionId}:${event.pouId}:ALL`;
  if (Array.isArray(scope.cityKeys)) {
    return scope.cityKeys.includes(exactKey) || scope.cityKeys.includes(allCourseKey);
  }
  return false;
}

export async function sendWebPushAlert(sub, pushPayload, vapidKeys) {
  try {
    const subscription = {
      endpoint: sub.endpoint,
      expirationTime: null,
      keys: {
        p256dh: sub.p256dh,
        auth: sub.auth,
      },
    };

    const req = await buildPushPayload(
      {
        data: JSON.stringify(pushPayload),
        options: {
          ttl: 3600,
          urgency: 'high',
          topic: pushPayload.tag?.slice(0, 32),
        },
      },
      subscription,
      vapidKeys,
    );

    const res = await fetch(sub.endpoint, {
      method: req.method,
      headers: req.headers,
      body: req.body,
    });

    return {
      ok: res.ok,
      status: res.status,
      expired: res.status === 404 || res.status === 410,
      error: res.ok ? null : await res.text().catch(() => `HTTP ${res.status}`),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      expired: false,
      error: err?.message || String(err),
    };
  }
}

export function isChannelMemberStatus(status, isMemberFlag) {
  if (status === 'creator' || status === 'administrator' || status === 'member') {
    return true;
  }
  if (status === 'restricted' && isMemberFlag === true) {
    return true;
  }
  return false;
}

export async function checkChannelMembership(botToken, channelId, userId) {
  if (!botToken || !channelId || !userId) {
    return { joined: true, skipped: true };
  }
  try {
    const url = `https://api.telegram.org/bot${botToken}/getChatMember?chat_id=${encodeURIComponent(channelId)}&user_id=${encodeURIComponent(userId)}`;
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const desc = String(data.description || '');
      // If user simply hasn't joined or was removed
      if (/user not found|PARTICIPANT_ID_INVALID|USER_NOT_PARTICIPANT/i.test(desc)) {
        return { joined: false, status: 'left' };
      }
      return { joined: false, error: desc || `HTTP ${res.status}` };
    }
    const status = data.result?.status;
    return {
      joined: isChannelMemberStatus(status, data.result?.is_member),
      status,
    };
  } catch (err) {
    return { joined: false, error: err?.message || String(err) };
  }
}

export async function answerCallbackQuery(botToken, callbackQueryId, text = '', showAlert = false) {
  if (!botToken || !callbackQueryId) return;
  await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      callback_query_id: callbackQueryId,
      text,
      show_alert: showAlert,
    }),
  }).catch(() => {});
}

export async function sendTelegramMessage(botToken, chatId, htmlText, extra = {}) {
  if (!botToken || !chatId) {
    return { ok: false, error: 'Missing Telegram bot token or chat ID' };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...extra,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      status: res.status,
      messageId: data.result?.message_id || null,
      error: data.description || (res.ok ? null : `HTTP ${res.status}`),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err?.message || String(err),
    };
  }
}

export function shortHash8(str = '') {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export async function editTelegramMessage(botToken, chatId, messageId, htmlText, extra = {}) {
  if (!botToken || !chatId || !messageId) {
    return sendTelegramMessage(botToken, chatId, htmlText, extra);
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: messageId,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...extra,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) return { ok: true };
    if (String(data.description || '').includes('message is not modified')) return { ok: true };
    return sendTelegramMessage(botToken, chatId, htmlText, extra);
  } catch {
    return sendTelegramMessage(botToken, chatId, htmlText, extra);
  }
}

export async function setTelegramCommands(botToken) {
  if (!botToken) return;
  await fetch(`https://api.telegram.org/bot${botToken}/setMyCommands`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      commands: [
        { command: 'start', description: 'Open main menu & active alert summary' },
        { command: 'watch', description: 'Find batches or monitor new launches in a city' },
        { command: 'spom', description: 'Monitor SPOM exam slots by city or test centre' },
        { command: 'list', description: 'View or remove Currently Monitoring, City & SPOM alerts' },
        { command: 'stop', description: 'Pause all personal Telegram alerts' },
      ],
    }),
  }).catch(() => {});
}

export async function fetchTelegramBotInfo(botToken) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Telegram getMe failed (HTTP ${res.status})`);
  }
  return data.result;
}

export async function setTelegramWebhook(botToken, webhookUrl) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: webhookUrl }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Telegram setWebhook failed (HTTP ${res.status})`);
  }
  return data;
}

export function normalizeNtfyTopic(raw = '') {
  const clean = String(raw || '').trim().replace(/^https?:\/\/[^/]+\//i, '');
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(clean)) return null;
  return clean;
}

export function buildNtfyActionUrls({ publicOrigin, profileId, topic, actionToken }) {
  if (!publicOrigin || !profileId || !topic || !actionToken) return null;
  const base = `${publicOrigin.replace(/\/+$/, '')}/api/ntfy/action`;
  const qs = `p=${encodeURIComponent(profileId)}&t=${encodeURIComponent(topic)}&k=${encodeURIComponent(actionToken)}`;
  return {
    listUrl: `${base}?cmd=list&${qs}`,
    refreshUrl: `${base}?cmd=refresh&${qs}`,
  };
}

function buildNtfyActions({ manageUrl = '', actionUrls = null, preferManage = false }) {
  const actions = [];
  if (actionUrls?.listUrl) {
    actions.push({ action: 'http', label: 'My List', url: actionUrls.listUrl, method: 'POST', clear: false });
  }
  if (actionUrls?.refreshUrl) {
    actions.push({ action: 'http', label: 'Live Check', url: actionUrls.refreshUrl, method: 'POST', clear: false });
  }
  if (manageUrl && (preferManage || actions.length < 3)) {
    actions.push({ action: 'view', label: 'Manage Web', url: manageUrl, clear: true });
  }
  if (actions.length < 3) {
    actions.push({ action: 'view', label: 'Open ICAI Portal', url: ICAI_URL, clear: true });
  }
  return actions.slice(0, 3);
}

export function buildNtfyMessage(event, manageUrl = '', actionUrls = null) {
  const { title } = formatAlertContent(event);
  const seats = Number(event.newSeats ?? 0);
  const prev = event.prevSeats !== null && event.prevSeats !== undefined ? Number(event.prevSeats) : null;
  const seatsText = prev !== null ? `${prev} -> ${seats} seats` : `${seats} seats`;

  if (String(event.eventType || '').startsWith('SPOM_')) {
    const lines = [
      `Exam Date: ${event.examDate || '-'}`,
      `Seats: ${seatsText}`,
      `City: ${event.cityName || 'SPOM City'}`,
      `Test Centre: ${event.centreName || ''}`,
    ];
    if (Array.isArray(event.timeSlots) && event.timeSlots.length) {
      lines.push(`Time Slots: ${event.timeSlots.map((s) => `${s.timeSlot} (${s.availableSeats})`).join(', ')}`);
    } else if (event.slotCount) {
      lines.push(`Slots: ${event.openSlotCount ?? 0} open / ${event.slotCount} total`);
    }
    if (event.address) lines.push(`Address: ${event.address}`);

    let priority = 3;
    let tags = ['calendar'];
    if (event.eventType === 'SPOM_SEAT_REOPENED') {
      priority = 5;
      tags = ['rotating_light'];
    } else if (event.eventType === 'SPOM_NEW_SLOT') {
      priority = 4;
      tags = ['sparkles'];
    } else if (event.eventType === 'SPOM_FULL') {
      priority = 3;
      tags = ['lock'];
    }

    return {
      title,
      message: lines.join('\n'),
      priority,
      tags,
      click: SPOM_URL,
      actions: buildNtfyActions({ manageUrl, actionUrls, preferManage: true }),
    };
  }

  const dates = event.fromDate
    ? `${event.fromDate}${event.toDate ? ` to ${event.toDate}` : ''}`
    : '';
  const lines = [
    `Batch: ${event.batchNo}`,
    `Seats: ${seatsText}`,
    `City: ${event.pouName || 'ICAI Center'}`,
    `Course: ${event.courseName || 'ICITSS / AICITSS'}`,
  ];
  if (dates) lines.push(`Dates: ${dates}`);
  if (event.batchTime) lines.push(`Timing: ${event.batchTime}`);
  if (event.openFor) lines.push(`Open For: ${event.openFor}`);

  let priority = 3;
  let tags = ['bar_chart'];
  if (event.eventType === 'SEAT_REOPENED') {
    priority = 5;
    tags = ['rotating_light'];
  } else if (event.eventType === 'NEW_BATCH') {
    priority = 4;
    tags = ['sparkles'];
  } else if (event.eventType === 'BATCH_FULL') {
    priority = 3;
    tags = ['lock'];
  }

  return {
    title,
    message: lines.join('\n'),
    priority,
    tags,
    click: ICAI_URL,
    actions: buildNtfyActions({ manageUrl, actionUrls, preferManage: true }),
  };
}

function formatSummaryLinesForNtfy(summary) {
  const pins = Array.isArray(summary?.pins) ? summary.pins : [];
  const watches = Array.isArray(summary?.watches) ? summary.watches : [];
  const spomWatches = Array.isArray(summary?.spomWatches) ? summary.spomWatches : [];
  const lines = [];

  if (pins.length) {
    lines.push(`Currently Monitoring (${pins.length}):`);
    pins.slice(0, 5).forEach((p) => {
      const dates = p.from_date ? `${p.from_date}${p.to_date ? ` - ${p.to_date}` : ''}` : '';
      const sched = [dates, p.batch_time].filter(Boolean).join(' · ');
      lines.push(`• ${p.batch_no} — ${p.last_seats ?? 0} seats (${p.pou_name || ''})`);
      if (sched) lines.push(`  ${sched}`);
    });
    if (pins.length > 5) lines.push(`• +${pins.length - 5} more batch(es)`);
  } else {
    lines.push('Currently Monitoring: None yet');
  }

  lines.push('');
  if (watches.length) {
    lines.push(`Monitoring Batches in City (${watches.length}):`);
    watches.slice(0, 5).forEach((w) => {
      lines.push(`• ${w.pou_name} (${w.course_name})`);
    });
    if (watches.length > 5) lines.push(`• +${watches.length - 5} more city monitor(s)`);
  } else {
    lines.push('Monitoring Batches in City: None yet');
  }

  lines.push('');
  if (spomWatches.length) {
    lines.push(`SPOM Exam Monitors (${spomWatches.length}):`);
    spomWatches.slice(0, 5).forEach((s) => {
      const openInfo = s.open_dates_count > 0
        ? `${s.total_open_seats} seats across ${s.open_dates_count} date(s)`
        : 'no open seats right now';
      lines.push(`• ${s.city_name} — ${s.centre_name} (${openInfo})`);
    });
    if (spomWatches.length > 5) lines.push(`• +${spomWatches.length - 5} more SPOM monitor(s)`);
  } else {
    lines.push('SPOM Exam Monitors: None yet');
  }

  return lines;
}

export function buildNtfyWelcomeNotice(summary, manageUrl = '', actionUrls = null) {
  const lines = [
    ...formatSummaryLinesForNtfy(summary),
    '',
    'Alerts ping automatically only on new batches or seat changes. Tap buttons below anytime!',
  ];

  return {
    title: 'ICAI Batch Monitor — ntfy Active!',
    message: lines.join('\n'),
    priority: 4,
    tags: ['white_check_mark'],
    click: manageUrl || ICAI_URL,
    actions: buildNtfyActions({ manageUrl, actionUrls, preferManage: true }),
  };
}

export function buildNtfyListNotice({ summary, manageUrl = '', actionUrls = null, title = 'Your Active Monitors' }) {
  const lines = formatSummaryLinesForNtfy(summary);
  return {
    title,
    message: lines.join('\n'),
    priority: 3,
    tags: ['clipboard'],
    click: manageUrl || ICAI_URL,
    actions: buildNtfyActions({ manageUrl, actionUrls, preferManage: true }),
  };
}

export async function sendNtfyNotice({ topic, title, message, priority = 3, tags = ['bell'], click = ICAI_URL, actions, token = '', baseUrl = 'https://ntfy.sh' }) {
  const cleanTopic = normalizeNtfyTopic(topic);
  if (!cleanTopic) return { ok: false, error: 'Invalid ntfy topic' };
  const url = baseUrl.replace(/\/+$/, '');
  try {
    const payload = {
      topic: cleanTopic,
      title,
      message,
      priority,
      tags,
      click,
    };
    if (Array.isArray(actions) && actions.length) payload.actions = actions;
    const headers = { 'Content-Type': 'application/json; charset=utf-8' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return {
      ok: res.ok,
      status: res.status,
      error: res.ok ? null : await res.text().catch(() => `HTTP ${res.status}`),
    };
  } catch (err) {
    return { ok: false, status: 0, error: err?.message || String(err) };
  }
}

export async function sendNtfyAlert({ topic, event, manageUrl = '', actionUrls = null, token = '', baseUrl = 'https://ntfy.sh' }) {
  const payload = buildNtfyMessage(event, manageUrl, actionUrls);
  return sendNtfyNotice({ topic, token, baseUrl, ...payload });
}
