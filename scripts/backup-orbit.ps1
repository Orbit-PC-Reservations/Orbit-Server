param(
    [string]$Destination
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$runtimeRoot = Join-Path $repoRoot "runtimes\node"
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { throw "Node.js 22.13 or newer is required." }

$versionText = (& $node.Source --version).Trim()
try { $version = [version]$versionText.TrimStart("v") }
catch { throw "Could not determine Node.js version: $versionText" }
if ($version -lt [version]"22.13.0") { throw "Node.js 22.13 or newer is required. Found $versionText." }

if ([string]::IsNullOrWhiteSpace($env:ORBIT_DATA_DIR)) {
    $env:ORBIT_DATA_DIR = Join-Path $runtimeRoot "data"
}
if ([string]::IsNullOrWhiteSpace($Destination)) {
    $backupDirectory = Join-Path $env:ORBIT_DATA_DIR "backups"
    New-Item -ItemType Directory -Force -Path $backupDirectory | Out-Null
    $Destination = Join-Path $backupDirectory ("orbit-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".sqlite")
}

$backupScript = Join-Path $runtimeRoot "src\backup.js"
if (-not (Test-Path -LiteralPath $backupScript)) { throw "Backup utility not found: $backupScript" }

& $node.Source $backupScript backup $Destination
if ($LASTEXITCODE -ne 0) { throw "ORBIT backup failed with exit code $LASTEXITCODE." }
Write-Host "Verified ORBIT database backup: $Destination"
