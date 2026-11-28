const path = require('path');
const http = require('http');
const { Worker } = require('worker_threads');
const { ScreenTimeDB } = require('./db');
const { ScreenTimeTracker } = require('./tracker');
const { createServer } = require('./server');
const { openAppWindow } = require('./window');
const { ensureTrayIcon } = require('./icon');
const autoStart = require('./autostart');

const DEFAULT_PORT = 48321;
const startMinimized = process.argv.includes('--minimized');

function pingExistingInstance(port) {
  return new Promise((resolve) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: '/api/open-window', method: 'POST', timeout: 800 },
      (res) => {
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.end();
  });
}

function formatShortTime(sec) {
  const m = Math.floor(sec / 60);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? `${h}h ${rem}m` : `${rem}m`;
}

async function main() {
  // Single-instance check
  const alreadyRunning = await pingExistingInstance(DEFAULT_PORT);
  if (alreadyRunning) {
    process.exit(0);
  }

  const projectRoot = path.resolve(__dirname, '..');
  const uiDir = path.join(projectRoot, 'ui');
  const iconPath = ensureTrayIcon(path.join(projectRoot, 'assets', 'tray.ico'));

  const db = new ScreenTimeDB();
  let serverUrl = `http://127.0.0.1:${DEFAULT_PORT}`;
  let trayWorker = null;

  const tracker = new ScreenTimeTracker(db, (live) => {
    if (!trayWorker) return;
    const today = new Date();
    const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const summary = db.getDaySummary(dateStr);
    const activeLabel = formatShortTime(summary.totals.active_sec);
    const channel = live.paused
      ? 'Paused'
      : live.current
      ? (live.current.domain || live.current.appName)
      : 'Standby';
    trayWorker.postMessage({
      type: 'update',
      paused: live.paused,
      autoStart: autoStart.isAutoStartEnabled(),
      tip: `On Air · ${activeLabel} today · ${channel}`
    });
  });

  const server = createServer({
    db,
    tracker,
    autoStart,
    uiDir,
    onOpenWindow: () => openAppWindow(serverUrl)
  });

  await new Promise((resolve) => {
    server.listen(DEFAULT_PORT, '127.0.0.1', () => resolve());
    server.on('error', () => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
  });

  const addr = server.address();
  serverUrl = `http://127.0.0.1:${addr.port}`;

  // Start system tray worker
  trayWorker = new Worker(path.join(__dirname, 'tray-worker.js'), {
    workerData: { iconPath }
  });

  trayWorker.postMessage({
    type: 'update',
    paused: false,
    autoStart: autoStart.isAutoStartEnabled(),
    tip: 'On Air — Screen Time'
  });

  trayWorker.on('message', (msg) => {
    if (msg.type === 'open') {
      openAppWindow(serverUrl);
    } else if (msg.type === 'toggle-pause') {
      tracker.setPaused(!tracker.paused);
    } else if (msg.type === 'toggle-autostart') {
      const enabled = autoStart.toggleAutoStart();
      trayWorker.postMessage({ type: 'update', autoStart: enabled });
    } else if (msg.type === 'quit') {
      shutdown();
    }
  });

  tracker.start();

  if (!startMinimized) {
    openAppWindow(serverUrl);
  }

  function shutdown() {
    tracker.stop();
    if (trayWorker) {
      trayWorker.postMessage({ type: 'shutdown' });
    }
    server.close();
    db.close();
    setTimeout(() => process.exit(0), 150);
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
