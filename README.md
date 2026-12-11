# ORBIT Server

ORBIT is a Windows-first computer-management and reservation system for libraries, schools, and public-access computer labs.

## Current development build

The supported runtime is **Node.js only**. ORBIT uses Node's built-in SQLite module, so this MVP does not need MariaDB, a separate database server, or npm packages.

The first functional milestone includes:

- First-run administrator setup and sign-in.
- Password hashing and administrator sessions.
- SQLite database created automatically in `runtimes/node/data/orbit.sqlite`.
- Computer records and status management.
- User directory records.
- Reservation creation and status management.
- Manual session start/end tracking.
- Administrator activity log.
- Responsive web administration dashboard.

## Requirements

- Windows 10 or newer.
- Node.js 22.13 or newer (Node.js 26 is supported).
- No separate database installation is required.

## Start ORBIT

1. Extract the repository.
2. Double-click `scripts\run-orbit.cmd`.
3. Keep the terminal window open.
4. Open [http://127.0.0.1:3000](http://127.0.0.1:3000).
5. On first launch, create an administrator account with a password of at least 12 characters.

Health check: [http://127.0.0.1:3000/health](http://127.0.0.1:3000/health).

## Configuration

- `ORBIT_HOST` — bind address; defaults to `127.0.0.1` (local computer only).
- `ORBIT_PORT` — HTTP port; defaults to `3000`.
- `ORBIT_DATA_DIR` — optional SQLite data directory; defaults to `runtimes/node/data`.

Keep the default localhost binding. This development build uses local HTTP and is not ready to be exposed directly to the public internet.

## Development status

This is an early functional MVP, not a finished production computer-management platform. It does not yet include Windows client software, automatic client heartbeats, end-user authentication, remote workstation controls, enforced time limits, notifications, high availability, or a production Windows service installer. Those are later milestones.

Legacy Perl source is retained separately as reference material. The new Node.js application is an independent implementation and is not yet feature-compatible with the legacy application.
