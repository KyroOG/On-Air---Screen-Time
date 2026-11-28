const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ScreenTimeDB } = require('./db');
const { getIdleTimeMs, isAudioPlaying, getForegroundWindowInfo } = require('./win32');
const { ensureTrayIcon } = require('./icon');

function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onair-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const icoPath = path.join(tmpDir, 'tray.ico');

  try {
    // 1. DB test
    const db = new ScreenTimeDB(dbPath);
    const now = Date.now();
    const id = db.insertSession({
      app_name: 'VS Code',
      exe_name: 'Code.exe',
      window_title: 'index.js - ScreenTimeTracker',
      domain: null,
      started_at: now - 60000,
      ended_at: now,
      duration_sec: 60,
      state: 'active',
      reason: 'input'
    });
    assert(id > 0, 'Session ID should be positive');
    db.updateSessionEnd(id, now + 30000, 90);

    const today = new Date();
    const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const summary = db.getDaySummary(dateStr);
    assert.strictEqual(summary.totals.active_sec, 90);
    assert.strictEqual(summary.apps[0].app_name, 'VS Code');
    const week = db.getWeekSummary(dateStr);
    assert.strictEqual(week.length, 7);
    db.close();

    // 2. Win32 FFI test
    const idle = getIdleTimeMs();
    assert(typeof idle === 'number' && idle >= 0, 'idleMs should be a non-negative number');
    const audio = isAudioPlaying();
    assert(typeof audio === 'boolean', 'isAudioPlaying should return boolean');
    getForegroundWindowInfo(); // Should not throw

    // 3. Tray icon generation test
    ensureTrayIcon(icoPath);
    assert(fs.existsSync(icoPath), 'tray.ico should be generated');
    assert(fs.statSync(icoPath).size > 100, 'tray.ico should be non-empty');

    console.log('All smoke tests passed.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run();
