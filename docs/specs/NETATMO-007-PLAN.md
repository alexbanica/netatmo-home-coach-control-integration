# NETATMO-007 — Thermostat room calibration implementation

Status: Approved

Approved by the user on 2026-12-11 with “approve” in response to Checkpoint 02.

## Authority and scope

Approved [NETATMO-007-SPEC.md](NETATMO-007-SPEC.md), SHA-256 `809930196299f44ec8511592c4a657920161ccaff737485e1f921ab7c75600aa`. Extend the Home Coach-only source and discovery rules from [NETATMO-001 SPEC](NETATMO-001-SPEC.md) and [PLAN](NETATMO-001-PLAN.md) with a thermostat room source. Reuse the correction and state policies from [NETATMO-005 SPEC](NETATMO-005-SPEC.md) and [PLAN](NETATMO-005-PLAN.md) and [NETATMO-006 SPEC](NETATMO-006-SPEC.md) and [PLAN](NETATMO-006-PLAN.md). The predecessor artifacts are read-only.

Use the approved artifacts and named source paths. Provider account evidence requires separately authorized read-only access. Avoid live checks during this delivery. If new evidence conflicts with the approved behavior or the planned read contract cannot support it, follow the implementation amendment path or record the unresolved blocker as DRAFT.

## Work units

Parent owns the artifact pair and integration. Fresh bounded developers handle each source unit, with five minutes per assignment and structured evidence. Integrate in U1 → U2 → U3 order, followed by assurance and U4. U1 and U2 may be assigned independently against the defined interfaces. Serialize integration and shared checks.

| Unit | Ownership | Handoff |
|---|---|---|
| U1 | `src/domain/models/CalibrationMapping.ts`, `src/domain/models/CalibrationTypes.ts`, `src/domain/services/MappingResolver.ts`, `src/infrastructure/config/EnvironmentConfigLoader.ts`, `src/shared/config/ServiceConfigurationInterface.ts`, `tests/unit/domain/MappingResolver.test.ts` | Model the mutually exclusive source fields consistently across the shared config contract, domain and loader, validate both exact config shapes, resolve the source room with exact same-home matching and normalized resolution outcomes, and test the pure business rules. Reject same-named source and target plus duplicate target entries. |
| U2 | `src/application/ports/SynchronizationGatewayInterface.ts`, `src/infrastructure/netatmo/NetatmoClient.ts` | Add a read-only `getRoomTemperature(homeId, roomId, options)` gateway operation returning a normalized Celsius value and epoch-seconds sample timestamp, or undefined for no usable sample. Use OAuth Energy `getroommeasure` with resolved IDs, native `scale=max`, ambient `type=temperature`, and the newest sample. Request unoptimized timestamp-keyed data with `optimize=false` and validate the provider payload before normalization. Preserve existing OAuth/error/abort behavior. |
| U3 | `src/application/services/TemperatureSynchronizationService.ts`, `src/shared/logging/StructuredLogger.ts`, `tests/unit/application/TemperatureSynchronizationService.test.ts` | Route both source kinds into the existing calibration pipeline, checking age at the existing checkpoints. Keep the existing Home Coach-only path's behavior. Skip its read for room-only configs and isolate ordinary source errors in mixed configs. Check the source room ID against same-home status for explicit unreachability before writing. Keep global cancellation/rate limiting and shared homes failure semantics. Add a redacted source room field to outcomes/logs and cover behavior through injected data and a fake clock. |
| U4 | `config.example.json`, `docs/operations.md` | After QA, documentation-writer shows both shapes, exact names, the same-home example, target replacement when needed, and the relocation, freshness, and restart procedure. Use placeholders. Verify JSON syntax and agreement with integrated behavior. No generated documentation. |

For U2 the provider read uses the existing allowed OAuth host, forwards the abort signal and preserves status and retry metadata. Use the numerically latest timestamp in the returned room sample payload and skip if that sample is invalid. No fallback to a setpoint, response time or older reading. Use only the target room identifiers for the existing calibration write.

## Requirement-to-delivery trace

| SPEC anchor | Units | Planned evidence |
|---|---|---|
| Configuration, acceptance 3 | U1, U3 | Static read of strict loader validation and domain/application tests for both sources, exact resolution, distinct targets and mixed failure isolation. |
| Reading and calibration bullet 1, acceptance 1–2 | U1, U3 | Business tests for exact source and target resolution, ambiguous, missing and unreachable rooms, and target-only writes. |
| Reading and calibration bullet 2, acceptance 1–2 | U2, U3 | Contract review of read parameters and normalization, application cases for unusable, aged and future samples and late write gating. Live provider access and payload remain separately authorized. |
| Reading and calibration bullets 3–4, acceptance 1–3 | U3 | Application regressions for target measured temperature, dry-run, correction and state rules, Home Coach compatibility, mixed cycles, rate limit, abort and outcome attribution. Review room-level write scope. |
| Acceptance 4 | U1–U3, parent, QA | Business-only automated suite and local checks. Record outstanding external and physical evidence. |
| Configuration relocation, acceptance 5 | U4 | Statically inspect the example and operator steps against final loader and behavior. |

## Assurance

Full profile because the feature consumes an additional external API operation and adds an operator configuration contract. One business domain, room temperature calibration. Source acquisition and target calibration are technical steps within that domain, so architect planning assurance is inapplicable. Require independent integrated code and contract reviews for the new Energy read, followed by one consolidated accepted correction batch and affected validation, final QA, and U4. Security specialist review has no explicit request. Parent resolves findings and repeats a cycle only for qualifying confirmed failures under the implement skill. Freeze the integrated diff and approved artifact digests for every assurance handoff.

Write business cases first where applicable. Run `npm ci`, `npm run check`, `npm test`, and `npm run build` on Node.js 24 and run `git diff --check`. The QA agent verifies the business coverage and final check evidence with no source edits. No infrastructure tests, probes, or private config. Verify branch CI where available and record missing required evidence as DRAFT. Provider and physical acceptance remain outstanding until separately authorized and evidenced. No release, deploy, merge, or live writes are in this plan.

Independent readiness review verified the approved SPEC and initial plan draft, covering requirement trace, ownership, failure isolation, age gating, validation and delivery. It identified the separate shared configuration contract as an ownership gap. U1 now explicitly owns that path and the integrated type check verifies compatibility with the loader and domain mapping. Provider behavior remains unverified.

## Delivery

Planning observed local `main` and `origin/main` both at `31e06a6a59be25515c522985721532ff4ef7530f`. Implementation refreshes refs and uses the verified `origin/feat/netatmo-thermostat-room-source` if present, or verified `origin/main` for the new branch, with `origin/master` fallback only if main is unavailable. Use isolated `/tmp/agent-worktrees/netatmo-home-coach-control-integration/netatmo-007`. Use a detached verified base for a new branch and check local branch absence and attachments immediately before branch creation. If that path is registered but absent, remove only its registration without force and verify removal. Stop on other unsafe status, collisions, or failed fetches.

Capture invoking checkout identity, ref and HEAD plus both artifact paths, bytes, digests, index and HEAD states before byte-verified transfer. Preserve unrelated work. Stage only accepted source, tests, docs and both approved artifacts. After the first verified commit containing both artifacts, use two-path preflight to remove only eligible identical invoking copies and record durable capture, commit and cleanup evidence before publication. Stop on ambiguous lineage, changed bytes or cleanup failure. Non-force push to `origin/feat/netatmo-thermostat-room-source`, set and verify upstream, verify the remote SHA and approved contents, and retain the isolated worktree.

A unit handoff leads directly to the next unit or assurance step. Checkpoints report remaining obligations and verified local/remote state. For an incomplete checkpoint, publish safe DRAFT evidence where authorized and detach. Resume from the refreshed same branch after verifying ancestry and absence of another attachment, using fast-forward only. For local-only recovery, verify the retained branch, SHA, pair and cleanup before retry against a safe remote state. Terminal delivery requires accepted units, review disposition, QA and checks, documentation, verified branch commit and push, and explicit disposition of outstanding provider/physical criteria. Report any unmet required criteria and available local or remote SHA as blocked DRAFT.
