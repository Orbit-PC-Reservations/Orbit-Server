$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "======================================"
Write-Host "          ORBIT SERVER SETUP"
Write-Host "======================================"
Write-Host ""

$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) {
    Write-Host "Node.js is not installed." -ForegroundColor Yellow
    Write-Host "Install Node.js 22.13 or newer from https://nodejs.org/"
    Write-Host "Then close this window, reopen setup, and try again."
    Read-Host "Press Enter to exit"
    exit 1
}

$versionText = (& $node.Source --version).Trim()
try { $version = [version]$versionText.TrimStart("v") }
catch { throw "Could not read Node.js version: $versionText" }
if ($version -lt [version]"22.13.0") {
    Write-Host "ORBIT needs Node.js 22.13 or newer. Found $versionText." -ForegroundColor Red
    Write-Host "Install the current Node.js LTS from https://nodejs.org/"
    Read-Host "Press Enter to exit"
    exit 1
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$entry = Join-Path $repoRoot "runtimes\node\src\server.js"
if (-not (Test-Path -LiteralPath $entry)) {
    throw "ORBIT server files are incomplete. Re-download the complete ORBIT Server repository."
}

$dataDirectory = Join-Path $repoRoot "runtimes\node\data"
New-Item -ItemType Directory -Force -Path $dataDirectory | Out-Null

$listener = $null
try {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 3000)
    $listener.Start()
    $listener.Stop()
} catch {
    if ($listener) { $listener.Stop() }
    Write-Host "Port 3000 is already in use. Stop the other application using it, then retry." -ForegroundColor Red
    Read-Host "Press Enter to exit"
    exit 1
}

Write-Host "Node.js: $versionText"
Write-Host "Database folder: $dataDirectory"
Write-Host ""
Write-Host "Starting ORBIT locally at http://127.0.0.1:3000"
Write-Host "Keep this window open while using ORBIT."
Write-Host "On first launch, create your administrator account in the browser."
Write-Host "This setup starts local-only mode. Network workstations require HTTPS setup."
Write-Host ""

Push-Location (Join-Path $repoRoot "runtimes\node")
try {
    & $node.Source $entry
    if ($LASTEXITCODE -ne 0) {
        Write-Host "ORBIT exited with code $LASTEXITCODE." -ForegroundColor Red
    }
} finally {
    Pop-Location
}

Write-Host ""
Read-Host "ORBIT has stopped. Press Enter to close"
