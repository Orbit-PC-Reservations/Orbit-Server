param(
    [Parameter(Mandatory = $true)]
    [string]$BackupPath
)

$ErrorActionPreference = "Stop"
$backup = (Resolve-Path -LiteralPath $BackupPath).Path
$repoRoot = Split-Path -Parent $PSScriptRoot
$runtimeRoot = Join-Path $repoRoot "runtimes\node"
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { throw "Node.js 22.13 or newer is required." }

$versionText = (& $node.Source --version).Trim()
try { $version = [version]$versionText.TrimStart("v") }
catch { throw "Could not determine Node.js version: $versionText" }
if ($version -lt [version]"22.13.0") { throw "Node.js 22.13 or newer is required. Found $versionText." }

$backupScript = Join-Path $runtimeRoot "src\backup.js"
if (-not (Test-Path -LiteralPath $backupScript)) { throw "Database utility not found: $backupScript" }
& $node.Source $backupScript verify $backup
if ($LASTEXITCODE -ne 0) { throw "The selected backup failed its SQLite integrity check." }

try {
    $running = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop |
        Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf("runtimes\node\src\server.js", [StringComparison]::OrdinalIgnoreCase) -ge 0 }
} catch {
    throw "Could not confirm whether the ORBIT server is stopped. Run this script from an elevated PowerShell window or stop the server and retry."
}
if ($running) {
    throw "Stop the ORBIT server before restoring a database. No files were changed."
}

if ([string]::IsNullOrWhiteSpace($env:ORBIT_DATA_DIR)) {
    $env:ORBIT_DATA_DIR = Join-Path $runtimeRoot "data"
}
$dataDirectory = $env:ORBIT_DATA_DIR
New-Item -ItemType Directory -Force -Path $dataDirectory | Out-Null
$liveDatabase = Join-Path $dataDirectory "orbit.sqlite"
$backupDirectory = Join-Path $dataDirectory "backups"
New-Item -ItemType Directory -Force -Path $backupDirectory | Out-Null

$confirmation = Read-Host "Restoring replaces the live ORBIT database. Type RESTORE ORBIT DATABASE to continue"
if ($confirmation -cne "RESTORE ORBIT DATABASE") {
    Write-Host "Restore cancelled. No files were changed."
    exit 1
}

if (Test-Path -LiteralPath $liveDatabase) {
    $safetyCopy = Join-Path $backupDirectory ("pre-restore-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".sqlite")
    & $node.Source $backupScript backup $safetyCopy
    if ($LASTEXITCODE -ne 0) { throw "Could not create a safety backup. Restore was stopped." }
}

foreach ($suffix in @("-wal", "-shm")) {
    $sidecar = $liveDatabase + $suffix
    if (Test-Path -LiteralPath $sidecar) { Remove-Item -LiteralPath $sidecar -Force }
}
Copy-Item -LiteralPath $backup -Destination $liveDatabase -Force
& $node.Source $backupScript verify $liveDatabase
if ($LASTEXITCODE -ne 0) { throw "Restored database failed verification. Keep the pre-restore backup for recovery." }

Write-Host "ORBIT database restored and verified: $liveDatabase"
Write-Host "Start the server again using scripts\run-orbit.cmd or scripts\run-orbit-network.ps1."
