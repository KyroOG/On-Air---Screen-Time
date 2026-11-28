#ifndef SourceDir
  #define SourceDir "..\dist\stage"
#endif
#ifndef OutDir
  #define OutDir "..\dist"
#endif
#define AppName "On Air Screen Time"
#define AppVersion "1.0.0"

[Setup]
AppId={{6F1C2B7E-3A54-4E0B-9D6A-0A1B2C3D4E5F}
AppName={#AppName}
AppVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\OnAirScreenTime
DefaultGroupName={#AppName}
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutDir}
OutputBaseFilename=OnAir-ScreenTime-Setup-v{#AppVersion}
SetupIconFile=..\assets\tray.ico
UninstallDisplayIcon={app}\OnAir.exe
Compression=lzma2/max
SolidCompression=yes
DisableProgramGroupPage=yes
WizardStyle=modern

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked
Name: "autostart"; Description: "Start automatically at Windows login (tray only)"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\OnAir.exe"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\OnAir.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "OnAirScreenTime"; ValueData: """{app}\OnAir.exe"" --minimized"; Tasks: autostart; Flags: uninsdeletevalue

[Run]
Filename: "{app}\OnAir.exe"; Description: "Launch {#AppName}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: files; Name: "{app}\launch-hidden.vbs"

[Code]
procedure StopRunningApp();
var
  rc: Integer;
  ps: String;
begin
  ps := '-NoProfile -WindowStyle Hidden -Command "Get-Process node -ErrorAction SilentlyContinue | ' +
        'Where-Object { $_.Path -like ''' + ExpandConstant('{app}') + '\runtime\*'' } | Stop-Process -Force"';
  Exec('powershell.exe', ps, '', SW_HIDE, ewWaitUntilTerminated, rc);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopRunningApp();
  Result := '';
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  rc: Integer;
begin
  if CurUninstallStep = usUninstall then begin
    StopRunningApp();
    Exec('reg.exe', 'delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v OnAirScreenTime /f', '', SW_HIDE, ewWaitUntilTerminated, rc);
  end;
end;
