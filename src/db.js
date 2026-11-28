const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

function getDefaultDbPath() {
  const base = process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local');
  const dir = path.join(base, 'OnAirScreenTime');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'screentime.db');
}

class ScreenTimeDB {
  constructor(dbPath = getDefaultDbPath()) {
    this.dbPath = dbPath;
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this._initSchema();
    this._prepareStatements();
  }

  _initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        app_name TEXT NOT NULL,
        exe_name TEXT NOT NULL,
        window_title TEXT NOT NULL,
        domain TEXT,
        started_at INTEGER NOT NULL,
        ended_at INTEGER NOT NULL,
        duration_sec INTEGER NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('active', 'idle')),
        reason TEXT NOT NULL CHECK(reason IN ('input', 'audio', 'fullscreen', 'idle'))
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_started ON sessions(started_at);
      CREATE INDEX IF NOT EXISTS idx_sessions_ended ON sessions(ended_at);
      CREATE INDEX IF NOT EXISTS idx_sessions_app ON sessions(app_name);
      CREATE INDEX IF NOT EXISTS idx_sessions_domain ON sessions(domain);
    `);
  }

  _prepareStatements() {
    this.stmtInsert = this.db.prepare(`
      INSERT INTO sessions (app_name, exe_name, window_title, domain, started_at, ended_at, duration_sec, state, reason)
      VALUES (@app_name, @exe_name, @window_title, @domain, @started_at, @ended_at, @duration_sec, @state, @reason)
    `);

    this.stmtUpdate = this.db.prepare(`
      UPDATE sessions
      SET ended_at = @ended_at, duration_sec = @duration_sec
      WHERE id = @id
    `);
  }

  insertSession(session) {
    const info = this.stmtInsert.run(session);
    return info.lastInsertRowid;
  }

  updateSessionEnd(id, endedAt, durationSec) {
    this.stmtUpdate.run({ id, ended_at: endedAt, duration_sec: durationSec });
  }

  /**
   * Returns local-timezone [startMs, endMs) for a YYYY-MM-DD date string.
   */
  _dayBounds(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const start = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    const end = new Date(y, m - 1, d + 1, 0, 0, 0, 0).getTime();
    return [start, end];
  }

  getDaySummary(dateStr) {
    const [startMs, endMs] = this._dayBounds(dateStr);

    const totals = this.db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN state = 'active' THEN duration_sec ELSE 0 END), 0) AS active_sec,
        COALESCE(SUM(CASE WHEN state = 'idle' THEN duration_sec ELSE 0 END), 0) AS idle_sec,
        COALESCE(SUM(CASE WHEN reason = 'audio' THEN duration_sec ELSE 0 END), 0) AS audio_sec,
        COALESCE(SUM(CASE WHEN reason = 'fullscreen' THEN duration_sec ELSE 0 END), 0) AS fullscreen_sec,
        COUNT(*) AS session_count
      FROM sessions
      WHERE started_at >= ? AND started_at < ?
    `).get(startMs, endMs);

    const apps = this.db.prepare(`
      SELECT
        app_name,
        exe_name,
        SUM(duration_sec) AS active_sec,
        COUNT(*) AS switches,
        MAX(ended_at) AS last_seen
      FROM sessions
      WHERE started_at >= ? AND started_at < ? AND state = 'active'
      GROUP BY app_name, exe_name
      ORDER BY active_sec DESC
      LIMIT 40
    `).all(startMs, endMs);

    // For top 12 apps, fetch top window titles / domains
    const stmtTopTitles = this.db.prepare(`
      SELECT
        COALESCE(domain, window_title) AS label,
        domain IS NOT NULL AS is_site,
        SUM(duration_sec) AS sec
      FROM sessions
      WHERE started_at >= ? AND started_at < ? AND state = 'active' AND app_name = ?
      GROUP BY label, is_site
      ORDER BY sec DESC
      LIMIT 4
    `);

    for (let i = 0; i < Math.min(apps.length, 15); i++) {
      apps[i].programs = stmtTopTitles.all(startMs, endMs, apps[i].app_name);
    }

    const websites = this.db.prepare(`
      SELECT
        domain,
        SUM(duration_sec) AS active_sec,
        COUNT(*) AS switches
      FROM sessions
      WHERE started_at >= ? AND started_at < ? AND state = 'active' AND domain IS NOT NULL AND domain != ''
      GROUP BY domain
      ORDER BY active_sec DESC
      LIMIT 20
    `).all(startMs, endMs);

    // 24-hour breakdown
    const rawHours = this.db.prepare(`
      SELECT started_at, duration_sec, state
      FROM sessions
      WHERE started_at >= ? AND started_at < ?
    `).all(startMs, endMs);

    const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, active_sec: 0, idle_sec: 0 }));
    for (const row of rawHours) {
      const h = new Date(row.started_at).getHours();
      if (row.state === 'active') {
        hours[h].active_sec += row.duration_sec;
      } else {
        hours[h].idle_sec += row.duration_sec;
      }
    }

    const recent = this.db.prepare(`
      SELECT id, app_name, exe_name, window_title, domain, started_at, ended_at, duration_sec, state, reason
      FROM sessions
      WHERE started_at >= ? AND started_at < ?
      ORDER BY started_at DESC
      LIMIT 60
    `).all(startMs, endMs);

    return {
      date: dateStr,
      totals,
      apps,
      websites,
      hours,
      recent
    };
  }

  getWeekSummary(endDateStr) {
    const [y, m, d] = endDateStr.split('-').map(Number);
    const days = [];
    const stmtDay = this.db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN state = 'active' THEN duration_sec ELSE 0 END), 0) AS active_sec,
        COALESCE(SUM(CASE WHEN state = 'idle' THEN duration_sec ELSE 0 END), 0) AS idle_sec
      FROM sessions
      WHERE started_at >= ? AND started_at < ?
    `);

    const stmtTopApp = this.db.prepare(`
      SELECT app_name, SUM(duration_sec) AS sec
      FROM sessions
      WHERE started_at >= ? AND started_at < ? AND state = 'active'
      GROUP BY app_name
      ORDER BY sec DESC
      LIMIT 1
    `);

    for (let offset = 6; offset >= 0; offset--) {
      const dt = new Date(y, m - 1, d - offset, 0, 0, 0, 0);
      const startMs = dt.getTime();
      const endMs = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1, 0, 0, 0, 0).getTime();
      const dateStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const row = stmtDay.get(startMs, endMs);
      const top = stmtTopApp.get(startMs, endMs);
      days.push({
        date: dateStr,
        active_sec: row.active_sec,
        idle_sec: row.idle_sec,
        top_app: top ? top.app_name : null,
        top_app_sec: top ? top.sec : 0
      });
    }
    return days;
  }

  close() {
    this.db.close();
  }
}

module.exports = { ScreenTimeDB, getDefaultDbPath };
