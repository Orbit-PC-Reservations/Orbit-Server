# Dual-runtime architecture

## Goal

Provide two independently runnable ORBIT server implementations—one for Node.js and one for Java—without requiring both runtimes to be installed on the same host. An operator chooses which implementation to run. Both implementations must expose the same HTTP API and persist the same domain data.

## Current repository baseline

The existing application is a Perl/Catalyst service. Its dependency manifests, application bootstrap, database model, and API controllers are Perl-based. The database layer uses MySQL-compatible connectivity. Java and Node.js cannot execute this Perl application directly; supporting them means implementing compatible services in those languages.

The Perl application remains the behavior reference during migration. Do not remove it until the replacement implementations have passed compatibility and migration tests.

## Runtime layout

- `runtimes/node`: Node.js implementation.
- `runtimes/java`: Java implementation.
- `runtime-contract/openapi.yaml`: language-neutral HTTP contract.
- `docs`: architecture and migration notes.

## Compatibility rules

1. Define every public endpoint in the OpenAPI contract before implementing it in either runtime.
2. Keep request fields, response fields, status codes, authentication rules, and error formats consistent.
3. Use the same database engine and schema during the first migration phase to avoid introducing data conversion at the same time as the language rewrite.
4. Add shared contract tests that run against both implementations.
5. Do not claim feature parity until authentication, client registration/heartbeat, reservations, sessions, administration, settings, and scheduled jobs have equivalent tests.
6. Keep secrets out of source control. Read runtime configuration from environment variables or a protected configuration file.

## First milestone

Both starters expose `GET /health` with the same response shape and configurable host/port. This proves the two processes can start independently; it is not yet a replacement for the Perl service.

## Migration phases

1. Runtime bootstraps and health checks.
2. Database connection and schema/version checks.
3. Authentication and session handling.
4. Client registration, status/heartbeat, and administrative actions.
5. Reservations, time accounting, and user workflows.
6. Reporting, scheduled jobs, printing integrations, and remaining endpoints.
7. Shared compatibility suite and Windows service installers.

## Windows notes

The starter scripts are convenience launchers, not Windows service installers. Production packaging should later add a service wrapper, secure configuration storage, log rotation, firewall guidance, and a supported upgrade/rollback process.
