const { getForegroundWindowInfo, getIdleTimeMs, isAudioPlaying } = require('./win32');

const POLL_INTERVAL_MS = 3000;
const IDLE_THRESHOLD_MS = 120 * 1000; // 2 minutes
const FLUSH_INTERVAL_MS = 15000;

class ScreenTimeTracker {
  constructor(db, onUpdate) {
    this.db = db;
    this.onUpdate = onUpdate;
    this.paused = false;
    this.timer = null;
    this.lastFlushAt = 0;
    this.current = null; // { id, app_name, exe_name, window_title, domain, started_at, ended_at, duration_sec, state, reason }
  }

  start() {
    if (this.timer) return;
    this._tick();
    this.timer = setInterval(() => this._tick(), POLL_INTERVAL_MS);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this._flushCurrent(true);
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.paused) {
      this._flushCurrent(true);
      this.current = null;
    } else {
      this._tick();
    }
    if (this.onUpdate) this.onUpdate(this.getLiveStatus());
  }

  getLiveStatus() {
    return {
      paused: this.paused,
      current: this.current
        ? {
            appName: this.current.app_name,
            exeName: this.current.exe_name,
            windowTitle: this.current.window_title,
            domain: this.current.domain,
            state: this.current.state,
            reason: this.current.reason,
            startedAt: this.current.started_at,
            durationSec: this.current.duration_sec
          }
        : null
    };
  }

  _tick() {
    if (this.paused) return;

    const now = Date.now();
    const info = getForegroundWindowInfo();
    if (!info) return;

    const idleMs = getIdleTimeMs();
    let state = 'active';
    let reason = 'input';

    if (idleMs < IDLE_THRESHOLD_MS) {
      state = 'active';
      reason = 'input';
    } else if (isAudioPlaying()) {
      state = 'active';
      reason = 'audio';
    } else if (info.isFullscreen) {
      state = 'active';
      reason = 'fullscreen';
    } else {
      state = 'idle';
      reason = 'idle';
    }

    const sameSession =
      this.current &&
      this.current.app_name === info.appName &&
      this.current.window_title === info.windowTitle &&
      this.current.domain === info.domain &&
      this.current.state === state &&
      this.current.reason === reason &&
      new Date(this.current.started_at).getDate() === new Date(now).getDate();

    if (sameSession) {
      this.current.ended_at = now;
      this.current.duration_sec = Math.max(
        Math.round((now - this.current.started_at) / 1000),
        POLL_INTERVAL_MS / 1000
      );
      if (now - this.lastFlushAt >= FLUSH_INTERVAL_MS) {
        this._flushCurrent(false);
      }
    } else {
      this._flushCurrent(true);
      this.current = {
        id: null,
        app_name: info.appName,
        exe_name: info.exeName,
        window_title: info.windowTitle,
        domain: info.domain || null,
        started_at: now,
        ended_at: now + POLL_INTERVAL_MS,
        duration_sec: Math.round(POLL_INTERVAL_MS / 1000),
        state,
        reason
      };
      this.current.id = this.db.insertSession(this.current);
      this.lastFlushAt = now;
    }

    if (this.onUpdate) this.onUpdate(this.getLiveStatus());
  }

  _flushCurrent(finalize) {
    if (!this.current || !this.current.id) return;
    this.db.updateSessionEnd(this.current.id, this.current.ended_at, this.current.duration_sec);
    this.lastFlushAt = Date.now();
    if (finalize) {
      this.current = null;
    }
  }
}

module.exports = { ScreenTimeTracker, POLL_INTERVAL_MS, IDLE_THRESHOLD_MS };
