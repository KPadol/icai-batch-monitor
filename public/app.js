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
  meta: null,
  dashboard: null,
  pous: [],
  liveBatches: [],
  liveTargetKey: '',
  lastAlertId: 0,
};

const els = {
  profileBtn: document.getElementById('profile-btn'),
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
  regionSelect: document.getElementById('region-select'),
  pouSelect: document.getElementById('pou-select'),
  courseSelect: document.getElementById('course-select'),
  refreshBatchesBtn: document.getElementById('refresh-batches-btn'),
  watchCityBtn: document.getElementById('watch-city-btn'),
  statusLine: document.getElementById('status-line'),
  explorerMeta: document.getElementById('explorer-meta'),
  explorerLoader: document.getElementById('explorer-loader'),
  batchesTbody: document.getElementById('batches-tbody'),
  pinsList: document.getElementById('pins-list'),
  watchesList: document.getElementById('watches-list'),
  alertsList: document.getElementById('alerts-list'),
  countPins: document.getElementById('count-pins'),
  countWatches: document.getElementById('count-watches'),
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
  const { stats, pins, watches, alerts, telegram, ntfy = {} } = data;

  els.countPins.textContent = pins.length;
  els.countWatches.textContent = watches.length;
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
    await refreshDashboard();
  } catch (err) {
    showToast(err.message, true);
  }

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

  els.refreshBatchesBtn.addEventListener('click', () => fetchLiveBatches(true));
  els.watchCityBtn.addEventListener('click', watchCurrentCityCourse);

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
      showToast(`Checked ${res.batchesSeen} batches, ${res.alertsTriggered} new alerts.`);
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
