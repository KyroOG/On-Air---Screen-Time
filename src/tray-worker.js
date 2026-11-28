const { parentPort, workerData } = require('worker_threads');
const koffi = require('koffi');

const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');
const shell32 = koffi.load('shell32.dll');

const WM_DESTROY = 0x0002;
const WM_COMMAND = 0x0111;
const WM_USER = 0x0400;
const WM_TRAYICON = WM_USER + 1;
const WM_LBUTTONUP = 0x0202;
const WM_LBUTTONDBLCLK = 0x0203;
const WM_RBUTTONUP = 0x0205;

const NIM_ADD = 0x00000000;
const NIM_MODIFY = 0x00000001;
const NIM_DELETE = 0x00000002;
const NIF_MESSAGE = 0x00000001;
const NIF_ICON = 0x00000002;
const NIF_TIP = 0x00000004;

const IMAGE_ICON = 1;
const LR_LOADFROMFILE = 0x00000010;
const LR_DEFAULTSIZE = 0x00000040;

const MF_STRING = 0x00000000;
const MF_SEPARATOR = 0x00000800;
const MF_CHECKED = 0x00000008;
const MF_UNCHECKED = 0x00000000;
const TPM_RIGHTALIGN = 0x0008;
const TPM_BOTTOMALIGN = 0x0020;
const TPM_RETURNCMD = 0x0100;
const TPM_NONOTIFY = 0x0080;

const ID_OPEN = 1001;
const ID_TOGGLE_PAUSE = 1002;
const ID_TOGGLE_AUTOSTART = 1003;
const ID_QUIT = 1004;

const POINT = koffi.struct('POINT', { x: 'int32', y: 'int32' });
const MSG = koffi.struct('MSG', {
  hwnd: 'void*',
  message: 'uint32',
  wParam: 'uintptr_t',
  lParam: 'intptr_t',
  time: 'uint32',
  pt: POINT
});

const WndProcProto = koffi.proto('intptr_t __stdcall WndProc(void* hwnd, uint32 msg, uintptr_t wParam, intptr_t lParam)');

const WNDCLASSEXW = koffi.struct('WNDCLASSEXW', {
  cbSize: 'uint32',
  style: 'uint32',
  lpfnWndProc: koffi.pointer(WndProcProto),
  cbClsExtra: 'int32',
  cbWndExtra: 'int32',
  hInstance: 'void*',
  hIcon: 'void*',
  hCursor: 'void*',
  hbrBackground: 'void*',
  lpszMenuName: 'const uint16*',
  lpszClassName: 'const uint16*',
  hIconSm: 'void*'
});

const NOTIFYICONDATAW = koffi.struct('NOTIFYICONDATAW', {
  cbSize: 'uint32',
  hWnd: 'void*',
  uID: 'uint32',
  uFlags: 'uint32',
  uCallbackMessage: 'uint32',
  hIcon: 'void*',
  szTip: koffi.array('uint16', 128),
  dwState: 'uint32',
  dwStateMask: 'uint32',
  szInfo: koffi.array('uint16', 256),
  uVersion: 'uint32',
  szInfoTitle: koffi.array('uint16', 64),
  dwInfoFlags: 'uint32',
  guidItem: koffi.array('uint8', 16),
  hBalloonIcon: 'void*'
});

const GetModuleHandleW = kernel32.func('void* GetModuleHandleW(const uint16* lpModuleName)');
const RegisterClassExW = user32.func('uint16 RegisterClassExW(WNDCLASSEXW* lpwcx)');
const CreateWindowExW = user32.func('void* CreateWindowExW(uint32 dwExStyle, const uint16* lpClassName, const uint16* lpWindowName, uint32 dwStyle, int X, int Y, int nWidth, int nHeight, void* hWndParent, void* hMenu, void* hInstance, void* lpParam)');
const DefWindowProcW = user32.func('intptr_t DefWindowProcW(void* hWnd, uint32 Msg, uintptr_t wParam, intptr_t lParam)');
const GetMessageW = user32.func('int GetMessageW(_Out_ MSG* lpMsg, void* hWnd, uint32 wMsgFilterMin, uint32 wMsgFilterMax)');
const TranslateMessage = user32.func('bool TranslateMessage(MSG* lpMsg)');
const DispatchMessageW = user32.func('intptr_t DispatchMessageW(MSG* lpMsg)');
const PostMessageW = user32.func('bool PostMessageW(void* hWnd, uint32 Msg, uintptr_t wParam, intptr_t lParam)');
const PostQuitMessage = user32.func('void PostQuitMessage(int nExitCode)');
const DestroyWindow = user32.func('bool DestroyWindow(void* hWnd)');
const LoadImageW = user32.func('void* LoadImageW(void* hInst, const uint16* name, uint32 type, int cx, int cy, uint32 fuLoad)');
const DestroyIcon = user32.func('bool DestroyIcon(void* hIcon)');
const CreatePopupMenu = user32.func('void* CreatePopupMenu()');
const AppendMenuW = user32.func('bool AppendMenuW(void* hMenu, uint32 uFlags, uintptr_t uIDNewItem, const uint16* lpNewItem)');
const DestroyMenu = user32.func('bool DestroyMenu(void* hMenu)');
const TrackPopupMenu = user32.func('int TrackPopupMenu(void* hMenu, uint32 uFlags, int x, int y, int nReserved, void* hWnd, void* prcRect)');
const SetForegroundWindow = user32.func('bool SetForegroundWindow(void* hWnd)');
const GetCursorPos = user32.func('bool GetCursorPos(_Out_ POINT* lpPoint)');
const Shell_NotifyIconW = shell32.func('bool Shell_NotifyIconW(uint32 dwMessage, NOTIFYICONDATAW* lpData)');

function toUtf16Array(str, fixedLen) {
  const buf = Buffer.from(str + '\0', 'utf16le');
  const arr = new Array(fixedLen).fill(0);
  const count = Math.min(Math.floor(buf.length / 2), fixedLen - 1);
  for (let i = 0; i < count; i++) {
    arr[i] = buf.readUInt16LE(i * 2);
  }
  return arr;
}

function toUtf16Ptr(str) {
  return Buffer.from(str + '\0', 'utf16le');
}

let state = {
  paused: false,
  autoStart: false,
  tip: 'On Air — Screen Time'
};

let hwnd = null;
let hIcon = null;

function showContextMenu() {
  const menu = CreatePopupMenu();
  if (!menu) return;

  AppendMenuW(menu, MF_STRING, ID_OPEN, toUtf16Ptr('Open Program Guide'));
  AppendMenuW(menu, MF_SEPARATOR, 0, null);
  AppendMenuW(
    menu,
    MF_STRING | (state.paused ? MF_CHECKED : MF_UNCHECKED),
    ID_TOGGLE_PAUSE,
    toUtf16Ptr(state.paused ? 'Resume Tracking' : 'Pause Tracking')
  );
  AppendMenuW(
    menu,
    MF_STRING | (state.autoStart ? MF_CHECKED : MF_UNCHECKED),
    ID_TOGGLE_AUTOSTART,
    toUtf16Ptr('Start at Login')
  );
  AppendMenuW(menu, MF_SEPARATOR, 0, null);
  AppendMenuW(menu, MF_STRING, ID_QUIT, toUtf16Ptr('Quit On Air'));

  const pt = { x: 0, y: 0 };
  GetCursorPos(pt);
  SetForegroundWindow(hwnd);
  const cmd = TrackPopupMenu(menu, TPM_RIGHTALIGN | TPM_BOTTOMALIGN | TPM_RETURNCMD | TPM_NONOTIFY, pt.x, pt.y, 0, hwnd, null);
  DestroyMenu(menu);

  if (cmd === ID_OPEN) parentPort.postMessage({ type: 'open' });
  else if (cmd === ID_TOGGLE_PAUSE) parentPort.postMessage({ type: 'toggle-pause' });
  else if (cmd === ID_TOGGLE_AUTOSTART) parentPort.postMessage({ type: 'toggle-autostart' });
  else if (cmd === ID_QUIT) parentPort.postMessage({ type: 'quit' });
}

function buildNid(tipText) {
  return {
    cbSize: koffi.sizeof(NOTIFYICONDATAW),
    hWnd: hwnd,
    uID: 1,
    uFlags: NIF_MESSAGE | NIF_ICON | NIF_TIP,
    uCallbackMessage: WM_TRAYICON,
    hIcon: hIcon,
    szTip: toUtf16Array(tipText.slice(0, 120), 128),
    dwState: 0,
    dwStateMask: 0,
    szInfo: new Array(256).fill(0),
    uVersion: 0,
    szInfoTitle: new Array(64).fill(0),
    dwInfoFlags: 0,
    guidItem: new Array(16).fill(0),
    hBalloonIcon: null
  };
}

const wndProc = koffi.register((hWnd, msg, wParam, lParam) => {
  if (msg === WM_TRAYICON) {
    const event = Number(lParam & 0xffffn ? lParam & 0xffff : lParam) & 0xffff;
    if (event === WM_LBUTTONUP || event === WM_LBUTTONDBLCLK) {
      parentPort.postMessage({ type: 'open' });
    } else if (event === WM_RBUTTONUP) {
      showContextMenu();
    }
    return 0;
  }
  if (msg === WM_DESTROY) {
    PostQuitMessage(0);
    return 0;
  }
  return DefWindowProcW(hWnd, msg, wParam, lParam);
}, koffi.pointer(WndProcProto));

const hInstance = GetModuleHandleW(null);
const className = toUtf16Ptr('OnAirScreenTimeTrayClass');

const wc = {
  cbSize: koffi.sizeof(WNDCLASSEXW),
  style: 0,
  lpfnWndProc: wndProc,
  cbClsExtra: 0,
  cbWndExtra: 0,
  hInstance,
  hIcon: null,
  hCursor: null,
  hbrBackground: null,
  lpszMenuName: null,
  lpszClassName: className,
  hIconSm: null
};

RegisterClassExW(wc);
hwnd = CreateWindowExW(0, className, toUtf16Ptr('OnAirTray'), 0, 0, 0, 0, 0, null, null, hInstance, null);

hIcon = LoadImageW(null, toUtf16Ptr(workerData.iconPath), IMAGE_ICON, 32, 32, LR_LOADFROMFILE | LR_DEFAULTSIZE);
Shell_NotifyIconW(NIM_ADD, buildNid(state.tip));

parentPort.on('message', (msg) => {
  if (msg.type === 'update') {
    if (typeof msg.paused === 'boolean') state.paused = msg.paused;
    if (typeof msg.autoStart === 'boolean') state.autoStart = msg.autoStart;
    if (msg.tip) {
      state.tip = msg.tip;
      if (hwnd) Shell_NotifyIconW(NIM_MODIFY, buildNid(state.tip));
    }
  } else if (msg.type === 'shutdown') {
    if (hwnd) {
      Shell_NotifyIconW(NIM_DELETE, buildNid(state.tip));
      PostMessageW(hwnd, WM_DESTROY, 0, 0);
    }
  }
});

const msgStruct = {
  hwnd: null,
  message: 0,
  wParam: 0,
  lParam: 0,
  time: 0,
  pt: { x: 0, y: 0 }
};

while (GetMessageW(msgStruct, null, 0, 0) > 0) {
  TranslateMessage(msgStruct);
  DispatchMessageW(msgStruct);
}

if (hIcon) DestroyIcon(hIcon);
if (hwnd) DestroyWindow(hwnd);
process.exit(0);
