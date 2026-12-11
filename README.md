# ORBIT Server

ORBIT is a computer-reservation and public-access computer management server, being developed for Windows-first deployments.

The project is being prepared to support two interchangeable server runtimes:

- **Node.js** — `runtimes/node`
- **Java** — `runtimes/java`

Both runtimes will implement the same HTTP API contract and use the same database model. The existing Perl/Libki application is retained during the transition as the behavioral reference; the new runtime starters are not yet feature-complete replacements.

## Development status

The Node.js and Java starters currently expose a small health endpoint at `GET /health`. Authentication, reservations, client management, session handling, database access, and full Libki API compatibility are future implementation work.

## Run a starter on Windows

Requirements:
- Node.js 22 or newer for the Node.js runtime.
- JDK 21 and Maven for the Java runtime.

From the repository root, run one of:

```bat
scripts\run-node.cmd
```

or

```bat
scripts\run-java.cmd
```

The default address is `http://127.0.0.1:3000/health`. Set `ORBIT_HOST` and `ORBIT_PORT` to override the bind address and port.

## Architecture

See [docs/dual-runtime.md](docs/dual-runtime.md) for the runtime strategy and migration plan. The shared API contract starts at [runtime-contract/openapi.yaml](runtime-contract/openapi.yaml).

## Important

Do not use this development starter as a production computer-management server yet. It does not currently implement the original application's security, database, reservation, or client-management features.
