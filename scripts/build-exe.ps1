$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $Root "dist"
$StageDir = Join-Path $DistDir "stage"
$RuntimeDir = Join-Path $StageDir "runtime"
$PayloadZip = Join-Path $DistDir "payload.zip"
$OutExe = Join-Path $DistDir "OnAir-ScreenTime-v1.0.0-win-x64.exe"
$Csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$IcoPath = Join-Path $Root "assets\tray.ico"

if (Test-Path $DistDir) { Remove-Item $DistDir -Recurse -Force }
New-Item -ItemType Directory -Path $RuntimeDir -Force | Out-Null

# 1. Compile OnAir.exe (GUI subsystem launcher with no console window)
$LauncherCs = Join-Path $DistDir "OnAirLauncher.cs"
@'
using System;
using System.Diagnostics;
using System.IO;

class OnAirLauncher {
    [STAThread]
    static void Main(string[] args) {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string nodeExe = Path.Combine(baseDir, "runtime", "node.exe");
        string entry = Path.Combine(baseDir, "src", "index.js");
        string extraArgs = args.Length > 0 ? " " + string.Join(" ", args) : "";

        var psi = new ProcessStartInfo {
            FileName = nodeExe,
            Arguments = "\"" + entry + "\"" + extraArgs,
            WorkingDirectory = baseDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden
        };
        Process.Start(psi);
    }
}
'@ | Set-Content -Path $LauncherCs -Encoding UTF8

$OnAirExe = Join-Path $StageDir "OnAir.exe"
& $Csc /nologo /target:winexe /optimize+ /win32icon:"$IcoPath" /out:"$OnAirExe" "$LauncherCs"
if ($LASTEXITCODE -ne 0) { throw "Failed to compile OnAir.exe" }

# 2. Stage runtime and app files
Copy-Item (Get-Command node).Source -Destination (Join-Path $RuntimeDir "node.exe")
Copy-Item (Join-Path $Root "package.json") -Destination $StageDir
Copy-Item (Join-Path $Root "src") -Destination (Join-Path $StageDir "src") -Recurse
Copy-Item (Join-Path $Root "ui") -Destination (Join-Path $StageDir "ui") -Recurse
Copy-Item (Join-Path $Root "assets") -Destination (Join-Path $StageDir "assets") -Recurse
Copy-Item (Join-Path $Root "node_modules") -Destination (Join-Path $StageDir "node_modules") -Recurse

# Prune non-win32-x64 koffi prebuilds and test-smoke.js to keep bundle lean
Remove-Item (Join-Path $StageDir "src\test-smoke.js") -Force -ErrorAction SilentlyContinue
$KoffiBuild = Join-Path $StageDir "node_modules\koffi\build\koffi"
if (Test-Path $KoffiBuild) {
    Get-ChildItem $KoffiBuild -Directory | Where-Object { $_.Name -ne "win32_x64" } | Remove-Item -Recurse -Force
}

# 3. Compress payload.zip
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($StageDir, $PayloadZip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

# 4. Compile self-extracting single-file .exe
$SfxCs = Join-Path $DistDir "OnAirSfx.cs"
@'
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;

class OnAirSfx {
    private const string VersionTag = "v1.0.0";

    [STAThread]
    static void Main(string[] args) {
        string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string appDir = Path.Combine(localAppData, "OnAirScreenTime", "app");
        string markerFile = Path.Combine(appDir, ".version");
        string launcherExe = Path.Combine(appDir, "OnAir.exe");

        bool needsExtract = !File.Exists(launcherExe) || !File.Exists(markerFile) || File.ReadAllText(markerFile).Trim() != VersionTag;

        if (needsExtract) {
            if (Directory.Exists(appDir)) {
                try { Directory.Delete(appDir, true); } catch { }
            }
            Directory.CreateDirectory(appDir);

            string tempZip = Path.Combine(Path.GetTempPath(), "onair-payload-" + Guid.NewGuid().ToString("N") + ".zip");
            try {
                using (Stream res = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
                using (FileStream fs = File.Create(tempZip)) {
                    res.CopyTo(fs);
                }
                ZipFile.ExtractToDirectory(tempZip, appDir);
                File.WriteAllText(markerFile, VersionTag);
            } finally {
                if (File.Exists(tempZip)) {
                    try { File.Delete(tempZip); } catch { }
                }
            }
        }

        string extraArgs = args.Length > 0 ? string.Join(" ", args) : "";
        var psi = new ProcessStartInfo {
            FileName = launcherExe,
            Arguments = extraArgs,
            WorkingDirectory = appDir,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        Process.Start(psi);
    }
}
'@ | Set-Content -Path $SfxCs -Encoding UTF8

& $Csc /nologo /target:winexe /optimize+ /win32icon:"$IcoPath" /r:System.IO.Compression.FileSystem.dll /resource:"$PayloadZip,payload.zip" /out:"$OutExe" "$SfxCs"
if ($LASTEXITCODE -ne 0) { throw "Failed to compile $OutExe" }

$sizeMB = [math]::Round((Get-Item $OutExe).Length / 1MB, 1)
Write-Host "Built $OutExe ($sizeMB MB)"
