# On Air — Windows 11 Screen Time Guide

A lightweight Windows 11 screen time tracker styled as a daily television program guide. Apps and websites are channels, focused stretches are airings, and your top channel of the day gets the cover story.

## Stack

- **Runtime:** Node.js (CommonJS)
- **Win32 & Core Audio FFI:** `koffi` (foreground window/title/process, `GetLastInputInfo`, fullscreen monitor rect check, `IAudioMeterInformation::GetPeakValue`, and native Win32 `Shell_NotifyIconW` system tray on a dedicated worker thread)
- **Storage:** Local SQLite via `better-sqlite3` (`%LOCALAPPDATA%\OnAirScreenTime\screentime.db`)
- **UI:** Local HTTP server (`127.0.0.1`) opened in a chromeless Microsoft Edge `--app` window (uses Windows 11's built-in Edge runtime, zero Electron overhead)

## Setup & Run

```powershell
git clone <your-repo-url>
cd ScreenTimeTracker
npm install
npm start
```

- Closing the window leaves the tracker running in the Windows system tray.
- Left-click the tray icon to reopen the Program Guide; right-click for **Open Program Guide**, **Pause Tracking**, **Start at Login**, or **Quit On Air**.
- To launch directly into the system tray without opening the window:

```powershell
npm run tray
```

## Enable Auto-Start at Windows Login

1. **From the app or tray:** Click **Login: Off** in the top-right masthead (or right-click the tray icon -> **Start at Login**).
2. This creates `launch-hidden.vbs` in the project folder and registers `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\OnAirScreenTime` to start `node src/index.js --minimized` silently at login with no console window.
3. Click **Login: On** again at any time to remove the registry entry.

## Tests

```powershell
npm test
```
