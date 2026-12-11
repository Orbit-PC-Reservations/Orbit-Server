# ORBIT Node.js architecture

## Runtime

ORBIT's active implementation is Node.js. It uses the built-in HTTP server, cryptography APIs, and SQLite module. No separate database server or npm dependency is required for the current MVP.

## Data

SQLite database location defaults to `runtimes/node/data/orbit.sqlite`. Set `ORBIT_DATA_DIR` to place the database in a different directory. The schema is initialized automatically when the server starts.

The first schema includes administrator accounts and sessions, user directory records, computers, reservations, computer sessions, and an administrator audit log.

## Security baseline

- The server binds to `127.0.0.1` by default.
- Initial administrator creation is restricted to a local connection and is available only before an administrator exists.
- Administrator passwords are stored as salted scrypt hashes.
- Browser administrator sessions use random tokens stored as SHA-256 hashes in the database.
- Session cookies are HttpOnly and SameSite=Strict.
- Mutating authenticated API requests require a per-session CSRF token.
- Do not expose this development server directly to the public internet. Remote access requires a reviewed HTTPS deployment, firewall rules, secure configuration, and operational hardening.

## API conventions

The current API is implemented in `runtimes/node/src/server.js`. The contract file is maintained in `runtime-contract/openapi.yaml`. Keep validation, response codes, and authorization consistent as endpoints are added.

## Milestones

1. **Local admin MVP:** setup, sign-in, dashboard, SQLite, computers, users, reservations, manual sessions, audit history.
2. **Client agent:** authenticated workstation registration, heartbeats, health state, and secure enrollment.
3. **End-user workflows:** user authentication, reservation check-in, session time limits, and automatic session expiry.
4. **Operations:** reporting, configuration, backups, migration tools, logging, and upgrade support.
5. **Windows deployment:** installer, service lifecycle, firewall guidance, backup/restore, and signed release packaging.
6. **Compatibility:** review original application behavior and implement/test any required Libki-compatible endpoints before claiming feature parity.

## Current limitations

This is an early MVP. It does not yet install a Windows client, automatically discover computers, enforce reservation conflicts or session limits, provide end-user authentication, remotely control workstations, or provide production service packaging.
