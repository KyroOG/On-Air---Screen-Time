$ErrorActionPreference = 'Stop'

$Root     = Split-Path -Parent $PSScriptRoot
$DistDir  = Join-Path $Root "dist"
$StageDir = Join-Path $DistDir "stage"
$Csc      = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$IcoPath  = Join-Path $Root "assets\tray.ico"

# 0. Make sure the tray icon exists and Inno Setup is available
if (-not (Test-Path $IcoPath)) {
    node -e "require('./src/icon').ensureTrayIcon(require('path').join(__dirname,'assets','tray.ico'))"
}
$Iscc = @(
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $Iscc) {
    winget install --id JRSoftware.InnoSetup -e --silent --accept-source-agreements --accept-package-agreements
    $Iscc = @(
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $Iscc) { throw "Inno Setup not found. Install it from https://jrsoftware.org/isdl.php" }
}

# 1. Clean + stage
if (Test-Path $DistDir) { Remove-Item $DistDir -Recurse -Force }
New-Item -ItemType Directory -Path (Join-Path $StageDir "runtime") -Force | Out-Null

# 2. Hidden launcher (OnAir.exe)
$LauncherCs = Join-Path $DistDir "OnAirLauncher.cs"
@'
using System;
using System.Diagnostics;
using System.IO;

class OnAirLauncher {
    [STAThread]
    static void Main(string[] args) {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        var psi = new ProcessStartInfo {
            FileName = Path.Combine(baseDir, "runtime", "node.exe"),
            Arguments = "\"" + Path.Combine(baseDir, "src", "index.js") + "\"" + (args.Length > 0 ? " " + string.Join(" ", args) : ""),
            WorkingDirectory = baseDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden
        };
        Process.Start(psi);
    }
}
'@ | Set-Content -Path $LauncherCs -Encoding UTF8
& $Csc /nologo /target:winexe /optimize+ /win32icon:"$IcoPath" /out:"$(Join-Path $StageDir 'OnAir.exe')" "$LauncherCs"
if ($LASTEXITCODE -ne 0) { throw "Failed to compile OnAir.exe" }

# 3. App files
Copy-Item (Get-Command node).Source (Join-Path $StageDir "runtime\node.exe")
Copy-Item (Join-Path $Root "package.json") $StageDir
foreach ($d in "src","ui","assets","node_modules") {
    Copy-Item (Join-Path $Root $d) (Join-Path $StageDir $d) -Recurse
}
Remove-Item (Join-Path $StageDir "src\test-smoke.js") -Force -ErrorAction SilentlyContinue
$KoffiBuild = Join-Path $StageDir "node_modules\koffi\build\koffi"
if (Test-Path $KoffiBuild) {
    Get-ChildItem $KoffiBuild -Directory | Where-Object { $_.Name -ne "win32_x64" } | Remove-Item -Recurse -Force
}

# 4. Build installer
& $Iscc "/DSourceDir=$StageDir" "/DOutDir=$DistDir" (Join-Path $Root "installer\OnAir.iss")
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed" }

$out = Get-ChildItem $DistDir -Filter "OnAir-ScreenTime-Setup-*.exe" | Select-Object -First 1
Write-Host ("Built {0} ({1} MB)" -f $out.FullName, [math]::Round($out.Length/1MB,1))
