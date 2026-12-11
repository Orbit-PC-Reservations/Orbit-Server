# ORBIT Server

ORBIT is a Windows-first computer-reservation and public-access computer management server.

The project is being prepared to support two interchangeable server runtimes:

- **Node.js** — `runtimes/node`
- **Java** — `runtimes/java` (Java 8-compatible)

Both runtimes are intended to implement the same HTTP API contract and share the same data model. The existing Perl/Libki application is retained during the transition as the behavioral reference; the new runtime starters are not yet feature-complete replacements.

## Development status

The Node.js and Java starters currently expose a small health endpoint at `GET /health`. Authentication, reservations, client management, session handling, database access, and full Libki API compatibility are future implementation work.

## Requirements

- Node.js 22 or newer for the Node.js runtime.
- A JDK (Java Development Kit) for the Java runtime. The Java code is compatible with Java 8; a JDK is required to compile it.
- No separate database server or Maven installation is needed for these initial health-check starters.

## Run on Windows

From the repository root, either double-click `scripts\run-orbit.cmd` and choose a runtime, or run one directly:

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

These development starters are not production computer-management servers yet. They do not currently implement the original application's security, database, reservation, or client-management features.
