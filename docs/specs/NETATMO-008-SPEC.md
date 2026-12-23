# NETATMO-008 — Docker secrets for Netatmo credentials

Status: Approved

Approved by the user on 2026-12-23 with “approve”. The user then confirmed environment fallback when secret files are absent.

## Purpose and baseline

Allow the service to start with its Netatmo password, OAuth tokens, and OAuth client secret supplied as mounted Docker secret files. The approved [NETATMO-001 specification](NETATMO-001-SPEC.md#configuration-and-definitions) and [implementation plan](NETATMO-001-PLAN.md) establish the existing credential requirements and runtime boundaries. This specification adds a startup credential source to that baseline. The existing OAuth flow, web-session flow, mappings, and calibration behavior retain their contracts.

## Credential sources

At startup the service resolves these four keys independently:

| Key | Secret file | Requirement |
| --- | --- | --- |
| `ACCESS_TOKEN` | `/run/secrets/ACCESS_TOKEN` | Required, including dry-run |
| `REFRESH_TOKEN` | `/run/secrets/REFRESH_TOKEN` | Part of the optional OAuth refresh group |
| `CLIENT_SECRET` | `/run/secrets/CLIENT_SECRET` | Part of the optional OAuth refresh group |
| `NETATMO_PASSWORD` | `/run/secrets/NETATMO_PASSWORD` | Required, including dry-run |

- A readable, valid secret file takes precedence over the same environment key. An absent file permits fallback to that key's existing environment value. This applies when the secret directory itself is absent. Any other read failure or invalid file content fails startup even when the environment contains a usable value.
- Secret files contain UTF-8 text. Strip one terminal LF or CRLF to support newline-terminated files. Preserve all remaining whitespace in a valid credential. Reject invalid UTF-8, NUL bytes, remaining CR or LF characters, and empty or whitespace-only values. Environment values retain their existing handling.
- `NETATMO_USERNAME` and `CLIENT_ID` remain environment identifiers. Resolve the refresh group after source selection. `REFRESH_TOKEN`, `CLIENT_ID`, and `CLIENT_SECRET` must all be supplied to enable refresh, or all be absent for access-token-only mode. Mixing sources within the group is supported. Preserve the current incomplete-refresh failure and access-token-only warning.
- Credential files are read during startup. Updated mounts take effect when the service starts again. File contents stay in the existing in-memory credential flow and are never copied into process environment variables or persisted by the service. File failures report the affected credential key and a safe reason without including values or raw filesystem errors. Preserve existing outcomes for missing required credentials.

## Scope and operating instructions

The scope is the service's startup configuration and its operator documentation. Registry credentials, arbitrary file paths and `*_FILE` settings, deployment configuration in other repositories, secret provisioning, image publication, and live rollout are outside this change.

Update the operating guide and environment template with the supported keys, precedence, failure behavior, and OAuth refresh grouping. The guide will show a placeholder-only Swarm example that maps external secret names to the documented file targets and makes them readable by the image's existing non-root `node` user. It will describe updating the service to replace tasks when mounted secrets change. [Docker Swarm secrets documentation](https://docs.docker.com/engine/swarm/secrets/)

## Acceptance and regression

Review the implementation against these cases:

1. Environment-only startup uses the same values and required-field and refresh-group rules as before.
2. With the identifiers provided through the environment, mounted files supply all required sensitive values. A valid file wins over a conflicting environment value for each supported key, and an absent file falls back independently.
3. Empty, whitespace-only, malformed, or unreadable files fail before the scheduler starts. This applies to optional credentials as well. Diagnostics identify the key and failure without exposing the credential.
4. An access-token-only setup still works. A complete mixed-source refresh group enables refresh. Any partial group fails startup.
5. LF and CRLF endings are handled as specified, and significant spaces are preserved. No file lookup is introduced for other environment settings.

Run the documented Node.js 24 lint and type-check, business suite, and build. Use source review for the credential-specific cases under the repository's business-only test policy. This validation provides source and business regression evidence. A container startup or live deployment requires separate authorization and evidence.
