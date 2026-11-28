function localDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftDate(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return localDateStr(dt);
}

function formatDateLabel(dateStr) {
  const today = localDateStr();
  if (dateStr === today) return 'Today';
  if (dateStr === shiftDate(today, -1)) return 'Yesterday';
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
}

function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const remM = m % 60;
  if (h === 0) return `${remM}m`;
  return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
}

function formatClock(epochMs) {
  return new Date(epochMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const state = {
  selectedDate: localDateStr(),
  activeTab: 'apps', // 'apps' | 'sites'
  showWeek: false,
  themeMode: localStorage.getItem('onair_theme') || 'auto', // 'auto' | 'light' | 'dark'
  dayData: null
};

function applyTheme() {
  const root = document.documentElement;
  if (state.themeMode === 'auto') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', state.themeMode);
  }
  const btn = document.getElementById('themeBtn');
  btn.textContent = state.themeMode.charAt(0).toUpperCase() + state.themeMode.slice(1);
}

async function fetchJson(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function renderStatus(status) {
  const dot = document.getElementById('liveDot');
  const badge = document.getElementById('liveBadge');
  const channel = document.getElementById('liveChannel');
  const pauseBtn = document.getElementById('pauseBtn');
  const autostartBtn = document.getElementById('autostartBtn');

  const { live, autoStart } = status;
  autostartBtn.textContent = `Login: ${autoStart ? 'On' : 'Off'}`;
  autostartBtn.classList.toggle('active', autoStart);

  if (live.paused) {
    dot.className = 'on-air-dot paused';
    badge.className = 'brand-kicker paused';
    badge.textContent = 'PAUSED';
    channel.textContent = 'Recording suspended';
    pauseBtn.textContent = 'Resume';
    pauseBtn.classList.add('active');
    return;
  }

  pauseBtn.textContent = 'Pause';
  pauseBtn.classList.remove('active');

  if (!live.current) {
    dot.className = 'on-air-dot idle';
    badge.className = 'brand-kicker';
    badge.textContent = 'ON AIR';
    channel.textContent = 'Standby';
    return;
  }

  const cur = live.current;
  const isIdle = cur.state === 'idle';
  dot.className = isIdle ? 'on-air-dot idle' : 'on-air-dot';
  badge.className = 'brand-kicker';
  badge.textContent = isIdle ? 'IDLE' : cur.reason === 'audio' ? 'AUDIO' : cur.reason === 'fullscreen' ? 'FULLSCREEN' : 'ON AIR';
  channel.textContent = cur.domain ? `${cur.domain} (${cur.appName})` : cur.appName;
}

function renderDay(data) {
  state.dayData = data;
  const today = localDateStr();
  document.getElementById('todayBtn').textContent = formatDateLabel(data.date);
  document.getElementById('nextDayBtn').disabled = data.date >= today;

  // Hero
  document.getElementById('heroActiveTime').textContent = formatDuration(data.totals.active_sec);
  document.getElementById('heroMeta').innerHTML = `
    <span>Idle <strong>${formatDuration(data.totals.idle_sec)}</strong></span>
    <span class="sep">&middot;</span>
    <span>Audio <strong>${formatDuration(data.totals.audio_sec)}</strong></span>
    <span class="sep">&middot;</span>
    <span>Fullscreen <strong>${formatDuration(data.totals.fullscreen_sec)}</strong></span>
  `;

  // Cover feature
  const coverApp = document.getElementById('coverApp');
  const coverDetail = document.getElementById('coverDetail');
  if (data.apps.length > 0 && data.totals.active_sec > 0) {
    const top = data.apps[0];
    const pct = Math.round((top.active_sec / data.totals.active_sec) * 100);
    const topProgram = top.programs && top.programs[0] ? top.programs[0].label : '';
    coverApp.textContent = top.app_name;
    coverDetail.textContent = `${formatDuration(top.active_sec)} (${pct}% of active time)${topProgram ? ` · ${topProgram}` : ''}`;
  } else {
    coverApp.textContent = 'Dead air';
    coverDetail.textContent = 'Nothing logged for this date yet.';
  }

  // 24-hour strip
  const strip = document.getElementById('hourStrip');
  strip.innerHTML = data.hours
    .map((h) => {
      const activePct = Math.min(100, Math.round((h.active_sec / 3600) * 100));
      const idlePct = Math.min(100 - activePct, Math.round((h.idle_sec / 3600) * 100));
      const tip = `${String(h.hour).padStart(2, '0')}:00 — ${formatDuration(h.active_sec)} active, ${formatDuration(h.idle_sec)} idle`;
      return `
        <div class="hour-col" title="${escapeHtml(tip)}">
          ${idlePct > 0 ? `<div class="hour-bar-idle" style="height:${idlePct}%"></div>` : ''}
          ${activePct > 0 ? `<div class="hour-bar-active" style="height:${activePct}%"></div>` : ''}
        </div>
      `;
    })
    .join('');

  renderLineup();
  renderLog(data.recent);
}

function renderLineup() {
  const data = state.dayData;
  if (!data) return;

  const list = document.getElementById('lineupList');
  const countEl = document.getElementById('lineupCount');

  if (state.activeTab === 'apps') {
    countEl.textContent = `${data.apps.length} channels`;
    if (data.apps.length === 0) {
      list.innerHTML = `<div class="empty-state">Dead air. No channels tuned in.</div>`;
      return;
    }
    const maxSec = data.apps[0].active_sec || 1;
    list.innerHTML = data.apps
      .map((app, i) => {
        const pct = Math.max(2, Math.round((app.active_sec / maxSec) * 100));
        const chNum = `CH ${String(i + 1).padStart(2, '0')}`;
        const programsHtml = (app.programs || [])
          .map(
            (p) => `
            <div class="program-item">
              <span class="program-title">${escapeHtml(p.label)}</span>
              <span>${formatDuration(p.sec)}</span>
            </div>
          `
          )
          .join('');
        return `
          <div class="lineup-row ${i === 0 ? 'top-channel' : ''}" data-expandable>
            <div class="lineup-main">
              <span class="ch-num">${chNum}</span>
              <span class="ch-name">${escapeHtml(app.app_name)}</span>
              <span class="ch-time">${formatDuration(app.active_sec)}</span>
            </div>
            <div class="ch-bar-track"><div class="ch-bar-fill" style="width:${pct}%"></div></div>
            ${programsHtml ? `<div class="ch-programs">${programsHtml}</div>` : ''}
          </div>
        `;
      })
      .join('');

    list.querySelectorAll('[data-expandable]').forEach((row) => {
      row.addEventListener('click', () => row.classList.toggle('expanded'));
    });
  } else {
    countEl.textContent = `${data.websites.length} sites`;
    if (data.websites.length === 0) {
      list.innerHTML = `<div class="empty-state">No websites logged for this date.</div>`;
      return;
    }
    const maxSec = data.websites[0].active_sec || 1;
    list.innerHTML = data.websites
      .map((site, i) => {
        const pct = Math.max(2, Math.round((site.active_sec / maxSec) * 100));
        return `
          <div class="lineup-row ${i === 0 ? 'top-channel' : ''}">
            <div class="lineup-main">
              <span class="ch-num">${String(i + 1).padStart(2, '0')}</span>
              <span class="ch-name">${escapeHtml(site.domain)}</span>
              <span class="ch-time">${formatDuration(site.active_sec)}</span>
            </div>
            <div class="ch-bar-track"><div class="ch-bar-fill" style="width:${pct}%"></div></div>
          </div>
        `;
      })
      .join('');
  }
}

function renderLog(recent) {
  const list = document.getElementById('logList');
  if (!recent || recent.length === 0) {
    list.innerHTML = `<div class="empty-state">No airings recorded yet.</div>`;
    return;
  }

  list.innerHTML = recent
    .map((item) => {
      const tag = item.state === 'idle' ? 'IDLE' : item.reason === 'audio' ? 'AUDIO' : item.reason === 'fullscreen' ? 'FULL' : 'INPUT';
      const sub = item.domain ? `${item.domain} · ${item.window_title}` : item.window_title;
      return `
        <div class="log-row">
          <span class="log-time">${formatClock(item.started_at)}</span>
          <div class="log-body">
            <div class="log-app">${escapeHtml(item.app_name)}</div>
            <div class="log-title" title="${escapeHtml(sub)}">${escapeHtml(sub)}</div>
          </div>
          <div class="log-right">
            <span class="log-dur">${formatDuration(item.duration_sec)}</span>
            <span class="log-tag ${item.reason}">${tag}</span>
          </div>
        </div>
      `;
    })
    .join('');
}

async function loadWeek() {
  const { days } = await fetchJson(`/api/week?end=${state.selectedDate}`);
  const maxSec = Math.max(1, ...days.map((d) => d.active_sec));
  const totalSec = days.reduce((acc, d) => acc + d.active_sec, 0);
  document.getElementById('weekTotal').textContent = `${formatDuration(totalSec)} total`;

  const container = document.getElementById('weekBars');
  container.innerHTML = days
    .map((d) => {
      const pct = d.active_sec > 0 ? Math.max(4, Math.round((d.active_sec / maxSec) * 100)) : 0;
      const [y, m, day] = d.date.split('-').map(Number);
      const label = new Date(y, m - 1, day).toLocaleDateString(undefined, { weekday: 'short' });
      return `
        <div class="week-day ${d.date === state.selectedDate ? 'selected' : ''}" data-date="${d.date}">
          <div class="week-bar-track"><div class="week-bar-fill" style="height:${pct}%"></div></div>
          <span class="week-day-label">${label}</span>
          <span class="week-day-val">${formatDuration(d.active_sec)}</span>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-date]').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedDate = el.getAttribute('data-date');
      refreshAll();
    });
  });
}

async function refreshAll() {
  try {
    const [status, dayData] = await Promise.all([
      fetchJson('/api/status'),
      fetchJson(`/api/day?date=${state.selectedDate}`)
    ]);
    renderStatus(status);
    renderDay(dayData);
    if (state.showWeek) {
      await loadWeek();
    }
  } catch (err) {
    console.error('Refresh error:', err);
  }
}

function initEvents() {
  document.getElementById('prevDayBtn').addEventListener('click', () => {
    state.selectedDate = shiftDate(state.selectedDate, -1);
    refreshAll();
  });

  document.getElementById('nextDayBtn').addEventListener('click', () => {
    const today = localDateStr();
    if (state.selectedDate < today) {
      state.selectedDate = shiftDate(state.selectedDate, 1);
      refreshAll();
    }
  });

  document.getElementById('todayBtn').addEventListener('click', () => {
    state.selectedDate = localDateStr();
    refreshAll();
  });

  document.getElementById('weekToggleBtn').addEventListener('click', async () => {
    state.showWeek = !state.showWeek;
    document.getElementById('weekPanel').classList.toggle('hidden', !state.showWeek);
    document.getElementById('weekToggleBtn').classList.toggle('active', state.showWeek);
    if (state.showWeek) await loadWeek();
  });

  document.getElementById('pauseBtn').addEventListener('click', async () => {
    await fetchJson('/api/toggle-pause', { method: 'POST' });
    refreshAll();
  });

  document.getElementById('autostartBtn').addEventListener('click', async () => {
    await fetchJson('/api/toggle-autostart', { method: 'POST' });
    refreshAll();
  });

  document.getElementById('themeBtn').addEventListener('click', () => {
    const order = ['auto', 'light', 'dark'];
    state.themeMode = order[(order.indexOf(state.themeMode) + 1) % order.length];
    localStorage.setItem('onair_theme', state.themeMode);
    applyTheme();
  });

  document.getElementById('tabApps').addEventListener('click', () => {
    state.activeTab = 'apps';
    document.getElementById('tabApps').classList.add('active');
    document.getElementById('tabSites').classList.remove('active');
    renderLineup();
  });

  document.getElementById('tabSites').addEventListener('click', () => {
    state.activeTab = 'sites';
    document.getElementById('tabSites').classList.add('active');
    document.getElementById('tabApps').classList.remove('active');
    renderLineup();
  });
}

applyTheme();
initEvents();
refreshAll();
setInterval(refreshAll, 5000);
