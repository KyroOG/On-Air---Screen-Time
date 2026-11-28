const path = require('path');
const koffi = require('koffi');

const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');
const ole32 = koffi.load('ole32.dll');

// Structs
const LASTINPUTINFO = koffi.struct('LASTINPUTINFO', {
  cbSize: 'uint32',
  dwTime: 'uint32'
});

const RECT = koffi.struct('RECT', {
  left: 'int32',
  top: 'int32',
  right: 'int32',
  bottom: 'int32'
});

const MONITORINFO = koffi.struct('MONITORINFO', {
  cbSize: 'uint32',
  rcMonitor: RECT,
  rcWork: RECT,
  dwFlags: 'uint32'
});

const GUID = koffi.struct('GUID', {
  Data1: 'uint32',
  Data2: 'uint16',
  Data3: 'uint16',
  Data4: koffi.array('uint8', 8)
});

// Win32 Functions
const GetForegroundWindow = user32.func('void* GetForegroundWindow()');
const GetWindowTextW = user32.func('int GetWindowTextW(void* hWnd, _Out_ uint16* lpString, int nMaxCount)');
const GetClassNameW = user32.func('int GetClassNameW(void* hWnd, _Out_ uint16* lpClassName, int nMaxCount)');
const GetWindowThreadProcessId = user32.func('uint32 GetWindowThreadProcessId(void* hWnd, _Out_ uint32* lpdwProcessId)');
const GetLastInputInfo = user32.func('bool GetLastInputInfo(_Inout_ LASTINPUTINFO* plii)');
const GetWindowRect = user32.func('bool GetWindowRect(void* hWnd, _Out_ RECT* lpRect)');
const MonitorFromWindow = user32.func('void* MonitorFromWindow(void* hwnd, uint32 dwFlags)');
const GetMonitorInfoW = user32.func('bool GetMonitorInfoW(void* hMonitor, _Inout_ MONITORINFO* lpmi)');

const GetTickCount = kernel32.func('uint32 GetTickCount()');
const OpenProcess = kernel32.func('void* OpenProcess(uint32 dwDesiredAccess, bool bInheritHandle, uint32 dwProcessId)');
const CloseHandle = kernel32.func('bool CloseHandle(void* hObject)');
const QueryFullProcessImageNameW = kernel32.func('bool QueryFullProcessImageNameW(void* hProcess, uint32 dwFlags, _Out_ uint16* lpExeName, _Inout_ uint32* lpdwSize)');

const CoInitializeEx = ole32.func('int32 CoInitializeEx(void* pvReserved, uint32 dwCoInit)');
const CoCreateInstance = ole32.func('int32 CoCreateInstance(GUID* rclsid, void* pUnkOuter, uint32 dwClsContext, GUID* riid, _Out_ void** ppv)');

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const MONITOR_DEFAULTTONEAREST = 2;
const COINIT_MULTITHREADED = 0x0;
const CLSCTX_ALL = 23;

function makeGuid(d1, d2, d3, d4) {
  return { Data1: d1, Data2: d2, Data3: d3, Data4: d4 };
}

// {BCDE0395-E52F-467C-8E3D-C4579291692E}
const CLSID_MMDeviceEnumerator = makeGuid(0xBCDE0395, 0xE52F, 0x467C, [0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E]);
// {A95664D2-9614-4F35-A746-DE8DB63617E6}
const IID_IMMDeviceEnumerator = makeGuid(0xA95664D2, 0x9614, 0x4F35, [0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6]);
// {C02216F6-8C67-4B5B-9D00-D008E73E0064}
const IID_IAudioMeterInformation = makeGuid(0xC02216F6, 0x8C67, 0x4B5B, [0x9D, 0x00, 0xD0, 0x08, 0xE7, 0x3E, 0x00, 0x64]);

// COM vtable prototypes
const ProtoRelease = koffi.proto('uint32 __stdcall Release(void* self)');
const ProtoGetDefaultAudioEndpoint = koffi.proto('int32 __stdcall GetDefaultAudioEndpoint(void* self, int dataFlow, int role, _Out_ void** ppEndpoint)');
const ProtoActivate = koffi.proto('int32 __stdcall Activate(void* self, GUID* iid, uint32 dwClsCtx, void* pActivationParams, _Out_ void** ppInterface)');
const ProtoGetPeakValue = koffi.proto('int32 __stdcall GetPeakValue(void* self, _Out_ float* pfPeak)');

let audioMeter = null;
let comInitialized = false;

function initAudioMeter() {
  try {
    if (!comInitialized) {
      CoInitializeEx(null, COINIT_MULTITHREADED);
      comInitialized = true;
    }
    const enumOut = [null];
    const hr1 = CoCreateInstance(CLSID_MMDeviceEnumerator, null, CLSCTX_ALL, IID_IMMDeviceEnumerator, enumOut);
    if (hr1 < 0 || !enumOut[0]) return null;
    const enumerator = enumOut[0];

    const enumVtbl = koffi.decode(koffi.decode(enumerator, 'void*'), 'void*', 8);
    const getDefaultEndpoint = koffi.decode(enumVtbl[4], koffi.pointer(ProtoGetDefaultAudioEndpoint));
    const releaseEnum = koffi.decode(enumVtbl[2], koffi.pointer(ProtoRelease));

    const devOut = [null];
    const hr2 = getDefaultEndpoint(enumerator, 0, 1, devOut); // eRender = 0, eMultimedia = 1
    releaseEnum(enumerator);
    if (hr2 < 0 || !devOut[0]) return null;
    const device = devOut[0];

    const devVtbl = koffi.decode(koffi.decode(device, 'void*'), 'void*', 8);
    const activate = koffi.decode(devVtbl[3], koffi.pointer(ProtoActivate));
    const releaseDev = koffi.decode(devVtbl[2], koffi.pointer(ProtoRelease));

    const meterOut = [null];
    const hr3 = activate(device, IID_IAudioMeterInformation, CLSCTX_ALL, null, meterOut);
    releaseDev(device);
    if (hr3 < 0 || !meterOut[0]) return null;

    const meter = meterOut[0];
    const meterVtbl = koffi.decode(koffi.decode(meter, 'void*'), 'void*', 5);
    const getPeakValue = koffi.decode(meterVtbl[3], koffi.pointer(ProtoGetPeakValue));
    const releaseMeter = koffi.decode(meterVtbl[2], koffi.pointer(ProtoRelease));

    return { meter, getPeakValue, releaseMeter };
  } catch {
    return null;
  }
}

function isAudioPlaying() {
  try {
    if (!audioMeter) {
      audioMeter = initAudioMeter();
    }
    if (!audioMeter) return false;

    const peak = [0];
    const hr = audioMeter.getPeakValue(audioMeter.meter, peak);
    if (hr < 0) {
      // Audio device may have changed; re-initialize next time
      try { audioMeter.releaseMeter(audioMeter.meter); } catch {}
      audioMeter = null;
      return false;
    }
    return peak[0] > 0.001;
  } catch {
    audioMeter = null;
    return false;
  }
}

function getIdleTimeMs() {
  const lii = { cbSize: koffi.sizeof(LASTINPUTINFO), dwTime: 0 };
  if (!GetLastInputInfo(lii)) return 0;
  return (GetTickCount() - lii.dwTime) >>> 0;
}

const APP_FRIENDLY_NAMES = {
  'code.exe': 'VS Code',
  'chrome.exe': 'Google Chrome',
  'msedge.exe': 'Microsoft Edge',
  'firefox.exe': 'Firefox',
  'brave.exe': 'Brave',
  'arc.exe': 'Arc',
  'opera.exe': 'Opera',
  'vivaldi.exe': 'Vivaldi',
  'slack.exe': 'Slack',
  'discord.exe': 'Discord',
  'teams.exe': 'Microsoft Teams',
  'ms-teams.exe': 'Microsoft Teams',
  'spotify.exe': 'Spotify',
  'vlc.exe': 'VLC Media Player',
  'windowsterminal.exe': 'Windows Terminal',
  'powershell.exe': 'PowerShell',
  'pwsh.exe': 'PowerShell',
  'cmd.exe': 'Command Prompt',
  'explorer.exe': 'File Explorer',
  'notion.exe': 'Notion',
  'obsidian.exe': 'Obsidian',
  'figma.exe': 'Figma',
  'winword.exe': 'Microsoft Word',
  'excel.exe': 'Microsoft Excel',
  'powerpnt.exe': 'PowerPoint',
  'outlook.exe': 'Outlook',
  'olk.exe': 'Outlook',
  'zoom.exe': 'Zoom'
};

const BROWSER_EXES = new Set([
  'chrome.exe',
  'msedge.exe',
  'firefox.exe',
  'brave.exe',
  'arc.exe',
  'opera.exe',
  'vivaldi.exe'
]);

const SHELL_CLASSES = new Set([
  'Progman',
  'WorkerW',
  'Shell_TrayWnd',
  'Shell_SecondaryTrayWnd',
  'Windows.UI.Core.CoreWindow'
]);

function friendlyAppName(exeName) {
  const lower = exeName.toLowerCase();
  if (APP_FRIENDLY_NAMES[lower]) return APP_FRIENDLY_NAMES[lower];
  const base = exeName.replace(/\.exe$/i, '');
  if (!base) return 'Unknown';
  return base.charAt(0).toUpperCase() + base.slice(1);
}

const DOMAIN_REGEX = /\b([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|dev|ai|co|edu|gov|app|tv|me|gg|uk|de|jp|fr|in|ca|au))\b/i;

function extractWebsite(exeName, windowTitle) {
  if (!BROWSER_EXES.has(exeName.toLowerCase())) return null;
  if (!windowTitle) return null;

  // Strip common browser suffixes
  let cleaned = windowTitle
    .replace(/\s*[-—–]\s*(Google Chrome|Microsoft\u200B?\s*Edge|Mozilla Firefox|Brave|Opera|Vivaldi|Arc)(\s*[-—–]\s*.*)?$/i, '')
    .trim();

  if (!cleaned) return null;

  // Check if an explicit domain appears in the title
  const domainMatch = cleaned.match(DOMAIN_REGEX);
  if (domainMatch) {
    return domainMatch[1].toLowerCase();
  }

  // Otherwise take the site/app segment (often after last " - " or " | " or " · ")
  const parts = cleaned.split(/\s+(?:-|—|–|\||·)\s+/);
  const candidate = parts[parts.length - 1].trim();
  if (candidate && candidate.length <= 42) {
    return candidate;
  }
  return cleaned.slice(0, 42);
}

function readWideString(fn, ...args) {
  const buf = new Uint16Array(512);
  const len = fn(...args, buf, 512);
  if (len <= 0) return '';
  return Buffer.from(buf.buffer, 0, len * 2).toString('utf16le');
}

function getExePathForPid(pid) {
  if (!pid) return '';
  const hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!hProc) return '';
  try {
    const buf = new Uint16Array(512);
    const size = [512];
    if (QueryFullProcessImageNameW(hProc, 0, buf, size)) {
      return Buffer.from(buf.buffer, 0, size[0] * 2).toString('utf16le');
    }
    return '';
  } finally {
    CloseHandle(hProc);
  }
}

function isWindowFullscreen(hwnd, className) {
  if (!hwnd || SHELL_CLASSES.has(className)) return false;
  const rect = { left: 0, top: 0, right: 0, bottom: 0 };
  if (!GetWindowRect(hwnd, rect)) return false;
  const hMon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
  if (!hMon) return false;
  const mi = {
    cbSize: koffi.sizeof(MONITORINFO),
    rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 },
    rcWork: { left: 0, top: 0, right: 0, bottom: 0 },
    dwFlags: 0
  };
  if (!GetMonitorInfoW(hMon, mi)) return false;
  const m = mi.rcMonitor;
  return (
    rect.left <= m.left &&
    rect.top <= m.top &&
    rect.right >= m.right &&
    rect.bottom >= m.bottom &&
    (rect.right - rect.left) > 0 &&
    (rect.bottom - rect.top) > 0
  );
}

function getForegroundWindowInfo() {
  const hwnd = GetForegroundWindow();
  if (!hwnd) return null;

  const pidOut = [0];
  GetWindowThreadProcessId(hwnd, pidOut);
  const pid = pidOut[0];
  const exePath = getExePathForPid(pid);
  const exeName = exePath ? path.basename(exePath) : 'unknown.exe';
  const windowTitle = readWideString(GetWindowTextW, hwnd).trim() || friendlyAppName(exeName);
  const className = readWideString(GetClassNameW, hwnd);
  const appName = friendlyAppName(exeName);
  const domain = extractWebsite(exeName, windowTitle);
  const isFullscreen = isWindowFullscreen(hwnd, className);

  return {
    pid,
    exeName,
    appName,
    windowTitle,
    domain,
    isFullscreen
  };
}

module.exports = {
  getForegroundWindowInfo,
  getIdleTimeMs,
  isAudioPlaying
};
