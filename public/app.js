import { results, isoDay, displayDate, displayTime, calendarFile } from './finder.js';

const byId = id => document.getElementById(id);
const paths = {
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 2.8q-1 .4-1 2M12 17h.01',
  external: 'M14 4h6v6M20 4 10 14M10 5H5q-2 0-2 2v12q0 2 2 2h12q2 0 2-2v-5',
  moon: 'M21 13A9 9 0 0 1 11 3a9.1 9.1 0 1 0 10 10Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.6 1.6m12.8 12.8L20 20M20 4l-1.6 1.6M4 20l1.6-1.6',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-1a6 5 0 0 1 6-5h4a6 5 0 0 1 6 5v1',
  cap: 'M1 9l11-5 11 5-11 5zM5 11v6q7 6 14 0v-6M22 10v6',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M3 10h18M8 3v4M16 3v4M8 14h.01m4 0h.01m4 0h.01M8 17h.01m4 0h.01',
  refresh: 'M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 14-3l3 4m-1 5a8.5 8.5 0 0 1-14 3l-3-4',
  map: 'M2 6l6-3 8 3 6-3v15l-6 3-8-3-6 3zM8 3v15M16 6v15',
  pin: 'M20 10q0 5-8 12-8-7-8-12a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  book: 'M12 6q-4-3-10-2v14q6-1 10 2 4-3 10-2V4q-6-1-10 2v14',
  plus: 'M12 5v14M5 12h14',
  check: 'M4 13l5 5L20 6',
  bookmark: 'M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-5z',
  bell: 'M3 17h18c-5-4 0-13-9-13S8 13 3 17M10 20q2 3 4 0M12 2v2',
  plane: 'M22 3 2 11l7 2 3 7 2-4 5 4zM9 13l8-6-6 7 3 2',
  phone: 'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2M11 18h2',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  close: 'M6 6l12 12M6 18 18 6',
};
function icon(name) {
  return `<svg class="icon icon-${name}" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
}
document.querySelectorAll('[data-icon]').forEach(el => { el.outerHTML = icon(el.dataset.icon); });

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
  pref: {},
  liveBatches: [],
  liveTargetKey: '',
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
  const data = await res.json().catch(() => { throw new Error('Service unavailable. Please retry.'); });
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
  const previous = state.dashboard;
  state.dashboard = data;
  const { stats, pins, watches, spomWatches = [], alerts, telegram, ntfy = {} } = data;

  els.countPins.textContent = pins.length;
  els.countWatches.textContent = watches.length;
  els.countSpom.textContent = spomWatches.length;
  els.countAlerts.textContent = alerts.length;
  byId('watchlist-count').textContent = pins.length + watches.length + spomWatches.length;

  if (data.profile?.handle) {
    byId('profile-label').textContent = `@${data.profile.handle}`;
    els.profileBtn.classList.add('btn-pin-active');
    els.profileSignedInBox.hidden = false;
    els.profileAuthBox.hidden = true;
    els.profileHandleDisplay.textContent = `@${data.profile.handle}`;
    els.profileNameDisplay.textContent = data.profile.displayName || 'Synced across your devices';
  } else {
    byId('profile-label').textContent = 'Profile & sync';
    els.profileBtn.classList.remove('btn-pin-active');
    els.profileSignedInBox.hidden = true;
    els.profileAuthBox.hidden = false;
  }

  const checked = stats.lastPollAt && new Date(stats.lastPollAt);
  const stale = checked && Date.now() - checked.getTime() > 5 * 60000;
  byId('live-pill').classList.toggle('warning', Boolean(stale || stats.lastPollStatus?.includes('error')));
  byId('live-pill').textContent = stats.lastPollStatus?.includes('error') ? 'Partial check'
    : stale ? 'Check delayed' : 'Checks every 2 min';
  els.lastCheckedLine.textContent = checked ? 'Last checked ' + stamp(checked) : '';

  state.suggestedTopic ??= 'icai-' + Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
  if (els.ntfyModal.hidden) {
    els.ntfyTopicInput.value = ntfy.topic || state.suggestedTopic;
    els.ntfyOpenLink.href = 'https://ntfy.sh/' + encodeURIComponent(els.ntfyTopicInput.value);
  }
  els.ntfyBtn.disabled = false;
  els.ntfyBtn.classList.toggle('btn-pin-active', Boolean(ntfy.active));
  els.ntfyBtn.querySelector('span').textContent = ntfy.active ? 'Push on ✓' : 'Phone push';
  els.ntfySaveBtn.textContent = ntfy.active ? 'Update Topic' : 'Enable Alerts';
  els.ntfyDisableBtn.hidden = !ntfy.active;
  els.tgDmBtn.hidden = !(telegram.configured && telegram.botUsername);
  if (!els.tgDmBtn.hidden) {
    els.tgDmBtn.href = `https://t.me/${encodeURIComponent(telegram.botUsername)}?start=${encodeURIComponent(state.profileId)}`;
    els.tgDmLabel.textContent = telegram.linkedToProfile ? 'Telegram ✓' : 'Telegram';
  }
  const channels = [telegram.linkedToProfile && 'Telegram', ntfy.active && 'ntfy'].filter(Boolean);
  els.alertBarDesc.textContent = channels.length ? 'Connected to ' + channels.join(' and ') + '. You’ll get alerts for your watchlist.'
    : 'Get notified when new batches launch or seats open up.';

  if (telegram.defaultChatId && !els.tgDefaultChatInput.value) {
    els.tgDefaultChatInput.value = telegram.defaultChatId;
  }
  if (telegram.channelUrl && !els.tgChannelUrlInput.value) {
    els.tgChannelUrlInput.value = telegram.channelUrl;
  }

  const listChanged = !previous || ['pins', 'watches', 'spomWatches', 'alerts']
    .some(key => JSON.stringify(previous[key]) !== JSON.stringify(data[key]));
  if (!listChanged) return;

  if (!pins.length) {
    els.pinsList.innerHTML = emptyWatch('bookmark', 'No batches watched yet', 'Tap Watch on a batch to track seat changes.');
  } else {
    els.pinsList.innerHTML = pins.map((p, index) => {
      const seatClass = p.last_seats === 0 ? 'full' : p.last_seats <= 5 ? 'low' : 'open';
      const seatLabel = p.last_seats === 0 ? 'Full' : `${p.last_seats} left`;
      const dates = p.from_date && p.to_date
        ? `${displayDate(p.from_date)} – ${displayDate(p.to_date)}`
        : (p.from_date || p.to_date || '');
      const schedule = [dates, displayTime(p.batch_time)].filter(Boolean).join(' · ');
      return `
        <li class="clean-item">
          <div class="clean-item-main">
            <span class="clean-item-title batch-code"><button class="revisit" title="Check availability" data-revisit="pins" data-index="${index}">${esc(p.batch_no)} ↗</button></span>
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
    els.watchesList.innerHTML = emptyWatch('pin', 'No cities watched yet', 'Choose a city and course, then tap Watch city.');
  } else {
    els.watchesList.innerHTML = watches.map((w, index) => `
      <li class="clean-item">
        <div class="clean-item-main">
          <span class="clean-item-title"><button class="revisit" title="Check availability" data-revisit="watches" data-index="${index}">${esc(w.pou_name)} ↗</button></span>
          <span class="sub-line">${esc(w.course_name)}</span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-unwatch="${esc(w.id)}">Remove</button>
      </li>
    `).join('');
  }

  if (!spomWatches.length) {
    els.spomWatchesList.innerHTML = emptyWatch('calendar', 'No SPOM watches yet', 'Watch a test centre or city in SPOM exams.');
  } else {
    els.spomWatchesList.innerHTML = spomWatches.map((s, index) => {
      const seatClass = s.open_dates_count > 0 ? 'open' : 'full';
      const seatText = s.open_dates_count > 0
        ? `${s.total_open_seats} seats (${s.open_dates_count}d)`
        : '0 open seats';
      return `
        <li class="clean-item">
          <div class="clean-item-main">
            <span class="clean-item-title"><button class="revisit" title="Check availability" data-revisit="spomWatches" data-index="${index}">${esc(s.city_name)} ↗</button>${s.state_name ? ` · ${esc(s.state_name)}` : ''}</span>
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
    els.alertsList.innerHTML = emptyWatch('bell', 'No updates yet', 'Seat and batch changes will appear here.');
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

  renderResults();
}

function stamp(value) {
  const date = new Date(value);
  const older = Date.now() - date.getTime() > 12 * 3600000;
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit',
    ...(older ? { day: 'numeric', month: 'short' } : {}),
  }) + ' IST';
}

function emptyWatch(symbol, title, hint) {
  return `<li class="empty-item"><span class="empty-icon">${icon(symbol)}</span><strong>${title}</strong><p>${hint}</p></li>`;
}

const openOnly = byId('open-only');
const sort = byId('sort');
const from = byId('from');
const intro = byId('intro');
const remember = byId('remember');
const isExam = () => state.mode === 'spom';
const cityField = () => isExam() ? els.spomCitySelect : els.pouSelect;
const hasCity = () => Boolean(cityField().value);
const selectedText = field => field.selectedOptions[0]?.textContent || '';
const currentRows = () => isExam() ? state.spomLiveCentres : state.liveBatches;
const prefKey = () => 'icai_finder_v1_' + state.profileId;
let search;
let slotRequest;
let dashboardId = 0;
let pendingWatch = false;

function savePreference() {
  if (!remember.checked) {
    state.pref = {};
    try {
      localStorage.removeItem(prefKey());
    } catch {
      showToast('Could not clear the saved search. Check browser storage permissions.', true);
    }
    return;
  }
  const pref = state.pref;
  pref.mode = state.mode;
  if (hasCity()) {
    pref[state.mode] = isExam()
      ? { country: els.spomCountrySelect.value, state: els.spomStateSelect.value, city: cityField().value, centre: els.spomCentreSelect.value }
      : { region: els.regionSelect.value, city: cityField().value, course: els.courseSelect.value };
  } else if (!pref[state.mode] && pref[isExam() ? 'batches' : 'spom']) {
    pref.mode = isExam() ? 'batches' : 'spom';
  }
  try {
    localStorage.setItem(prefKey(), JSON.stringify(pref));
  } catch {
    remember.checked = false;
    showToast('Could not save your search. Check browser storage permissions.', true);
  }
}

function options(field, items, label, value = '') {
  field.replaceChildren(new Option(label, value), ...items.map(item => new Option(item.name, item.id)));
  field.disabled = !items.length;
}

function resetResults() {
  search?.abort();
  search = new AbortController();
  slotRequest?.abort();
  state.liveTargetKey = '';
  state.spomTargetKey = '';
  state.liveBatches = [];
  state.spomLiveCentres = [];
  state.spomExpandedSlots = {};
  state.loaded = false;
  state.busy = false;
  els.explorerMeta.textContent = '';
  els.explorerLoader.hidden = els.statusLine.hidden = true;
  els.batchesTbody.replaceChildren();
  els.spomTbody.replaceChildren();
  renderResults();
  return search.signal;
}

function renderControls() {
  const spom = isExam();
  const city = cityField().value;
  const centre = els.spomCentreSelect.value || 'ALL';
  const watched = city && (spom
    ? state.dashboard?.spomWatches?.some(w => String(w.city_id) === city && String(w.centre_id) === centre)
    : state.dashboard?.watches.some(w => String(w.pou_id) === city && String(w.region_id) === els.regionSelect.value && String(w.course_id) === els.courseSelect.value));
  const course = state.meta?.courses.find(c => String(c.id) === els.courseSelect.value);
  els.courseSelect.title = course?.name || 'All courses';
  els.spomCentreSelect.title = selectedText(els.spomCentreSelect);
  const btn = spom ? els.watchSpomBtn : els.watchCityBtn;
  btn.disabled = !city || pendingWatch || Boolean(watched) || !state.dashboard || state.busy;
  const label = watched ? 'Watching' : spom && centre !== 'ALL' ? 'Watch centre' : 'Watch city';
  btn.innerHTML = icon(watched ? 'check' : 'plus') + '<span>' + label + '</span>';
  btn.title = watched ? 'Manage in My watchlist' : 'Track ' + (spom ? 'SPOM slots for this selection' : 'new batches for this city and course');
  els.refreshBatchesBtn.disabled = !city || state.busy;
  byId('clear').hidden = !openOnly.checked && !from.value && sort.value === 'soon';
}

function renderIntro() {
  const spom = isExam();
  const parent = spom ? els.spomStateSelect : els.regionSelect;
  const city = cityField();
  const next = parent.value ? city : parent;
  const title = parent.value ? 'Choose a city in ' + selectedText(parent) + (spom ? '' : ' region')
    : spom ? 'Where will you take your exam?' : 'Where do you want to train?';
  intro.querySelector('h2').textContent = title;
  const failed = next.disabled && selectedText(next) === 'Try again';
  intro.querySelector('p').textContent = failed ? 'Couldn’t load the list. Check your connection and try again.'
    : parent.value ? 'Select a city above to check available seats.'
    : spom ? 'Choose a state and city to explore SPOM exam dates.' : 'Select a region and city to see available batches.';
  const shortcuts = byId('shortcuts');
  shortcuts.replaceChildren();
  if (failed) {
    const retry = document.createElement('button');
    retry.textContent = 'Try again';
    retry.onclick = () => (next === els.spomStateSelect ? els.spomCountrySelect : parent).dispatchEvent(new Event('change'));
    shortcuts.append(retry);
  } else if (!parent.value && !spom) {
    for (const region of state.meta?.regions || []) {
      const btn = document.createElement('button');
      btn.textContent = region.name;
      btn.onclick = () => {
        parent.value = region.id;
        parent.dispatchEvent(new Event('change'));
        parent.focus();
      };
      shortcuts.append(btn);
    }
  }
}

function renderResults() {
  renderControls();
  const spom = isExam();
  intro.hidden = hasCity();
  if (!intro.hidden) renderIntro();
  document.querySelector('.result-tools').hidden = !state.loaded || !currentRows().length;
  els.batchesTableWrap.hidden = spom || !state.loaded;
  els.spomTableWrap.hidden = !spom || !state.loaded;
  if (!state.loaded) return;
  const rows = currentRows();
  const items = results(rows, spom, { openOnly: openOnly.checked, from: from.value, sort: sort.value });
  const list = spom ? els.spomTbody : els.batchesTbody;
  byId('shown-count').textContent = items.length < rows.length ? 'Showing ' + items.length + ' of ' + rows.length : '';
  const active = document.activeElement;
  const restore = list.contains(active) ? [...list.querySelectorAll('button')].indexOf(active) : -1;
  if (!items.length) {
    list.innerHTML = rows.length
      ? emptyWatch('calendar', 'No matches', 'Reset the filters to see all results.')
      : emptyWatch('bell', 'Nothing listed yet', 'Watch this city to hear about new openings.');
  } else {
    list.innerHTML = items.map(spom ? centreRow : batchRow).join('');
  }
  if (restore >= 0) list.querySelectorAll('button')[restore]?.focus({ preventScroll: true });
}

function seatBadge(seats) {
  const type = !seats ? 'full' : seats <= 5 ? 'low' : 'open';
  return `<span class="seat-badge seat-badge--${type}">${seats ? seats + (seats === 1 ? ' seat' : ' seats') : 'Full'}</span>`;
}

function watchButton(index, watched, attr, name) {
  return `<button class="btn btn-sm ${watched ? 'btn-pin-active' : ''}" data-toggle-${attr}-idx="${index}"
    aria-pressed="${watched}" aria-label="${watched ? 'Stop watching' : 'Watch'} ${esc(name)}" ${state.dashboard ? '' : 'disabled'}>
    ${icon(watched ? 'check' : 'bookmark')}${watched ? 'Watching' : 'Watch'}</button>`;
}

function batchRow({ index, seats }) {
  const b = state.liveBatches[index];
  const pinned = state.dashboard?.pins.some(p => p.batch_no === b.batchNo);
  const dates = [b.fromDate, b.toDate].filter(Boolean).map(displayDate).join(' – ');
  return `<li>
    <div class="row-title"><strong>${esc(b.courseName || b.batchNo)}</strong>${seatBadge(seats)}</div>
    <p>${esc(b.batchNo)} · ${esc(b.openFor)}</p>
    <div class="schedule">${icon('calendar')}${esc(dates)} ${b.batchTime ? icon('clock') + esc(displayTime(b.batchTime)) : ''}</div>
    <div class="row-actions">${isoDay(b.fromDate) ? '<button data-calendar="' + index + '">Add to calendar</button>' : ''}
    ${watchButton(index, pinned, 'pin', b.batchNo)}</div>
  </li>`;
}

function centreRow({ index, dates, seats }) {
  const c = state.spomLiveCentres[index];
  const watched = state.dashboard?.spomWatches?.some(w => String(w.city_id) === cityField().value && String(w.centre_id) === String(c.centreId));
  let details = '';
  const buttons = dates.map(d => {
    const slots = state.spomExpandedSlots[c.centreId + '::' + d.date];
    if (slots) {
      const text = slots === 'loading' ? 'Loading times…' : slots.length
        ? slots.map(s => esc(s.timeSlot) + ' · ' + esc(s.availableSeats) + ' seats').join('<br>')
        : 'No times listed.';
      details = `<div class="slot-box" role="status"><strong>${esc(displayDate(d.date))}</strong><br>${text}
        <button data-exam-calendar="${index}" data-day="${esc(d.date)}">Add date to calendar</button></div>`;
    }
    return `<button class="date-pill ${d.totalSeats ? 'available' : ''}" aria-expanded="${Boolean(slots)}"
      data-spom-date="${esc(d.date)}" data-spom-centre="${esc(c.centreId)}">${esc(displayDate(d.date))} · ${Number(d.totalSeats) || 'Full'}</button>`;
  }).join('');
  return `<li><div class="row-title"><strong>${esc(c.centreName)}</strong>${seatBadge(seats)}</div>
    <p>${esc(c.address)}</p>
    <div class="dates">${buttons || esc(c.noSlotsMessage || 'No dates listed')}</div>${details}
    <div class="row-actions"><span>${dates.length ? 'Select a date for times' : ''}</span>${watchButton(index, watched, 'spom', c.centreName)}</div>
  </li>`;
}

function downloadCalendar(btn) {
  const b = state.liveBatches[Number(btn.dataset.calendar)];
  const c = state.spomLiveCentres[Number(btn.dataset.examCalendar)];
  const file = calendarFile(b ? {
    start: b.fromDate, end: b.toDate, id: b.batchNo, title: b.courseName || b.batchNo,
    location: b.pouName || selectedText(cityField()), note: [b.batchNo, displayTime(b.batchTime)].join(' · '),
  } : {
    start: btn.dataset.day, id: 'spom-' + c.centreId, title: 'SPOM · ' + c.centreName,
    location: c.address || c.centreName, note: 'Possible exam date. Check your confirmed time slot.',
  });
  if (!file) return showToast('Unable to read this date. Confirm it on the ICAI portal.', true);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([file], { type: 'text/calendar;charset=utf-8' }));
  link.download = b ? 'training-batch.ics' : 'spom-date.ics';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

async function refreshDashboard() {
  const request = ++dashboardId;
  const data = await api('/api/state');
  if (request !== dashboardId) return;
  renderDashboard(data);
  if (state.meta) byId('connection').hidden = true;
}

async function loadOptions(field, path, key, label, signal) {
  const cacheKey = 'icai_options_' + path;
  if (key === 'states' && els.spomCountrySelect.value === '1' && state.meta?.spomIndiaStates?.length) {
    options(field, state.meta.spomIndiaStates, label);
    return;
  }
  options(field, [], 'Loading…');
  try {
    let cached;
    try { cached = JSON.parse(localStorage.getItem(cacheKey)); } catch {}
    let items = cached?.items;
    if (!(items?.length && Date.now() - cached.ts < 86400000)) {
      items = (await api(path, { signal }))[key];
      if (signal.aborted) return;
      try { localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), items })); } catch {}
    }
    options(field, items, items.length ? label : 'None listed');
  } catch (err) {
    if (signal.aborted) return;
    options(field, [], 'Try again');
    showToast(err.message, true);
  }
  renderIntro();
}

function fillCentres(data, id) {
  if (!data.allCentres?.length) return;
  const choices = data.allCentres.slice();
  if (id !== 'ALL' && !choices.some(c => String(c.id) === id)) {
    choices.push({ id, name: 'Saved centre (unlisted)' });
  }
  options(els.spomCentreSelect, choices, 'All centres', 'ALL');
  els.spomCentreSelect.value = id;
}

async function fetchResults(force = false, savedCentre = '') {
  if (!hasCity()) return;
  const spom = isExam();
  const city = cityField().value;
  const centre = savedCentre || els.spomCentreSelect.value || 'ALL';
  const region = els.regionSelect.value;
  const course = els.courseSelect.value;
  const path = spom
    ? '/api/spom/availability?' + new URLSearchParams({ country: els.spomCountrySelect.value, state: els.spomStateSelect.value, city, centre })
    : '/api/icai/batches?' + new URLSearchParams({ region, pou: city, course });
  const key = spom ? city + ':' + centre : [region, city, course].join(':');
  const signal = force && state.loaded ? search.signal : resetResults();
  if (force) {
    slotRequest?.abort();
    state.spomExpandedSlots = {};
    state.liveTargetKey = state.spomTargetKey = '';
  }
  state.busy = true;
  renderControls();
  els.statusLine.hidden = els.explorerLoader.hidden = false;
  if (savedCentre && savedCentre !== 'ALL') {
    options(els.spomCentreSelect, [{ id: centre, name: 'Saved centre' }], 'All centres', 'ALL');
    els.spomCentreSelect.value = centre;
  }
  if (remember.checked) savePreference();
  function display(data, cached) {
    if (spom) {
      fillCentres(data, centre);
      state.spomLiveCentres = data.centres || [];
      if (!cached && !data.stale) state.spomTargetKey = key;
    } else {
      state.liveBatches = data.batches || [];
      if (!cached) state.liveTargetKey = key;
    }
    const count = currentRows().length;
    const label = spom ? (count === 1 ? 'centre' : 'centres') : (count === 1 ? 'batch' : 'batches');
    const source = data.stale || cached ? 'Older data · ' : data.fromCache ? 'Cached · ' : '';
    els.explorerMeta.textContent = source + count + ' ' + label + (data.fetchedAt ? ' · ' + stamp(data.fetchedAt) : '');
    state.loaded = true;
    renderResults();
  }
  try {
    if (!force) {
      const cached = await api(path + '&cacheOnly=1', { signal }).catch(() => null);
      if (signal.aborted) return;
      if (cached?.fresh) return display(cached, false);
      if (cached?.fetchedAt && cached[spom ? 'centres' : 'batches']?.length) display(cached, true);
    }
    const data = await api(path + (force ? '&force=1' : ''), { signal });
    if (!signal.aborted) display(data, false);
  } catch (err) {
    if (signal.aborted) return;
    els.explorerMeta.textContent = state.loaded ? 'Refresh failed. Showing earlier results.' : 'Couldn’t load seats. Use Refresh to retry.';
    showToast(err.message, true);
  } finally {
    if (!signal.aborted) {
      state.busy = false;
      els.explorerLoader.hidden = true;
      renderControls();
    }
  }
}

async function watchCurrentCityCourse() {
  const regionId = els.regionSelect.value;
  const regionName = els.regionSelect.options[els.regionSelect.selectedIndex]?.textContent || regionId;
  const pouId = els.pouSelect.value;
  const pouName = els.pouSelect.options[els.pouSelect.selectedIndex]?.textContent || pouId;
  const courseId = els.courseSelect.value;
  const courseName = state.meta.courses.find(c => String(c.id) === courseId)?.name || 'All Courses';
  const targetKey = `${regionId}:${pouId}:${courseId}`;

  pendingWatch = true;
  renderControls();
  try {
    const initialBatches = state.liveTargetKey === targetKey && state.liveBatches.length
      ? state.liveBatches
      : undefined;
    await api('/api/watches', {
      method: 'POST',
      body: JSON.stringify({ profileId: state.profileId, regionId, regionName, pouId, pouName, courseId, courseName, initialBatches }),
    });
    await refreshDashboard();
    byId("tab-cities").click();
    showToast(`Monitoring new batches in ${pouName}.`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    pendingWatch = false;
    renderControls();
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

  pendingWatch = true;
  renderControls();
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
    byId('tab-spom').click();
    showToast(`Monitoring SPOM slots for ${centreId === 'ALL' ? cityName : centreName}.`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    pendingWatch = false;
    renderControls();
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

function clearFilters() {
  openOnly.checked = false;
  from.value = '';
  sort.value = 'soon';
  renderResults();
}

async function loadCities(signal) {
  const spom = isExam();
  const parent = spom ? els.spomStateSelect : els.regionSelect;
  const field = cityField();
  if (spom) options(els.spomCentreSelect, [], 'All centres', 'ALL');
  options(field, [], 'Select city');
  renderResults();
  if (!parent.value) return;
  const id = encodeURIComponent(parent.value);
  await loadOptions(field, spom ? '/api/spom/cities?state=' + id : '/api/icai/pous?region=' + id,
    spom ? 'cities' : 'pous', 'Select city', signal);
}

async function setMonitorMode(mode, selection) {
  state.mode = mode;
  const spom = isExam();
  const signal = resetResults();
  els.modeBatchesBtn.setAttribute('aria-pressed', String(!spom));
  els.modeSpomBtn.setAttribute('aria-pressed', String(spom));
  els.explorerForm.hidden = spom;
  els.spomForm.hidden = !spom;
  els.portalLink.href = spom ? state.meta.spomUrl : state.meta.icaiUrl;
  els.portalLinkLabel.textContent = spom ? 'SPOM portal' : 'ICAI portal';
  byId('remember-label').textContent = spom ? 'Remember city & centre' : 'Remember city & course';
  clearFilters();
  if (spom) {
    els.spomCountrySelect.value = selection?.country || '1';
    options(els.spomCitySelect, [], 'Select city');
    options(els.spomCentreSelect, [], 'All centres', 'ALL');
    await loadOptions(els.spomStateSelect, '/api/spom/states?country=' + encodeURIComponent(els.spomCountrySelect.value), 'states', 'Select state', signal);
    if (signal.aborted) return;
    els.spomStateSelect.value = selection?.state || '';
  } else {
    els.regionSelect.value = selection?.region || '';
    els.courseSelect.value = selection?.course || 'ALL';
    if (!els.courseSelect.value) els.courseSelect.value = 'ALL';
  }
  await loadCities(signal);
  if (signal.aborted || !selection?.city) return;
  cityField().value = selection.city;
  if (!hasCity()) {
    cityField().selectedIndex = 0;
    showToast('Couldn’t restore the city. Choose it again.', true);
    return;
  }
  await fetchResults(false, selection.centre);
}

function connectionError(message) {
  byId('connection').hidden = false;
  byId('connection').querySelector('span').textContent = message;
}

async function startFinder() {
  const meta = state.meta = await api('/api/meta');
  options(els.regionSelect, meta.regions, 'Select region');
  const courses = meta.courses.map(course => ({
    id: course.id,
    name: course.shortName || course.name,
  }));
  options(els.courseSelect, courses, 'All courses', 'ALL');
  els.spomCountrySelect.replaceChildren(...meta.spomCountries.map(c => new Option(c.name, c.id)));
  els.modeBatchesBtn.disabled = els.modeSpomBtn.disabled = remember.disabled = false;
  if (state.dashboard) byId('connection').hidden = true;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(prefKey())); } catch {}
  remember.checked = Boolean(saved);
  state.pref = saved || {};
  const mode = saved?.mode === 'spom' ? 'spom' : 'batches';
  await setMonitorMode(mode, saved?.[mode]);
}

function setupFinder() {
  els.modeBatchesBtn.disabled = els.modeSpomBtn.disabled = remember.disabled = true;
  els.regionSelect.disabled = els.courseSelect.disabled = true;
  const refresh = () => {
    if (!state.meta) startFinder().catch(() => connectionError('Search unavailable. Check your connection.'));
    refreshDashboard().catch(() => connectionError('Watchlist unavailable. Check your connection.'));
  };
  byId('reconnect').onclick = refresh;
  window.addEventListener('online', refresh);
  window.addEventListener('offline', () => connectionError('You’re offline. Results may be outdated.'));
  refresh();
  remember.onchange = () => {
    savePreference();
    showToast(remember.checked ? 'Your last search will open automatically on this device.' : 'Saved searches cleared on this device.');
  };
  const selections = {};
  function switchMode(mode) {
    if (state.mode === mode) return;
    selections[state.mode] = isExam()
      ? { country: els.spomCountrySelect.value, state: els.spomStateSelect.value, city: cityField().value, centre: els.spomCentreSelect.value }
      : { region: els.regionSelect.value, city: cityField().value, course: els.courseSelect.value };
    setMonitorMode(mode, selections[mode] || state.pref[mode]);
  }
  els.modeBatchesBtn.onclick = () => switchMode('batches');
  els.modeSpomBtn.onclick = () => switchMode('spom');
  els.spomCountrySelect.onchange = () => setMonitorMode('spom', { country: els.spomCountrySelect.value });
  els.regionSelect.onchange = els.spomStateSelect.onchange = () => loadCities(resetResults());
  els.pouSelect.onchange = els.spomCitySelect.onchange = () => {
    if (isExam()) options(els.spomCentreSelect, [], 'All centres', 'ALL');
    if (hasCity()) fetchResults();
    else resetResults();
  };
  els.courseSelect.onchange = els.spomCentreSelect.onchange = () => fetchResults();
  els.refreshBatchesBtn.onclick = () => fetchResults(true);
  els.watchCityBtn.onclick = watchCurrentCityCourse;
  els.watchSpomBtn.onclick = watchCurrentSpom;
  openOnly.onchange = from.onchange = sort.onchange = renderResults;
  byId('clear').onclick = clearFilters;
  byId('finder').addEventListener('click', event => {
    const btn = event.target.closest('[data-calendar],[data-exam-calendar]');
    if (btn) downloadCalendar(btn);
  });
  document.querySelector('.watchlist').addEventListener('click', event => {
    const btn = event.target.closest('[data-revisit]');
    if (!btn || !state.meta) return;
    const key = btn.dataset.revisit;
    const w = state.dashboard[key][Number(btn.dataset.index)];
    if (!w) return;
    if (key === 'spomWatches') {
      setMonitorMode('spom', { country: w.country_id, state: w.state_id, city: w.city_id, centre: w.centre_id });
    } else {
      setMonitorMode('batches', { region: w.region_id, city: w.pou_id, course: w.course_id });
    }
    byId('finder').focus();
    byId('finder').scrollIntoView({ block: 'nearest' });
  });
}

function setupInterface() {
  const theme = byId('theme-btn');
  const update = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    theme.setAttribute('aria-pressed', String(dark));
    document.querySelector('meta[name="theme-color"]').content = dark ? '#101b22' : '#f5f8fa';
  };
  theme.onclick = () => {
    document.documentElement.dataset.theme = theme.getAttribute('aria-pressed') === 'true' ? 'light' : 'dark';
    update();
    localStorage.setItem('icai_theme', document.documentElement.dataset.theme);
  };
  update();
  byId('watchlist-jump').onclick = () => {
    const list = document.querySelector('.watchlist');
    list.querySelector('[aria-selected=true]').focus({ preventScroll: true });
    list.scrollIntoView({ block: 'start' });
  };
  const guide = byId('guide');
  byId('guide-btn').onclick = () => { guide.hidden = false; };
  guide.querySelector('button').onclick = () => { guide.hidden = true; };
  let previous;
  for (const modal of document.querySelectorAll('.admin-backdrop')) {
    const close = modal.querySelector('.split-close-btn');
    new MutationObserver(() => {
      const visible = document.querySelector('.admin-backdrop:not([hidden])');
      document.querySelector('main').inert = document.querySelector('header').inert = Boolean(visible);
      if (visible === modal) {
        previous = document.activeElement;
        close.focus();
      } else if (!visible) previous?.focus();
    }).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
    modal.onclick = e => { if (e.target === modal) close.click(); };
    modal.onkeydown = e => {
      if (e.key === 'Escape') close.click();
      if (e.key !== 'Tab') return;
      const controls = [...modal.querySelectorAll('a,button,input,select')].filter(c => c.offsetWidth && !c.disabled && c.tabIndex >= 0);
      if (e.target === (e.shiftKey ? controls.at(0) : controls.at(-1))) {
        e.preventDefault();
        (e.shiftKey ? controls.at(-1) : controls[0]).focus();
      }
    };
  }
}

async function init() {
  setupTabs();
  setupInterface();
  syncAdminHash();
  window.addEventListener('hashchange', syncAdminHash);

  setupFinder();
  els.adminCloseBtn.addEventListener('click', () => {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    syncAdminHash();
  });

  els.spomTbody.addEventListener('click', async (e) => {
    const dateBtn = e.target.closest('[data-spom-date]');
    if (dateBtn) {
      const centreId = dateBtn.dataset.spomCentre;
      const examDate = dateBtn.dataset.spomDate;
      const key = `${centreId}::${examDate}`;
      slotRequest?.abort();
      const request = slotRequest = new AbortController();
      if (state.spomExpandedSlots[key]) {
        delete state.spomExpandedSlots[key];
        renderResults();
        return;
      }
      state.spomExpandedSlots = { [key]: 'loading' };
      renderResults();
      try {
        const res = await api(
          `/api/spom/timeslots?country=${encodeURIComponent(els.spomCountrySelect.value || '1')}&state=${encodeURIComponent(els.spomStateSelect.value)}&city=${encodeURIComponent(els.spomCitySelect.value)}&centre=${encodeURIComponent(centreId)}&date=${encodeURIComponent(examDate)}`,
          { signal: request.signal },
        );
        if (request.signal.aborted) return;
        state.spomExpandedSlots = { [key]: res.slots || [] };
      } catch (err) {
        if (request.signal.aborted) return;
        delete state.spomExpandedSlots[key];
        showToast(err.message, true);
      }
      renderResults();
      return;
    }

    const pinBtn = e.target.closest('[data-toggle-spom-idx]');
    if (!pinBtn) return;
    const centre = state.spomLiveCentres[Number(pinBtn.dataset.toggleSpomIdx)];
    if (!centre) return;
    const cityId = els.spomCitySelect.value;
    const watchId = `${state.profileId}::spom::${cityId}:${centre.centreId}`;
    const isWatched = (state.dashboard?.spomWatches || []).some((w) => w.id === watchId);
    pinBtn.disabled = true;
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
        byId('tab-spom').click();
        showToast(`Monitoring SPOM slots at ${centre.centreName}.`);
      }
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      pinBtn.disabled = false;
    }
  });

  els.batchesTbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-toggle-pin-idx]');
    if (!btn) return;
    const batch = state.liveBatches[Number(btn.dataset.togglePinIdx)];
    if (!batch) return;

    const pinnedSet = new Set((state.dashboard?.pins || []).map((p) => p.batch_no));
    btn.disabled = true;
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
        byId("tab-pins").click();
        showToast(`Monitoring ${batch.batchNo}.`);
      }
      await refreshDashboard();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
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
          : `ntfy saved for "${topic}" (test delivery failed. Check the topic or try Telegram).`,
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
    location.reload();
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
      location.reload();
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
      location.reload();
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
        }),
      });
      els.tgTokenInput.value = '';
      await refreshDashboard();
      showToast(res.commandsUpdated ? 'Bot settings and commands updated.' : 'Settings saved. Telegram command update failed.', !res.commandsUpdated);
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

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && navigator.onLine) refreshDashboard().catch(() => connectionError('Could not update watchlist.'));
  });
  setInterval(() => {
    if (!document.hidden && navigator.onLine) refreshDashboard().catch(() => connectionError("Watchlist update failed."));
  }, 30000);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
init();
