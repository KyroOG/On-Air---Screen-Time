const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const VALUE_NAME = 'OnAirScreenTime';

function getLauncherPath() {
  const projectRoot = path.resolve(__dirname, '..');
  return path.join(projectRoot, 'launch-hidden.vbs');
}

function ensureHiddenLauncher() {
  const vbsPath = getLauncherPath();
  const projectRoot = path.resolve(__dirname, '..');
  const nodeExe = process.execPath;
  const entryScript = path.join(projectRoot, 'src', 'index.js');

  // VBScript launches node.exe with window style 0 (hidden) so no console flashes on login
  const vbsContent = [
    'Set WshShell = CreateObject("WScript.Shell")',
    `WshShell.CurrentDirectory = "${projectRoot.replace(/"/g, '""')}"`,
    `WshShell.Run """${nodeExe.replace(/"/g, '""')}"" ""${entryScript.replace(/"/g, '""')}"" --minimized", 0, False`,
    ''
  ].join('\r\n');

  fs.writeFileSync(vbsPath, vbsContent, 'utf8');
  return vbsPath;
}

function isAutoStartEnabled() {
  try {
    const out = execFileSync('reg.exe', ['query', REG_KEY, '/v', VALUE_NAME], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    return out.includes(VALUE_NAME);
  } catch {
    return false;
  }
}

function enableAutoStart() {
  const vbsPath = ensureHiddenLauncher();
  const command = `wscript.exe "${vbsPath}"`;
  execFileSync('reg.exe', ['add', REG_KEY, '/v', VALUE_NAME, '/t', 'REG_SZ', '/d', command, '/f'], {
    windowsHide: true,
    stdio: 'ignore'
  });
  return true;
}

function disableAutoStart() {
  try {
    execFileSync('reg.exe', ['delete', REG_KEY, '/v', VALUE_NAME, '/f'], {
      windowsHide: true,
      stdio: 'ignore'
    });
  } catch {
    // Already absent
  }
  return false;
}

function toggleAutoStart() {
  if (isAutoStartEnabled()) {
    return disableAutoStart();
  }
  return enableAutoStart();
}

module.exports = {
  isAutoStartEnabled,
  enableAutoStart,
  disableAutoStart,
  toggleAutoStart,
  ensureHiddenLauncher
};
