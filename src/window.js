const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function findBrowserPath() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function openAppWindow(url) {
  const browser = findBrowserPath();
  if (browser) {
    const profile = path.join(process.env.LOCALAPPDATA || '', 'OnAirScreenTime', 'browser-profile');
    const child = spawn(browser, [
      `--app=${url}`,
      '--window-size=1080,760',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check'
    ], { detached: true, stdio: 'ignore', windowsHide: false });
    child.unref();
    return;
  }

  const child = spawn('cmd.exe', ['/c', 'start', '', url], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.unref();
}

module.exports = { openAppWindow };