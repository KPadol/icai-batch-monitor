function getOrInitProfileId() {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('p');
  if (fromUrl && /^[a-zA-Z0-9_-]{4,48}$/.test(fromUrl)) {
    localStorage.setItem('icai_profile_id', fromUrl);
    params.delete('p');
    const qs = params.toString();
    history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
    return fromUrl;
  }

  let saved = localStorage.getItem('icai_profile_id');
  if (!saved || !/^[a-zA-Z0-9_-]{4,48}$/.test(saved)) {
    const rand = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
    saved = `stu_${rand}`;
    localStorage.setItem('icai_profile_id', saved);
  }
  return saved;
}

const state = {
  profileId: getOrInitProfileId(),
  mode: 'batches',
  meta: null,
  dashboard: null,
  pous: [],
  liveBatches: [],
  liveTargetKey: '',
  spomCities: [],
  spomCentres: [],
  spomLiveCentres: [],
  spomTargetKey: '',
  spomExpandedSlots: {},
  lastAlertId: 0,
};

const els = {
  profileBtn: document.getElementById('profile-btn'),
  portalLink: document.getElementById('portal-link'),
  portalLinkLabel: document.getElementById('portal-link-label'),
  profileModal: document.getElementById('profile-modal'),
  profileCloseBtn: document.getElementById('profile-close-btn'),
  profileSignedInBox: document.getElementById('profile-signed-in-box'),
  profileAuthBox: document.getElementById('profile-auth-box'),
  profileHandleDisplay: document.getElementById('profile-handle-display'),
  profileNameDisplay: document.getElementById('profile-name-display'),
  profileCopyLinkBtn: document.getElementById('profile-copy-link-btn'),
  profileSignoutBtn: document.getElementById('profile-signout-btn'),
  profileLoginForm: document.getElementById('profile-login-form'),
  profileRegisterForm: document.getElementById('profile-register-form'),
  loginHandleInput: document.getElementById('login-handle-input'),
  loginPinInput: document.getElementById('login-pin-input'),
  regHandleInput: document.getElementById('reg-handle-input'),
  regNameInput: document.getElementById('reg-name-input'),
  regPinInput: document.getElementById('reg-pin-input'),
  lastCheckedLine: document.getElementById('last-checked-line'),
  alertBarDesc: document.getElementById('alert-bar-desc'),
  ntfyBtn: document.getElementById('ntfy-btn'),
  ntfyModal: document.getElementById('ntfy-modal'),
  ntfyCloseBtn: document.getElementById('ntfy-close-btn'),
  ntfyForm: document.getElementById('ntfy-form'),
  ntfyTopicInput: document.getElementById('ntfy-topic-input'),
  ntfyCopyBtn: document.getElementById('ntfy-copy-btn'),
  ntfySaveBtn: document.getElementById('ntfy-save-btn'),
  ntfyOpenLink: document.getElementById('ntfy-open-link'),
  ntfyDisableBtn: document.getElementById('ntfy-disable-btn'),
  tgDmBtn: document.getElementById('tg-dm-btn'),
  tgDmLabel: document.getElementById('tg-dm-label'),
  modeBatchesBtn: document.getElementById('mode-batches-btn'),
  modeSpomBtn: document.getElementById('mode-spom-btn'),
  explorerForm: document.getElementById('explorer-form'),
  spomForm: document.getElementById('spom-form'),
  regionSelect: document.getElementById('region-select'),
  pouSelect: document.getElementById('pou-select'),
  courseSelect: document.getElementById('course-select'),
  spomCountrySelect: document.getElementById('spom-country-select'),
  spomStateSelect: document.getElementById('spom-state-select'),
  spomCitySelect: document.getElementById('spom-city-select'),
  spomCentreSelect: document.getElementById('spom-centre-select'),
  refreshBatchesBtn: document.getElementById('refresh-batches-btn'),
  watchCityBtn: document.getElementById('watch-city-btn'),
  watchSpomBtn: document.getElementById('watch-spom-btn'),
  statusLine: document.getElementById('status-line'),
  explorerMeta: document.getElementById('explorer-meta'),
  explorerLoader: document.getElementById('explorer-loader'),
  batchesTableWrap: document.getElementById('batches-table-wrap'),
  spomTableWrap: document.getElementById('spom-table-wrap'),
  batchesTbody: document.getElementById('batches-tbody'),
  spomTbody: document.getElementById('spom-tbody'),
  pinsList: document.getElementById('pins-list'),
  watchesList: document.getElementById('watches-list'),
  spomWatchesList: document.getElementById('spom-watches-list'),
  alertsList: document.getElementById('alerts-list'),
  countPins: document.getElementById('count-pins'),
  countWatches: document.getElementById('count-watches'),
  countSpom: document.getElementById('count-spom'),
  countAlerts: document.getElementById('count-alerts'),
  adminModal: document.getElementById('admin-modal'),
  adminSubtitle: document.getElementById('admin-subtitle'),
  adminCloseBtn: document.getElementById('admin-close-btn'),
  adminLoginForm: document.getElementById('admin-login-form'),
  adminUnlockBtn: document.getElementById('admin-unlock-btn'),
  adminLockBtn: document.getElementById('admin-lock-btn'),
  adminKeyInput: document.getElementById('admin-key-input'),
  tgConfigForm: document.getElementById('tg-config-form'),
  tgTokenInput: document.getElementById('tg-token-input'),
  tgDefaultChatInput: document.getElementById('tg-default-chat-input'),
  tgChannelUrlInput: document.getElementById('tg-channel-url-input'),
  tgChannelModeSelect: document.getElementById('tg-channel-mode-select'),
  tgTestBtn: document.getElementById('tg-test-btn'),
  tgPostWelcomeBtn: document.getElementById('tg-post-welcome-btn'),
  pollNowBtn: document.getElementById('poll-now-btn'),
  toastStack: document.getElementById('toast-stack'),
};

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg, isError = false) {
  const div = document.createElement('div');
  div.className = `toast${isError ? ' toast--error' : ''}`;
  div.textContent = msg;
  els.toastStack.appendChild(div);
  setTimeout(() => div.remove(), 3600);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Profile-Id': state.profileId,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function formatPlainAlert(a) {
  if (a.event_type === 'SPOM_NEW_SLOT') {
    return `SPOM slot opened: ${a.batch_no} (${a.new_seats} seats)`;
  }
  if (a.event_type === 'SPOM_SEAT_REOPENED') {
    return `SPOM seats available: ${a.batch_no} (${a.new_seats} left)`;
  }
  if (a.event_type === 'SPOM_FULL') {
    return `SPOM slot full: ${a.batch_no} (0 seats)`;
  }
  if (a.event_type === 'SPOM_SEAT_CHANGE') {
    return `SPOM seats updated: ${a.batch_no} (${a.prev_seats} → ${a.new_seats})`;
  }
  if (a.event_type === 'NEW_BATCH') {
    return `New batch in ${a.pou_name}: ${a.batch_no} (${a.new_seats} seats)`;
  }
  if (a.event_type === 'SEAT_REOPENED') {
    return `Seats reopened in ${a.pou_name}: ${a.batch_no} (${a.new_seats} left)`;
  }
  if (a.event_type === 'BATCH_FULL') {
    return `${a.batch_no} (${a.pou_name}) is now full`;
  }
  return `${a.batch_no} (${a.pou_name}): ${a.prev_seats} → ${a.new_seats} seats`;
}

function renderDashboard(data) {
  state.dashboard = data;
  const { stats, pins, watches, spomWatches = [], alerts, telegram, ntfy = {} } = data;

  els.countPins.textContent = pins.length;
  els.countWatches.textContent = watches.length;
  els.countSpom.textContent = spomWatches.length;
  els.countAlerts.textContent = alerts.length;

  if (data.profile?.handle) {
    els.profileBtn.textContent = `@${data.profile.handle}`;
    els.profileBtn.classList.add('btn-pin-active');
    els.profileSignedInBox.hidden = false;
    els.profileAuthBox.hidden = true;
    els.profileHandleDisplay.textContent = `@${data.profile.handle}`;
    els.profileNameDisplay.textContent = data.profile.displayName || 'Synced across your devices';
  } else {
    els.profileBtn.textContent = 'Profile / Sync';
    els.profileBtn.classList.remove('btn-pin-active');
    els.profileSignedInBox.hidden = true;
    els.profileAuthBox.hidden = false;
  }

  els.lastCheckedLine.textContent = stats.lastPollAt
    ? `Checked ${new Date(stats.lastPollAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : 'ICITSS · AICITSS';

  const topicSeed = (data.profile?.handle || state.profileId)
    .replace(/^(stu_|tg_|p_)/i, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toLowerCase();
  const shortSlug = (topicSeed || 'alert1').slice(0, 6).padEnd(4, '0');
  const defaultTopic = `icai-${shortSlug}`;
  const activeTopic = ntfy.topic || defaultTopic;
  if (document.activeElement !== els.ntfyTopicInput) {
    els.ntfyTopicInput.value = activeTopic;
  }
  els.ntfyOpenLink.href = `https://ntfy.sh/${encodeURIComponent(activeTopic)}`;
  els.ntfyBtn.classList.toggle('btn-pin-active', Boolean(ntfy.active));
  els.ntfyBtn.textContent = ntfy.active ? 'ntfy Active ✓' : 'Phone Push (ntfy)';
  els.ntfySaveBtn.textContent = ntfy.active ? 'Update Topic' : 'Enable Alerts';
  els.ntfyDisableBtn.hidden = !ntfy.active;

  if (telegram.configured && telegram.botUsername) {
    els.tgDmBtn.hidden = false;
    els.tgDmBtn.href = `https://t.me/${encodeURIComponent(telegram.botUsername)}?start=${encodeURIComponent(state.profileId)}`;
    els.tgDmBtn.classList.toggle('is-active', Boolean(telegram.linkedToProfile));
    els.tgDmLabel.textContent = telegram.linkedToProfile ? 'Telegram Linked ✓' : 'Get Telegram Alerts ↗';
    if (telegram.linkedToProfile && ntfy.active) {
      els.alertBarDesc.textContent = 'Telegram & ntfy alerts active — notified on batch launches & seat changes.';
    } else if (telegram.linkedToProfile) {
      els.alertBarDesc.textContent = 'Telegram bot linked — alerts will arrive for your monitored batches & cities.';
    } else if (ntfy.active) {
      els.alertBarDesc.textContent = `ntfy active (${ntfy.topic}) — mobile pings fire when batches or seats change.`;
    } else {
      els.alertBarDesc.textContent = 'Receive alerts on Telegram or free ntfy phone push only when batches or seats change.';
    }
  } else {
    els.tgDmBtn.hidden = true;
    els.alertBarDesc.textContent = ntfy.active
      ? `ntfy active (${ntfy.topic}) — mobile pings fire when batches or seats change.`
      : 'Use free ntfy phone push to get alerts only when batches or seats change.';
  }

  if (telegram.defaultChatId && !els.tgDefaultChatInput.value) {
    els.tgDefaultChatInput.value = telegram.defaultChatId;
  }
  if (telegram.channelUrl && !els.tgChannelUrlInput.value) {
    els.tgChannelUrlInput.value = telegram.channelUrl;
  }
  if (telegram.channelMode && els.tgChannelModeSelect) {
    els.tgChannelModeSelect.value = telegram.channelMode;
  }

  if (!pins.length) {
    els.pinsList.innerHTML = '<li class="empty-item">No batches currently monitoring.</li>';
  } else {
    els.pinsList.innerHTML = pins.map((p) => {
      const seatClass = p.last_seats === 0 ? 'full' : p.last_seats <= 5 ? 'low' : 'open';
      const seatLabel = p.last_seats === 0 ? 'Full' : `${p.last_seats} left`;
      const dates = p.from_date && p.to_date
        ? `${p.from_date} – ${p.to_date}`
        : (p.from_date || p.to_date || '');
      const schedule = [dates, p.batch_time].filter(Boolean).join(' · ');
      return `
        <li class="clean-item">
          <div class="clean-item-main">
            <span class="clean-item-title batch-code">${esc(p.batch_no)}</span>
            <span class="sub-line pin-meta">
              <span class="seat-badge seat-badge--${seatClass}">${esc(seatLabel)}</span>
              <span>· ${esc(p.pou_name)}${p.course_name ? ` (${esc(p.course_name)})` : ''}</span>
            </span>
            ${schedule ? `<span class="sub-line pin-schedule">${esc(schedule)}</span>` : ''}
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-unpin="${esc(p.batch_no)}">Remove</button>
        </li>
      `;
    }).join('');
  }

  if (!watches.length) {
    els.watchesList.innerHTML = '<li class="empty-item">No city monitors added yet.</li>';
  } else {
    els.watchesList.innerHTML = watches.map((w) => `
      <li class="clean-item">
        <div class="clean-item-main">
          <span class="clean-item-title">${esc(w.pou_name)}</span>
          <span class="sub-line">${esc(w.course_name)}</span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-unwatch="${esc(w.id)}">Remove</button>
      </li>
    `).join('');
  }

  if (!spomWatches.length) {
    els.spomWatchesList.innerHTML = '<li class="empty-item">No SPOM exam cities or centres monitored yet.</li>';
  } else {
    els.spomWatchesList.innerHTML = spomWatches.map((s) => {
      const seatClass = s.open_dates_count > 0 ? 'open' : 'full';
      const seatText = s.open_dates_count > 0
        ? `${s.total_open_seats} seats (${s.open_dates_count}d)`
        : '0 open seats';
      return `
        <li class="clean-item">
          <div class="clean-item-main">
            <span class="clean-item-title">${esc(s.city_name)}${s.state_name ? ` · ${esc(s.state_name)}` : ''}</span>
            <span class="sub-line pin-meta">
              <span class="seat-badge seat-badge--${seatClass}">${esc(seatText)}</span>
              <span>· ${esc(s.centre_name)}</span>
            </span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-unwatch-spom="${esc(s.id)}">Remove</button>
        </li>
      `;
    }).join('');
  }

  if (!alerts.length) {
    els.alertsList.innerHTML = '<li class="empty-item">No updates yet.</li>';
  } else {
    const newestId = alerts[0].id;
    if (state.lastAlertId && newestId > state.lastAlertId) {
      showToast(formatPlainAlert(alerts[0]));
    }
    state.lastAlertId = newestId;

    els.alertsList.innerHTML = alerts.map((a) => `
      <li class="clean-item">
        <div class="clean-item-main">
          <span class="clean-item-title">${esc(formatPlainAlert(a))}</span>
          <span class="sub-line">${esc(new Date(a.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}</span>
        </div>
      </li>
    `).join('');
  }

  renderLiveBatchesTable();
}

function renderLiveBatchesTable() {
  const batches = state.liveBatches;
  if (!batches.length) {
    els.batchesTbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No batches available for this selection.</td></tr>';
    return;
  }

  const pinnedSet = new Set((state.dashboard?.pins || []).map((p) => p.batch_no));

  els.batchesTbody.innerHTML = batches.map((b, idx) => {
    const seats = Number(b.availableSeats ?? 0);
    const seatClass = seats === 0 ? 'full' : seats <= 5 ? 'low' : 'open';
    const seatText = seats === 0 ? 'Full (0)' : `${seats} left`;
    const isPinned = pinnedSet.has(b.batchNo);

    return `
      <tr>
        <td>
          <div class="batch-code">${esc(b.batchNo)}</div>
          <div class="sub-line">${esc(b.courseName)}</div>
        </td>
        <td><span class="seat-badge seat-badge--${seatClass}">${esc(seatText)}</span></td>
        <td>
          <div>${esc(b.fromDate)} – ${esc(b.toDate)}</div>
          <div class="sub-line">${esc(b.batchTime)}</div>
        </td>
        <td>${esc(b.openFor)}</td>
        <td class="th-right">
          <button
            type="button"
            class="btn btn-sm ${isPinned ? 'btn-pin-active' : ''}"
            data-toggle-pin-idx="${idx}"
          >
            ${isPinned ? 'Monitoring ✓' : 'Monitor'}
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function renderSpomAvailabilityTable() {
  const centres = state.spomLiveCentres || [];
  if (!centres.length) {
    els.spomTbody.innerHTML = `
      <tr>
        <td colspan="4" class="empty-cell">
          No SPOM test centres found for this city. Click "+ Monitor SPOM" to be notified if ICAI adds any.
        </td>
      </tr>
    `;
    return;
  }

  const cityId = els.spomCitySelect.value;
  const watchedSet = new Set((state.dashboard?.spomWatches || []).map((w) => `${w.city_id}:${w.centre_id}`));

  els.spomTbody.innerHTML = centres.map((c, idx) => {
    const totalSeats = Number(c.totalSeats ?? 0);
    const seatClass = totalSeats === 0 ? 'full' : totalSeats <= 5 ? 'low' : 'open';
    const seatLabel = totalSeats === 0 ? 'Full (0)' : `${totalSeats} seats`;
    const isWatched = watchedSet.has(`${cityId}:${c.centreId}`);
    const dates = c.dates || [];

    const dateHtml = dates.length
      ? `<div class="spom-dates">${dates.slice(0, 12).map((d) => {
          const pillCls = d.totalSeats > 0 ? 'spom-date-pill--open' : 'spom-date-pill--full';
          return `<button type="button" class="spom-date-pill ${pillCls}" data-spom-date="${esc(d.date)}" data-spom-centre="${esc(c.centreId)}" title="Click to view time slots">${esc(d.date)} (${d.totalSeats})</button>`;
        }).join('')}${dates.length > 12 ? `<span class="sub-line">+${dates.length - 12} more</span>` : ''}</div>`
      : `<span class="sub-line">${esc(c.noSlotsMessage || 'No slots listed right now')}</span>`;

    const expandedKeyPrefix = `${c.centreId}::`;
    const expandedEntry = Object.entries(state.spomExpandedSlots).find(([k]) => k.startsWith(expandedKeyPrefix));
    let slotDetailHtml = '';
    if (expandedEntry) {
      const [expKey, slots] = expandedEntry;
      const expDate = expKey.slice(expandedKeyPrefix.length);
      if (slots === 'loading') {
        slotDetailHtml = `<div class="spom-timeslot-box">Loading time slots for ${esc(expDate)}…</div>`;
      } else if (Array.isArray(slots) && slots.length) {
        slotDetailHtml = `<div class="spom-timeslot-box"><strong>${esc(expDate)}:</strong> ${slots.map((s) => `<span>${esc(s.timeSlot)}: <strong>${s.availableSeats}</strong></span>`).join(' · ')}</div>`;
      } else {
        slotDetailHtml = `<div class="spom-timeslot-box">${esc(expDate)}: No slot timings returned.</div>`;
      }
    }

    return `
      <tr>
        <td>
          <div class="clean-item-title">${esc(c.centreName)}</div>
          ${c.address ? `<div class="sub-line">${esc(c.address)}</div>` : ''}
        </td>
        <td>
          <span class="seat-badge seat-badge--${seatClass}">${esc(seatLabel)}</span>
          ${dates.length ? `<div class="sub-line">${c.openSlotCount ?? c.availableDatesCount ?? 0}/${dates.length} dates open</div>` : ''}
        </td>
        <td>
          ${dateHtml}
          ${slotDetailHtml}
        </td>
        <td class="th-right">
          <button
            type="button"
            class="btn btn-sm ${isWatched ? 'btn-pin-active' : ''}"
            data-toggle-spom-idx="${idx}"
          >
            ${isWatched ? 'Monitoring ✓' : 'Monitor'}
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function setMonitorMode(mode) {
  state.mode = mode === 'spom' ? 'spom' : 'batches';
  const isSpom = state.mode === 'spom';

  els.modeBatchesBtn.classList.toggle('is-active', !isSpom);
  els.modeBatchesBtn.setAttribute('aria-pressed', String(!isSpom));
  els.modeSpomBtn.classList.toggle('is-active', isSpom);
  els.modeSpomBtn.setAttribute('aria-pressed', String(isSpom));

  els.explorerForm.hidden = isSpom;
  els.batchesTableWrap.hidden = isSpom;
  els.spomForm.hidden = !isSpom;
  els.spomTableWrap.hidden = !isSpom;

  if (isSpom) {
    els.portalLink.href = state.meta?.spomUrl || 'https://spmt.icai.org/ICAI/LoginAction_showSlotDetails.action';
    els.portalLinkLabel.innerHTML = 'SPOM Portal <span class="sheen-shift" aria-hidden="true">↗</span>';
    els.refreshBatchesBtn.disabled = !els.spomCitySelect.value;
  } else {
    els.portalLink.href = state.meta?.icaiUrl || 'https://www.icaionlineregistration.org/launchbatchdetail.aspx';
    els.portalLinkLabel.innerHTML = 'ICAI Portal <span class="sheen-shift" aria-hidden="true">↗</span>';
    els.refreshBatchesBtn.disabled = !(els.regionSelect.value && els.pouSelect.value);
  }
}

async function refreshDashboard() {
  const data = await api('/api/state');
  renderDashboard(data);
}

async function loadPousForRegion(regionId) {
  const cacheKey = `icai_pous_v1_${regionId}`;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (cached && Date.now() - cached.ts < 86400000 && Array.isArray(cached.pous) && cached.pous.length) {
      state.pous = cached.pous;
      els.pouSelect.innerHTML = '<option value="">Select city…</option>' +
        state.pous.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
      els.pouSelect.disabled = false;
      return;
    }
  } catch {
    // Ignore
  }

  els.pouSelect.disabled = true;
  els.refreshBatchesBtn.disabled = true;
  els.watchCityBtn.disabled = true;
  els.pouSelect.innerHTML = '<option value="">Loading…</option>';
  try {
    const data = await api(`/api/icai/pous?region=${encodeURIComponent(regionId)}`);
    state.pous = data.pous || [];
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), pous: state.pous }));
    } catch {
      // Ignore
    }
    els.pouSelect.innerHTML = '<option value="">Select city…</option>' +
      state.pous.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
    els.pouSelect.disabled = false;
  } catch (err) {
    els.pouSelect.innerHTML = '<option value="">Failed to load</option>';
    showToast(err.message, true);
  }
}

async function fetchLiveBatches(force = false) {
  const regionId = els.regionSelect.value;
  const pouId = els.pouSelect.value;
  const courseId = els.courseSelect.value;
  if (!regionId || !pouId) return;

  const pouName = els.pouSelect.options[els.pouSelect.selectedIndex]?.textContent || pouId;
  const qs = `region=${encodeURIComponent(regionId)}&pou=${encodeURIComponent(pouId)}&course=${encodeURIComponent(courseId)}`;
  state.liveTargetKey = `${regionId}:${pouId}:${courseId}`;
  els.statusLine.hidden = false;

  try {
    const cached = await api(`/api/icai/batches?${qs}&cacheOnly=1`);
    if (cached.batches && cached.batches.length) {
      state.liveBatches = cached.batches;
      els.explorerMeta.textContent = `${state.liveBatches.length} batch(es) · ${pouName}`;
      renderLiveBatchesTable();
    }
  } catch {
    // Non-fatal
  }

  els.explorerLoader.hidden = false;
  els.refreshBatchesBtn.disabled = true;
  try {
    const data = await api(`/api/icai/batches?${qs}${force ? '&force=1' : ''}`);
    state.liveBatches = data.batches || [];
    const ts = data.fetchedAt ? new Date(data.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'just now';
    els.explorerMeta.textContent = `${state.liveBatches.length} batch(es) · ${pouName} · ${ts}`;
    renderLiveBatchesTable();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.explorerLoader.hidden = true;
    els.refreshBatchesBtn.disabled = false;
  }
}

async function watchCurrentCityCourse() {
  const regionId = els.regionSelect.value;
  const regionName = els.regionSelect.options[els.regionSelect.selectedIndex]?.textContent || regionId;
  const pouId = els.pouSelect.value;
  const pouName = els.pouSelect.options[els.pouSelect.selectedIndex]?.textContent || pouId;
  const courseId = els.courseSelect.value;
  const courseName = els.courseSelect.options[els.courseSelect.selectedIndex]?.textContent || courseId;
  const targetKey = `${regionId}:${pouId}:${courseId}`;

  els.watchCityBtn.disabled = true;
  try {
    const initialBatches = state.liveTargetKey === targetKey && state.liveBatches.length
      ? state.liveBatches
      : undefined;
    await api('/api/watches', {
      method: 'POST',
      body: JSON.stringify({ profileId: state.profileId, regionId, regionName, pouId, pouName, courseId, courseName, initialBatches }),
    });
    await refreshDashboard();
    showToast(`Monitoring new batches in ${pouName}.`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.watchCityBtn.disabled = false;
  }
}

async function loadSpomStatesForCountry(countryId) {
  if (String(countryId) === '1' && Array.isArray(state.meta?.spomIndiaStates)) {
    els.spomStateSelect.innerHTML = '<option value="">Select state…</option>' +
      state.meta.spomIndiaStates.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    els.spomStateSelect.disabled = false;
    return;
  }
  els.spomStateSelect.disabled = true;
  els.spomStateSelect.innerHTML = '<option value="">Loading…</option>';
  try {
    const data = await api(`/api/spom/states?country=${encodeURIComponent(countryId)}`);
    els.spomStateSelect.innerHTML = '<option value="">Select state…</option>' +
      (data.states || []).map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    els.spomStateSelect.disabled = false;
  } catch (err) {
    els.spomStateSelect.innerHTML = '<option value="">Failed to load</option>';
    showToast(err.message, true);
  }
}

async function loadSpomCitiesForState(stateId) {
  els.spomCitySelect.disabled = true;
  els.spomCentreSelect.disabled = true;
  els.spomCentreSelect.innerHTML = '<option value="ALL">All Test Centres</option>';
  els.watchSpomBtn.disabled = true;
  els.refreshBatchesBtn.disabled = true;

  const cacheKey = `spom_cities_v1_${stateId}`;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (cached && Date.now() - cached.ts < 86400000 && Array.isArray(cached.cities) && cached.cities.length) {
      state.spomCities = cached.cities;
      els.spomCitySelect.innerHTML = '<option value="">Select city…</option>' +
        state.spomCities.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
      els.spomCitySelect.disabled = false;
      return;
    }
  } catch {
    // Ignore
  }

  els.spomCitySelect.innerHTML = '<option value="">Loading cities…</option>';
  try {
    const data = await api(`/api/spom/cities?state=${encodeURIComponent(stateId)}`);
    state.spomCities = data.cities || [];
    localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), cities: state.spomCities }));
    els.spomCitySelect.innerHTML = '<option value="">Select city…</option>' +
      state.spomCities.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    els.spomCitySelect.disabled = false;
  } catch (err) {
    els.spomCitySelect.innerHTML = '<option value="">Failed to load</option>';
    showToast(err.message, true);
  }
}

async function fetchSpomAvailability(force = false) {
  const countryId = els.spomCountrySelect.value || '1';
  const stateId = els.spomStateSelect.value;
  const cityId = els.spomCitySelect.value;
  const centreId = els.spomCentreSelect.value || 'ALL';
  if (!stateId || !cityId) return;

  const cityName = els.spomCitySelect.options[els.spomCitySelect.selectedIndex]?.textContent || cityId;
  const qs = `country=${encodeURIComponent(countryId)}&state=${encodeURIComponent(stateId)}&city=${encodeURIComponent(cityId)}&centre=${encodeURIComponent(centreId)}`;
  state.spomTargetKey = `${cityId}:${centreId}`;
  state.spomExpandedSlots = {};
  els.statusLine.hidden = false;

  const fillCentreDropdown = (allCentres) => {
    if (!Array.isArray(allCentres) || !allCentres.length) return;
    state.spomCentres = allCentres;
    const prev = els.spomCentreSelect.value || 'ALL';
    els.spomCentreSelect.innerHTML = '<option value="ALL">All Test Centres</option>' +
      allCentres.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    if ([...els.spomCentreSelect.options].some((o) => o.value === prev)) {
      els.spomCentreSelect.value = prev;
    }
    els.spomCentreSelect.disabled = false;
  };

  try {
    const cached = await api(`/api/spom/availability?${qs}&cacheOnly=1`);
    fillCentreDropdown(cached.allCentres);
    if (cached.centres && cached.centres.length) {
      state.spomLiveCentres = cached.centres;
      els.explorerMeta.textContent = `SPOM · ${cached.centres.length} centre(s) · ${cityName}`;
      renderSpomAvailabilityTable();
    }
  } catch {
    // Non-fatal
  }

  els.explorerLoader.hidden = false;
  els.refreshBatchesBtn.disabled = true;
  try {
    const data = await api(`/api/spom/availability?${qs}${force ? '&force=1' : ''}`);
    fillCentreDropdown(data.allCentres);
    state.spomLiveCentres = data.centres || [];
    const totalSeats = state.spomLiveCentres.reduce((acc, c) => acc + Number(c.totalSeats || 0), 0);
    const ts = data.fetchedAt ? new Date(data.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'just now';
    els.explorerMeta.textContent = `SPOM · ${state.spomLiveCentres.length} centre(s) · ${totalSeats} open seats · ${cityName} · ${ts}`;
    renderSpomAvailabilityTable();
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.explorerLoader.hidden = true;
    els.refreshBatchesBtn.disabled = false;
  }
}

async function watchCurrentSpom() {
  const countryId = els.spomCountrySelect.value || '1';
  const countryName = els.spomCountrySelect.options[els.spomCountrySelect.selectedIndex]?.textContent || 'India';
  const stateId = els.spomStateSelect.value;
  const stateName = els.spomStateSelect.options[els.spomStateSelect.selectedIndex]?.textContent || '';
  const cityId = els.spomCitySelect.value;
  const cityName = els.spomCitySelect.options[els.spomCitySelect.selectedIndex]?.textContent || cityId;
  const centreId = els.spomCentreSelect.value || 'ALL';
  const centreName = els.spomCentreSelect.options[els.spomCentreSelect.selectedIndex]?.textContent || 'All Test Centres';

  els.watchSpomBtn.disabled = true;
  try {
    const targetKey = `${cityId}:${centreId}`;
    const initialCentres = state.spomTargetKey === targetKey && state.spomLiveCentres.length
      ? state.spomLiveCentres
      : undefined;
    await api('/api/spom/watches', {
      method: 'POST',
      body: JSON.stringify({
        profileId: state.profileId,
        countryId,
        countryName,
        stateId,
        stateName,
        cityId,
        cityName,
        centreId,
        centreName,
        initialCentres,
      }),
    });
    await refreshDashboard();
    renderSpomAvailabilityTable();
    showToast(`Monitoring SPOM slots for ${centreId === 'ALL' ? cityName : centreName}.`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.watchSpomBtn.disabled = false;
  }
}

function setupTabs() {
  // Adapted from HyperUI Application Tabs (2-dark.html)
  document.querySelectorAll('[role="tablist"]').forEach((tabListEl) => {
    const tabEls = [...tabListEl.querySelectorAll('[role="tab"]')];

    function selectTab(selectedEl) {
      tabEls.forEach((tabEl) => {
        const isSelected = tabEl === selectedEl;
        tabEl.setAttribute('aria-selected', String(isSelected));
        tabEl.tabIndex = isSelected ? 0 : -1;
        document.getElementById(tabEl.getAttribute('aria-controls')).hidden = !isSelected;
      });
    }

    tabEls.forEach((tabEl, index) => {
      tabEl.addEventListener('click', () => selectTab(tabEl));
      tabEl.addEventListener('keydown', (event) => {
        let nextIndex;
        if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabEls.length;
        else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabEls.length) % tabEls.length;
        else if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = tabEls.length - 1;
        else return;
        event.preventDefault();
        tabEls[nextIndex].focus();
        selectTab(tabEls[nextIndex]);
      });
    });
  });
}

function setAdminUnlocked(unlocked) {
  els.adminLoginForm.hidden = unlocked;
  els.tgConfigForm.hidden = !unlocked;
  els.adminSubtitle.textContent = unlocked
    ? 'Manage Telegram channel & manual checks.'
    : 'Enter your admin password to continue.';
}

async function verifyAdminKey(key) {
  await api('/api/admin/verify', {
    headers: { 'X-Admin-Key': key },
  });
  sessionStorage.setItem('icai_admin_key', key);
  setAdminUnlocked(true);
}

function syncAdminHash() {
  const open = window.location.hash === '#admin';
  els.adminModal.hidden = !open;
  if (!open) return;

  const savedKey = sessionStorage.getItem('icai_admin_key');
  if (savedKey) {
    els.adminKeyInput.value = savedKey;
    verifyAdminKey(savedKey).catch(() => {
      sessionStorage.removeItem('icai_admin_key');
      setAdminUnlocked(false);
    });
  } else {
    setAdminUnlocked(false);
  }
}

async function copySyncLink() {
  const syncUrl = `${window.location.origin}/?p=${encodeURIComponent(state.profileId)}`;
  try {
    await navigator.clipboard.writeText(syncUrl);
    showToast('Sync link copied!');
  } catch {
    window.prompt('Copy your sync link:', syncUrl);
  }
}

async function init() {
  setupTabs();
  syncAdminHash();
  window.addEventListener('hashchange', syncAdminHash);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els.profileModal.hidden) els.profileModal.hidden = true;
      if (!els.adminModal.hidden) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
        syncAdminHash();
      }
    }
  });

  els.adminCloseBtn.addEventListener('click', () => {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    syncAdminHash();
  });

  try {
    state.meta = await api('/api/meta');
    els.regionSelect.innerHTML = '<option value="">Select…</option>' +
      state.meta.regions.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
    els.courseSelect.innerHTML = '<option value="ALL">All Courses</option>' +
      state.meta.courses.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    if (Array.isArray(state.meta.spomCountries)) {
      els.spomCountrySelect.innerHTML = state.meta.spomCountries
        .map((c) => `<option value="${esc(c.id)}" ${c.id === '1' ? 'selected' : ''}>${esc(c.name)}</option>`)
        .join('');
    }
    if (Array.isArray(state.meta.spomIndiaStates)) {
      els.spomStateSelect.innerHTML = '<option value="">Select state…</option>' +
        state.meta.spomIndiaStates.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    }
    await refreshDashboard();
  } catch (err) {
    showToast(err.message, true);
  }

  els.modeBatchesBtn.addEventListener('click', () => setMonitorMode('batches'));
  els.modeSpomBtn.addEventListener('click', () => setMonitorMode('spom'));

  els.regionSelect.addEventListener('change', () => {
    if (els.regionSelect.value) {
      loadPousForRegion(els.regionSelect.value);
    } else {
      els.pouSelect.disabled = true;
      els.pouSelect.innerHTML = '<option value="">Region first</option>';
    }
  });

  els.pouSelect.addEventListener('change', () => {
    const ready = Boolean(els.regionSelect.value && els.pouSelect.value);
    els.refreshBatchesBtn.disabled = !ready;
    els.watchCityBtn.disabled = !ready;
    if (ready) fetchLiveBatches(false);
  });

  els.courseSelect.addEventListener('change', () => {
    if (els.regionSelect.value && els.pouSelect.value) {
      fetchLiveBatches(false);
    }
  });

  els.spomCountrySelect.addEventListener('change', () => {
    els.spomCitySelect.disabled = true;
    els.spomCitySelect.innerHTML = '<option value="">State first</option>';
    els.spomCentreSelect.disabled = true;
    els.spomCentreSelect.innerHTML = '<option value="ALL">All Test Centres</option>';
    els.watchSpomBtn.disabled = true;
    els.refreshBatchesBtn.disabled = true;
    loadSpomStatesForCountry(els.spomCountrySelect.value || '1');
  });

  els.spomStateSelect.addEventListener('change', () => {
    if (els.spomStateSelect.value) {
      loadSpomCitiesForState(els.spomStateSelect.value);
    } else {
      els.spomCitySelect.disabled = true;
      els.spomCitySelect.innerHTML = '<option value="">State first</option>';
    }
  });

  els.spomCitySelect.addEventListener('change', () => {
    const ready = Boolean(els.spomStateSelect.value && els.spomCitySelect.value);
    els.spomCentreSelect.innerHTML = '<option value="ALL">All Test Centres</option>';
    els.spomCentreSelect.disabled = !ready;
    els.watchSpomBtn.disabled = !ready;
    els.refreshBatchesBtn.disabled = !ready;
    if (ready) fetchSpomAvailability(false);
  });

  els.spomCentreSelect.addEventListener('change', () => {
    if (els.spomStateSelect.value && els.spomCitySelect.value) {
      fetchSpomAvailability(false);
    }
  });

  els.refreshBatchesBtn.addEventListener('click', () => {
    if (state.mode === 'spom') fetchSpomAvailability(true);
    else fetchLiveBatches(true);
  });
  els.watchCityBtn.addEventListener('click', watchCurrentCityCourse);
  els.watchSpomBtn.addEventListener('click', watchCurrentSpom);

  els.spomTbody.addEventListener('click', async (e) => {
    const dateBtn = e.target.closest('[data-spom-date]');
    if (dateBtn) {
      const centreId = dateBtn.dataset.spomCentre;
      const examDate = dateBtn.dataset.spomDate;
      const key = `${centreId}::${examDate}`;
      if (state.spomExpandedSlots[key]) {
        delete state.spomExpandedSlots[key];
        renderSpomAvailabilityTable();
        return;
      }
      state.spomExpandedSlots = { [key]: 'loading' };
      renderSpomAvailabilityTable();
      try {
        const res = await api(
          `/api/spom/timeslots?country=${encodeURIComponent(els.spomCountrySelect.value || '1')}&state=${encodeURIComponent(els.spomStateSelect.value)}&city=${encodeURIComponent(els.spomCitySelect.value)}&centre=${encodeURIComponent(centreId)}&date=${encodeURIComponent(examDate)}`,
        );
        state.spomExpandedSlots = { [key]: res.slots || [] };
      } catch (err) {
        delete state.spomExpandedSlots[key];
        showToast(err.message, true);
      }
      renderSpomAvailabilityTable();
      return;
    }

    const pinBtn = e.target.closest('[data-toggle-spom-idx]');
    if (!pinBtn) return;
    const centre = state.spomLiveCentres[Number(pinBtn.dataset.toggleSpomIdx)];
    if (!centre) return;
    const cityId = els.spomCitySelect.value;
    const watchId = `${state.profileId}::spom::${cityId}:${centre.centreId}`;
    const isWatched = (state.dashboard?.spomWatches || []).some((w) => w.id === watchId);
    try {
      if (isWatched) {
        await api(`/api/spom/watches/${encodeURIComponent(watchId)}`, { method: 'DELETE' });
        showToast(`Stopped monitoring ${centre.centreName}.`);
      } else {
        await api('/api/spom/watches', {
          method: 'POST',
          body: JSON.stringify({
            profileId: state.profileId,
            countryId: els.spomCountrySelect.value || '1',
            countryName: els.spomCountrySelect.options[els.spomCountrySelect.selectedIndex]?.textContent || 'India',
            stateId: els.spomStateSelect.value,
            stateName: els.spomStateSelect.options[els.spomStateSelect.selectedIndex]?.textContent || '',
            cityId,
            cityName: els.spomCitySelect.options[els.spomCitySelect.selectedIndex]?.textContent || cityId,
            centreId: centre.centreId,
            centreName: centre.centreName,
            initialCentres: [centre],
          }),
        });
        showToast(`Monitoring SPOM slots at ${centre.centreName}.`);
      }
      await refreshDashboard();
      renderSpomAvailabilityTable();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.batchesTbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-toggle-pin-idx]');
    if (!btn) return;
    const batch = state.liveBatches[Number(btn.dataset.togglePinIdx)];
    if (!batch) return;

    const pinnedSet = new Set((state.dashboard?.pins || []).map((p) => p.batch_no));
    try {
      if (pinnedSet.has(batch.batchNo)) {
        await api(`/api/pins/${encodeURIComponent(batch.batchNo)}`, { method: 'DELETE' });
        showToast(`Stopped monitoring ${batch.batchNo}.`);
      } else {
        const regionName = els.regionSelect.options[els.regionSelect.selectedIndex]?.textContent || batch.regionId;
        await api('/api/pins', {
          method: 'POST',
          body: JSON.stringify({ ...batch, profileId: state.profileId, regionName }),
        });
        showToast(`Monitoring ${batch.batchNo}.`);
      }
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.pinsList.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-unpin]');
    if (!btn) return;
    try {
      await api(`/api/pins/${encodeURIComponent(btn.dataset.unpin)}`, { method: 'DELETE' });
      await refreshDashboard();
      showToast(`Removed ${btn.dataset.unpin}.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.watchesList.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-unwatch]');
    if (!btn) return;
    try {
      await api(`/api/watches/${encodeURIComponent(btn.dataset.unwatch)}`, { method: 'DELETE' });
      await refreshDashboard();
      showToast('City watch removed.');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.spomWatchesList.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-unwatch-spom]');
    if (!btn) return;
    try {
      await api(`/api/spom/watches/${encodeURIComponent(btn.dataset.unwatchSpom)}`, { method: 'DELETE' });
      await refreshDashboard();
      if (state.mode === 'spom') renderSpomAvailabilityTable();
      showToast('SPOM monitor removed.');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // ntfy Modal Handlers
  els.ntfyBtn.addEventListener('click', () => {
    els.ntfyModal.hidden = false;
  });

  els.ntfyCloseBtn.addEventListener('click', () => {
    els.ntfyModal.hidden = true;
  });

  els.ntfyTopicInput.addEventListener('input', () => {
    const val = els.ntfyTopicInput.value.trim();
    if (val) els.ntfyOpenLink.href = `https://ntfy.sh/${encodeURIComponent(val)}`;
  });

  els.ntfyCopyBtn.addEventListener('click', async () => {
    const topic = els.ntfyTopicInput.value.trim();
    if (!topic) return;
    try {
      await navigator.clipboard.writeText(topic);
      showToast(`Copied topic "${topic}".`);
    } catch {
      showToast(`Topic: ${topic}`);
    }
  });

  els.ntfyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const topic = els.ntfyTopicInput.value.trim();
    els.ntfySaveBtn.disabled = true;
    try {
      const res = await api('/api/ntfy/subscribe', {
        method: 'POST',
        body: JSON.stringify({ profileId: state.profileId, topic, explicit: true }),
      });
      let pushed = Boolean(res.firstPushOk);
      if (!pushed && res.firstPushPayload) {
        try {
          const direct = await fetch((res.ntfyBaseUrl || 'https://ntfy.sh').replace(/\/+$/, ''), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify(res.firstPushPayload),
          });
          pushed = direct.ok;
        } catch {
          // Ignore browser fallback errors
        }
      }
      await refreshDashboard();
      els.ntfyModal.hidden = true;
      showToast(
        pushed
          ? `ntfy active — first notification sent to "${topic}"!`
          : `ntfy saved for "${topic}" (ntfy.sh rate-limited Cloudflare IP; use Telegram for guaranteed 2m alerts).`,
      );
    } catch (err) {
      showToast(err.message, true);
    } finally {
      els.ntfySaveBtn.disabled = false;
    }
  });

  els.ntfyDisableBtn.addEventListener('click', async () => {
    els.ntfyDisableBtn.disabled = true;
    try {
      await api('/api/ntfy/subscribe', { method: 'DELETE' });
      await refreshDashboard();
      els.ntfyModal.hidden = true;
      showToast('ntfy alerts disabled.');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      els.ntfyDisableBtn.disabled = false;
    }
  });

  // Profile Modal Handlers
  els.profileBtn.addEventListener('click', () => {
    els.profileModal.hidden = false;
  });

  els.profileCloseBtn.addEventListener('click', () => {
    els.profileModal.hidden = true;
  });

  els.profileCopyLinkBtn.addEventListener('click', copySyncLink);

  els.profileSignoutBtn.addEventListener('click', async () => {
    const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 10);
    state.profileId = `stu_${rand}`;
    localStorage.setItem('icai_profile_id', state.profileId);
    await refreshDashboard();
    els.profileModal.hidden = true;
    showToast('Signed out on this device.');
  });

  els.profileLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/profile/login', {
        method: 'POST',
        body: JSON.stringify({
          handle: els.loginHandleInput.value,
          passcode: els.loginPinInput.value,
        }),
      });
      state.profileId = res.profile.profileId;
      localStorage.setItem('icai_profile_id', state.profileId);
      els.loginPinInput.value = '';
      await refreshDashboard();
      els.profileModal.hidden = true;
      showToast(`Signed in as @${res.profile.handle}!`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.profileRegisterForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/profile/register', {
        method: 'POST',
        body: JSON.stringify({
          handle: els.regHandleInput.value,
          displayName: els.regNameInput.value,
          passcode: els.regPinInput.value,
        }),
      });
      state.profileId = res.profile.profileId;
      localStorage.setItem('icai_profile_id', state.profileId);
      els.regPinInput.value = '';
      await refreshDashboard();
      els.profileModal.hidden = true;
      showToast(`Profile @${res.profile.handle} created!`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Admin Handlers (#admin)
  function adminHeaders() {
    return { 'X-Admin-Key': sessionStorage.getItem('icai_admin_key') || els.adminKeyInput.value.trim() };
  }

  els.adminLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = els.adminKeyInput.value.trim();
    if (!key) return;
    els.adminUnlockBtn.disabled = true;
    try {
      await verifyAdminKey(key);
      showToast('Admin unlocked.');
    } catch (err) {
      setAdminUnlocked(false);
      showToast(err.message, true);
    } finally {
      els.adminUnlockBtn.disabled = false;
    }
  });

  els.adminLockBtn.addEventListener('click', () => {
    sessionStorage.removeItem('icai_admin_key');
    els.adminKeyInput.value = '';
    setAdminUnlocked(false);
    showToast('Admin locked.');
  });

  els.tgConfigForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/telegram/config', {
        method: 'POST',
        headers: adminHeaders(),
        body: JSON.stringify({
          botToken: els.tgTokenInput.value.trim() || undefined,
          defaultChatId: els.tgDefaultChatInput.value.trim(),
          channelUrl: els.tgChannelUrlInput.value.trim(),
          channelMode: els.tgChannelModeSelect.value,
        }),
      });
      els.tgTokenInput.value = '';
      await refreshDashboard();
      showToast(res.botUsername ? `Connected @${res.botUsername}` : 'Saved.');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.tgTestBtn.addEventListener('click', async () => {
    try {
      await api('/api/telegram/test', {
        method: 'POST',
        headers: adminHeaders(),
        body: '{}',
      });
      showToast('Test Telegram sent!');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.tgPostWelcomeBtn.addEventListener('click', async () => {
    els.tgPostWelcomeBtn.disabled = true;
    try {
      await api('/api/telegram/post-welcome', {
        method: 'POST',
        headers: adminHeaders(),
        body: '{}',
      });
      showToast('Welcome guide posted to channel!');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      els.tgPostWelcomeBtn.disabled = false;
    }
  });

  els.pollNowBtn.addEventListener('click', async () => {
    els.pollNowBtn.disabled = true;
    try {
      const res = await api('/api/poll-now', {
        method: 'POST',
        headers: adminHeaders(),
      });
      await refreshDashboard();
      showToast(`Checked ${res.batchesSeen} batches & ${res.spomCentresSeen || 0} SPOM centres, ${res.alertsTriggered} new alerts.`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      els.pollNowBtn.disabled = false;
    }
  });

  setInterval(() => {
    refreshDashboard().catch(() => {});
  }, 30000);
}

init();
