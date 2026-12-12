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
  swReg: null,
  pushSub: null,
  deferredPrompt: null,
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
  livePill: document.getElementById('live-pill'),
  livePillText: document.getElementById('live-pill-text'),
  lastCheckedLine: document.getElementById('last-checked-line'),
  installPwaBtn: document.getElementById('install-pwa-btn'),
  alertBarDesc: document.getElementById('alert-bar-desc'),
  iosHint: document.getElementById('ios-hint'),
  pushToggle: document.getElementById('push-toggle'),
  pushEnableBtn: document.getElementById('push-enable-btn'),
  pushTestBtn: document.getElementById('push-test-btn'),
  tgDmBtn: document.getElementById('tg-dm-btn'),
  tgDmLabel: document.getElementById('tg-dm-label'),
  tgChannelBtn: document.getElementById('tg-channel-btn'),
  copySyncBtn: document.getElementById('copy-sync-btn'),
  regionSelect: document.getElementById('region-select'),
  pouSelect: document.getElementById('pou-select'),
  courseSelect: document.getElementById('course-select'),
  refreshBatchesBtn: document.getElementById('refresh-batches-btn'),
  watchCityBtn: document.getElementById('watch-city-btn'),
  explorerMeta: document.getElementById('explorer-meta'),
  explorerLoader: document.getElementById('explorer-loader'),
  batchesTbody: document.getElementById('batches-tbody'),
  pinsList: document.getElementById('pins-list'),
  watchesList: document.getElementById('watches-list'),
  alertsList: document.getElementById('alerts-list'),
  countPins: document.getElementById('count-pins'),
  countWatches: document.getElementById('count-watches'),
  countAlerts: document.getElementById('count-alerts'),
  soundChimeToggle: document.getElementById('sound-chime-toggle'),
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
  setTimeout(() => div.remove(), 3800);
}

function playAlertChime() {
  if (!els.soundChimeToggle.checked) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, ctx.currentTime + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.11 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.11);
      osc.stop(ctx.currentTime + idx * 0.11 + 0.25);
    });
  } catch {
    // Ignore autoplay errors
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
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
    throw new Error(data.error || `Something went wrong (${res.status})`);
  }
  return data;
}

function updatePushUi() {
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  els.iosHint.hidden = !(isIos && !isStandalone);

  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    els.pushToggle.disabled = true;
    els.pushEnableBtn.disabled = true;
    els.pushEnableBtn.textContent = 'Unavailable Here';
    els.pushTestBtn.hidden = true;
    return;
  }

  const perm = Notification.permission;
  const active = Boolean(state.pushSub);
  els.pushToggle.checked = active;
  els.pushTestBtn.hidden = !active;
  els.pushEnableBtn.classList.toggle('is-active', active);

  if (perm === 'granted' && active) {
    els.pushEnableBtn.textContent = 'Phone Alerts On ✓';
    els.alertBarDesc.textContent = 'You will get instant alerts only for your watched cities and pinned batches.';
  } else if (perm === 'denied') {
    els.pushEnableBtn.textContent = 'Blocked in Browser';
    els.alertBarDesc.textContent = 'Browser notifications are blocked in site settings — use Telegram or allow notifications in browser settings.';
  } else {
    els.pushEnableBtn.textContent = 'Turn On Phone Alerts';
    els.alertBarDesc.textContent = 'Get notified the moment a new batch opens or a seat becomes available.';
  }
}

async function syncPushSubscription(explicit = false) {
  if (!state.pushSub) return;
  await api('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({
      profileId: state.profileId,
      subscription: state.pushSub.toJSON(),
      scope: { mode: 'profile' },
      label: navigator.userAgent.slice(0, 48),
      explicit,
    }),
  });
}

async function enableWebPush() {
  if (!state.swReg) {
    throw new Error('Please reload the page and try again.');
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    updatePushUi();
    throw new Error('Notification permission was not allowed.');
  }

  let sub = await state.swReg.pushManager.getSubscription();
  if (!sub) {
    if (!state.meta?.vapidPublicKey) {
      throw new Error('Push service is still initializing.');
    }
    sub = await state.swReg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(state.meta.vapidPublicKey),
    });
  }
  state.pushSub = sub;
  await syncPushSubscription(true);
  updatePushUi();
  await refreshDashboard();
  showToast('Phone alerts are now turned on!');
}

async function disableWebPush() {
  if (!state.pushSub) return;
  const endpoint = state.pushSub.endpoint;
  await state.pushSub.unsubscribe();
  await api('/api/push/unsubscribe', {
    method: 'POST',
    body: JSON.stringify({ endpoint }),
  });
  state.pushSub = null;
  updatePushUi();
  await refreshDashboard();
  showToast('Phone alerts turned off.');
}

function formatPlainAlert(a) {
  if (a.event_type === 'NEW_BATCH') {
    return `New batch opened in ${a.pou_name}: ${a.batch_no} (${a.new_seats} seats)`;
  }
  if (a.event_type === 'SEAT_REOPENED') {
    return `Seats reopened in ${a.pou_name}: ${a.batch_no} now has ${a.new_seats} seat(s)`;
  }
  if (a.event_type === 'BATCH_FULL') {
    return `${a.batch_no} (${a.pou_name}) is now full`;
  }
  return `${a.batch_no} (${a.pou_name}): ${a.prev_seats} → ${a.new_seats} seats`;
}

function renderDashboard(data) {
  state.dashboard = data;
  const { stats, pins, watches, alerts, telegram } = data;

  els.countPins.textContent = pins.length;
  els.countWatches.textContent = watches.length;
  els.countAlerts.textContent = alerts.length;

  // Student Profile UI state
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

  const checkedText = stats.lastPollAt
    ? `Last checked at ${new Date(stats.lastPollAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : 'Auto-checking ICITSS & AICITSS batches';
  els.lastCheckedLine.textContent = checkedText;
  els.livePillText.textContent = 'Live';

  // 1-Tap Personal Telegram Bot Deep Link (t.me/<bot>?start=<profileId>)
  if (telegram.configured && telegram.botUsername) {
    els.tgDmBtn.hidden = false;
    els.tgDmBtn.href = `https://t.me/${encodeURIComponent(telegram.botUsername)}?start=${encodeURIComponent(state.profileId)}`;
    els.tgDmBtn.classList.toggle('btn-pin-active', Boolean(telegram.linkedToProfile));
    els.tgDmLabel.innerHTML = telegram.linkedToProfile
      ? 'Telegram Linked ✓'
      : 'Get My Telegram Alerts <span class="sheen-shift" aria-hidden="true">↗</span>';
  } else {
    els.tgDmBtn.hidden = true;
  }

  // Optional Public Channel link
  if (telegram.configured && telegram.channelUrl) {
    els.tgChannelBtn.hidden = false;
    els.tgChannelBtn.href = telegram.channelUrl;
  } else if (telegram.configured && telegram.defaultChatId && telegram.defaultChatId.startsWith('@')) {
    els.tgChannelBtn.hidden = false;
    els.tgChannelBtn.href = `https://t.me/${encodeURIComponent(telegram.defaultChatId.slice(1))}`;
  } else {
    els.tgChannelBtn.hidden = true;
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

  // Tab 1: To Monitor Batch
  if (!pins.length) {
    els.pinsList.innerHTML = '<li class="empty-item">No batches pinned yet. Click <strong>Monitor</strong> on any batch.</li>';
  } else {
    els.pinsList.innerHTML = pins.map((p) => {
      const seatClass = p.last_seats === 0 ? 'full' : p.last_seats <= 5 ? 'low' : 'open';
      const seatLabel = p.last_seats === 0 ? 'Full' : `${p.last_seats} left`;
      return `
        <li class="clean-item">
          <div class="clean-item-main">
            <span class="clean-item-title batch-code">${esc(p.batch_no)}</span>
            <span class="sub-line">
              <span class="seat-badge seat-badge--${seatClass}">${esc(seatLabel)}</span>
              · ${esc(p.pou_name)} · ${esc(p.course_name)}
            </span>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-unpin="${esc(p.batch_no)}">Remove</button>
        </li>
      `;
    }).join('');
  }

  // Tab 2: Watched Cities
  if (!watches.length) {
    els.watchesList.innerHTML = '<li class="empty-item">No cities watched yet. Pick a city and click <strong>+ Watch This City</strong>.</li>';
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

  // Tab 3: Activity
  if (!alerts.length) {
    els.alertsList.innerHTML = '<li class="empty-item">No updates for your watches yet.</li>';
  } else {
    const newestId = alerts[0].id;
    if (state.lastAlertId && newestId > state.lastAlertId) {
      playAlertChime();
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
    els.batchesTbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No batches available right now for this selection.</td></tr>';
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
  els.pouSelect.innerHTML = '<option value="">Loading cities…</option>';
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
    els.pouSelect.innerHTML = '<option value="">Could not load cities</option>';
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

  try {
    const cached = await api(`/api/icai/batches?${qs}&cacheOnly=1`);
    if (cached.batches && cached.batches.length) {
      state.liveBatches = cached.batches;
      els.explorerMeta.textContent = `${state.liveBatches.length} batch(es) in ${pouName}`;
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
    els.explorerMeta.textContent = `${state.liveBatches.length} batch(es) in ${pouName} · Updated ${ts}`;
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
    if (state.pushSub) await syncPushSubscription();
    await refreshDashboard();
    showToast(`Now watching ${pouName} for new batches.`);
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

async function init() {
  setupTabs();
  syncAdminHash();
  window.addEventListener('hashchange', syncAdminHash);

  els.adminCloseBtn.addEventListener('click', () => {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    syncAdminHash();
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredPrompt = e;
    els.installPwaBtn.hidden = false;
  });

  els.installPwaBtn.addEventListener('click', async () => {
    if (!state.deferredPrompt) return;
    state.deferredPrompt.prompt();
    await state.deferredPrompt.userChoice;
    state.deferredPrompt = null;
    els.installPwaBtn.hidden = true;
    updatePushUi();
  });

  if ('serviceWorker' in navigator) {
    try {
      state.swReg = await navigator.serviceWorker.register('/sw.js');
      state.pushSub = await state.swReg.pushManager.getSubscription();
    } catch {
      // Non-fatal
    }
  }

  try {
    state.meta = await api('/api/meta');
    els.regionSelect.innerHTML = '<option value="">Select region…</option>' +
      state.meta.regions.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
    els.courseSelect.innerHTML = '<option value="ALL">All Courses</option>' +
      state.meta.courses.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    await refreshDashboard();
    if (state.pushSub) {
      syncPushSubscription().catch(() => {});
    }
  } catch (err) {
    showToast(err.message, true);
  }

  updatePushUi();

  els.regionSelect.addEventListener('change', () => {
    if (els.regionSelect.value) {
      loadPousForRegion(els.regionSelect.value);
    } else {
      els.pouSelect.disabled = true;
      els.pouSelect.innerHTML = '<option value="">Select region first…</option>';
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
        if (state.pushSub) await syncPushSubscription();
        showToast(`Monitoring ${batch.batchNo} for seat updates.`);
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

  els.pushToggle.addEventListener('change', async () => {
    try {
      if (els.pushToggle.checked) await enableWebPush();
      else await disableWebPush();
    } catch (err) {
      els.pushToggle.checked = Boolean(state.pushSub);
      showToast(err.message, true);
    }
  });

  els.pushEnableBtn.addEventListener('click', async () => {
    if (state.pushSub) {
      await disableWebPush().catch((err) => showToast(err.message, true));
    } else {
      await enableWebPush().catch((err) => showToast(err.message, true));
    }
  });

  els.pushTestBtn.addEventListener('click', async () => {
    if (!state.pushSub) return;
    try {
      await api('/api/push/test', {
        method: 'POST',
        body: JSON.stringify({ subscription: state.pushSub.toJSON() }),
      });
      showToast('Test notification sent!');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.copySyncBtn.addEventListener('click', async () => {
    const syncUrl = `${window.location.origin}/?p=${encodeURIComponent(state.profileId)}`;
    try {
      await navigator.clipboard.writeText(syncUrl);
      showToast('Sync link copied! Open it on your phone or laptop.');
    } catch {
      window.prompt('Copy your personal sync link:', syncUrl);
    }
  });

  // Student Profile Modal Handlers
  els.profileBtn.addEventListener('click', () => {
    els.profileModal.hidden = false;
  });

  els.profileCloseBtn.addEventListener('click', () => {
    els.profileModal.hidden = true;
  });

  els.profileCopyLinkBtn.addEventListener('click', () => {
    els.copySyncBtn.click();
  });

  els.profileSignoutBtn.addEventListener('click', async () => {
    const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 10);
    state.profileId = `stu_${rand}`;
    localStorage.setItem('icai_profile_id', state.profileId);
    if (state.pushSub) await syncPushSubscription(false).catch(() => {});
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
      if (state.pushSub) await syncPushSubscription(false).catch(() => {});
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
      showToast(`Profile @${res.profile.handle} created & synced!`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Hidden Admin Handlers (#admin)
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
      showToast('Welcome guide with Start Bot button posted & pinned in channel!');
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
