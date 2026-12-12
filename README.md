# ORBIT Server

ORBIT is a Windows-first computer-management and reservation system for libraries, schools, and public-access computer labs.

## Requirements

- Windows 10 or newer
- Node.js 22.13 or newer (Node.js 26 is supported)
- No separate database installation; ORBIT uses Node's built-in SQLite module

## Local-only setup

For the easiest first installation on Windows, extract the repository and double-click `scripts\\setup-orbit.cmd`. It checks the Node.js version, verifies the server files and local port, creates the data folder, and starts ORBIT on this PC. Keep the terminal window open and visit `http://127.0.0.1:3000` to create the first administrator account. If Node.js is missing or too old, install Node.js 22.13 or newer from [nodejs.org](https://nodejs.org/) and run setup again.

1. Extract the repository.
2. Double-click scripts\run-orbit.cmd.
3. Keep the terminal window open.
4. Open http://127.0.0.1:3000.
5. On first launch, create the administrator account with a password of at least 12 characters.

The SQLite database is created automatically at runtimes/node/data/orbit.sqlite. The default server binds to 127.0.0.1, so only the server PC can connect.

## LAN setup with HTTPS

Remote workstations must use HTTPS. ORBIT refuses to bind to a non-loopback address without TLS.

### 1. Create a server certificate

Open PowerShell in the repository folder and run:

~~~powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\create-orbit-certificate.ps1 -DnsName YOUR-SERVER-NAME
~~~

Replace YOUR-SERVER-NAME with the Windows computer name that client PCs will use to reach the server. The script creates:

- data\tls\orbit-server.pfx — private key bundle; keep it secret.
- data\tls\orbit-server.cer — public certificate; this is the only file to copy to client PCs.

The script asks for a strong PFX password and trusts the public certificate for the current Windows user on the server PC. The certificate includes both the server DNS name and localhost. Keep the PFX and password private. On the server PC, open https://localhost:3000 to create the first administrator (the setup endpoint accepts only local connections).

### 2. Start the HTTPS server

Run:

~~~powershell
.\scripts\run-orbit-network.ps1
~~~

Enter the PFX file path and password when prompted. ORBIT starts HTTPS on port 3000 and listens on the network interfaces.

### 3. Trust the certificate on each workstation

Copy only orbit-server.cer to each Windows workstation using a trusted method. In an elevated PowerShell window on each workstation, run:

~~~powershell
Import-Certificate -FilePath "C:\path\to\orbit-server.cer" -CertStoreLocation Cert:\LocalMachine\Root
~~~

This trusts the certificate for that PC. Only install certificates you generated and control.

### 4. Configure the Windows Client

In the client repository's .env, set:

~~~ini
ORBIT_SERVER_URL=https://YOUR-SERVER-NAME:3000
~~~

The name in the URL must match the certificate DNS name. Allow inbound TCP port 3000 on the server's Windows Firewall for the private network profile only. Do not expose ORBIT directly to the public internet.

## Configuration

- ORBIT_HOST — bind address; defaults to 127.0.0.1.
- ORBIT_PORT — port; defaults to 3000.
- ORBIT_DATA_DIR — SQLite data directory; defaults to runtimes/node/data.
- ORBIT_TLS_KEY_FILE and ORBIT_TLS_CERT_FILE — PEM private key and certificate (set both).
- ORBIT_TLS_PFX_FILE and ORBIT_TLS_PFX_PASSWORD — password-protected PFX alternative (set both).

Choose either PEM files or a PFX file, not both. Protect the private key/PFX and its password. Never send pairing codes, device tokens, or user passwords over plain HTTP.

## Database backup and restore

Create a consistent SQLite backup while ORBIT is running:

~~~powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\backup-orbit.ps1
~~~

By default, the verified backup is saved under runtimes\node\data\backups with a timestamped filename. You can also choose a destination:

~~~powershell
.\scripts\backup-orbit.ps1 -Destination "D:\ORBIT-Backups\orbit-before-update.sqlite"
~~~

The backup utility uses SQLite's online backup operation and runs PRAGMA integrity_check against the resulting file. Copy backups to a separate, access-controlled drive or backup location; a backup stored only on the server's own disk does not protect against disk failure.

To restore a backup, first stop the ORBIT server and then run:

~~~powershell
.\scripts\restore-orbit.ps1 -BackupPath "D:\ORBIT-Backups\orbit-before-update.sqlite"
~~~

Restore verifies the selected file, refuses to continue while it detects the server process, creates a safety backup of the current database, and requires you to type RESTORE ORBIT DATABASE before replacing the live database. Start ORBIT again after the script reports success. Never restore over a running database.

## Current capabilities

- First-run administrator setup, sign-in, and protected dashboard.
- SQLite persistence and activity log.
- Computer inventory, locations, rooms, and workstation pairing status.
- User directory, password setup, suspension, quotas, and session-duration policies.
- Reservations, waitlists, automatic promotion, check-in, and no-show tracking.
- One-time device pairing codes, hashed device tokens, heartbeats, and device revocation.
- ORBIT user authentication from a paired workstation.
- Reservation-bound workstation session start/end and server-checked expiry.
- Public guest-pass booking foundation.
- Reservation, session, and activity CSV exports from the administrator dashboard.
- Verified database backup and guarded restore scripts.
- Automated integration tests.

## Development status

ORBIT is an active development project, not yet a fully production-ready public-computer platform. The Windows client has a local sign-in screen, session countdown, DPAPI credential storage, optional fullscreen browser launch, and current-user logon task. Windows Assigned Access must be configured separately for a real kiosk boundary. A full Windows service/installer, comprehensive reporting, notifications, remote management, and broader deployment hardening remain future work.

Legacy Perl source is retained separately as reference material. The new Node.js application is an independent implementation and is not yet feature-compatible with the legacy application.

## Security

- Administrator and user passwords are hashed with scrypt.
- Pairing codes and device/user session tokens are stored as hashes.
- Pairing codes are single-use and expire after 10 minutes.
- Workstation tokens can be revoked; revocation ends active workstation sessions.
- Remote server binding requires HTTPS.
- The local-only HTTP setup is for development on the server PC, not network use.
