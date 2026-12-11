$ErrorActionPreference = "Stop"

$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) {
    throw "Node.js 22 or newer is required."
}
$versionText = (& $node.Source --version).Trim()
if ($versionText -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 22) {
    throw "Node.js 22 or newer is required. Found $versionText."
}

$root = Split-Path -Parent $PSScriptRoot
$entry = Join-Path $root "runtimes\node\src\server.js"
if (-not (Test-Path -LiteralPath $entry)) {
    throw "ORBIT Server files were not found."
}

$pfxPath = Read-Host "Full path to data\tls\orbit-server.pfx"
if (-not (Test-Path -LiteralPath $pfxPath -PathType Leaf)) {
    throw "The PFX certificate file was not found."
}
$password = Read-Host "PFX password" -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
try {
    $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    $env:ORBIT_HOST = "0.0.0.0"
    $env:ORBIT_PORT = "3000"
    $env:ORBIT_TLS_PFX_FILE = (Resolve-Path -LiteralPath $pfxPath).Path
    $env:ORBIT_TLS_PFX_PASSWORD = $plainPassword
    Write-Host "Starting ORBIT Server with HTTPS on port 3000."
    Write-Host "Use the certificate DNS name in the client ORBIT_SERVER_URL."
    & $node.Source $entry
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $env:ORBIT_TLS_PFX_PASSWORD = $null
    $env:ORBIT_TLS_PFX_FILE = $null
    $env:ORBIT_HOST = $null
    $env:ORBIT_PORT = $null
}
