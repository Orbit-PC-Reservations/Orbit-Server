# ORBIT Server

ORBIT is a Windows-first computer-management and reservation system for libraries, schools, and public-access computer labs.

## Current development build

The supported runtime is **Node.js only**. ORBIT uses Node's built-in SQLite module, so this MVP does not need MariaDB, a separate database server, or npm packages.

The first functional milestone includes:

- First-run administrator setup and sign-in.
- Password hashing and administrator sessions.
- SQLite database created automatically in `runtimes/node/data/orbit.sqlite`.
- Computer records and status management.
- User directory records with account suspension, daily booking quotas, and per-session time limits.
- Building/location and room/lab organization with computer assignment.
- Reservation creation, status management, waitlists, automatic promotion, check-in, and no-show tracking.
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

## Guest booking milestone

- Staff can create temporary guest passes in the protected administrator API.
- Passes expire after 1–168 hours and can allow 1–10 bookings.
- Guests use the public `/guest` page without an administrator login or permanent account.
- Guests can choose an online computer or request automatic assignment.
- The server checks pass expiry, booking limits, reservation windows, and computer conflicts.
- Staff can list and disable guest passes from the protected administrator API.

This is an early guest-booking foundation. Staff can check reservations in starting 15 minutes before the booking and until its end; no-shows can be marked 15 minutes after the end if the guest was not checked in. Public queues, room maps, quotas, reports, Windows client enforcement, and a staff-facing guest-pass screen remain planned work.
