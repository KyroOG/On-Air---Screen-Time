const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8'
};

function todayDateStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function createServer({ db, tracker, autoStart, onOpenWindow, uiDir }) {
  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const pathname = urlObj.pathname;

    // API endpoints
    if (pathname === '/api/status' && req.method === 'GET') {
      const today = todayDateStr();
      const summary = db.getDaySummary(today);
      const live = tracker.getLiveStatus();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        live,
        autoStart: autoStart.isAutoStartEnabled(),
        todayActiveSec: summary.totals.active_sec,
        todayIdleSec: summary.totals.idle_sec
      }));
      return;
    }

    if (pathname === '/api/day' && req.method === 'GET') {
      const dateStr = urlObj.searchParams.get('date') || todayDateStr();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid date format' }));
        return;
      }
      const data = db.getDaySummary(dateStr);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
      return;
    }

    if (pathname === '/api/week' && req.method === 'GET') {
      const endStr = urlObj.searchParams.get('end') || todayDateStr();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(endStr)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid date format' }));
        return;
      }
      const days = db.getWeekSummary(endStr);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ days }));
      return;
    }

    if (pathname === '/api/toggle-pause' && req.method === 'POST') {
      tracker.setPaused(!tracker.paused);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ paused: tracker.paused }));
      return;
    }

    if (pathname === '/api/toggle-autostart' && req.method === 'POST') {
      const enabled = autoStart.toggleAutoStart();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ autoStart: enabled }));
      return;
    }

    if (pathname === '/api/open-window' && req.method === 'POST') {
      if (onOpenWindow) onOpenWindow();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // Static files from ui/
    const relPath = pathname === '/' ? '/index.html' : pathname;
    const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(uiDir, safePath);

    if (!fullPath.startsWith(uiDir) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(fullPath).pipe(res);
  });

  return server;
}

module.exports = { createServer };
