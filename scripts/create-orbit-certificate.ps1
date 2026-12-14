param(
    [string]$DnsName = $env:COMPUTERNAME
)

$ErrorActionPreference = "Stop"
if ([string]::IsNullOrWhiteSpace($DnsName)) {
    throw "Provide the server computer name as -DnsName."
}

$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root "data\tls"
New-Item -ItemType Directory -Force -Path $target | Out-Null

$pfxPath = Join-Path $target "orbit-server.pfx"
$cerPath = Join-Path $target "orbit-server.cer"

$password = Read-Host "Create a strong password for the PFX private key" -AsSecureString
if ($password.Length -lt 12) {
    throw "Use a PFX password with at least 12 characters. Re-run the script."
}

$certificate = New-SelfSignedCertificate -DnsName @($DnsName, "localhost") -CertStoreLocation "Cert:\CurrentUser\My" -FriendlyName "ORBIT Server HTTPS" -KeyAlgorithm RSA -KeyLength 2048 -KeyExportPolicy Exportable -NotAfter (Get-Date).AddYears(2) -Type SSLServerAuthentication



Export-PfxCertificate -Cert $certificate -FilePath $pfxPath -Password $password -Force | Out-Null
Export-Certificate -Cert $certificate -FilePath $cerPath -Force | Out-Null
Import-Certificate -FilePath $cerPath -CertStoreLocation "Cert:\CurrentUser\Root" | Out-Null

Write-Host ""
Write-Host "ORBIT TLS certificate created."
Write-Host "Server certificate: $cerPath"
Write-Host "Private-key bundle: $pfxPath"
Write-Host "Certificate DNS name: $DnsName"
Write-Host "Keep the PFX file and its password private. Copy only the CER file to client PCs."
