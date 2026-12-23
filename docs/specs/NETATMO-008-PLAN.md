# NETATMO-008 — Docker secret credential loading

Status: Approved

Approved by the user on 2026-12-23 with “approve” in response to the reviewed plan.

## Authority and scope

Implement the approved [NETATMO-008 SPEC](NETATMO-008-SPEC.md), SHA-256 `25e8e573b7c764474459d15c0781f6b72f743944e1894f03a5f1630526a7553a`. Extend the startup credential sources established by the [NETATMO-001 SPEC](NETATMO-001-SPEC.md) and [PLAN](NETATMO-001-PLAN.md). Keep the predecessor artifacts read-only. Use the approved artifacts and named entry points for implementation. Expand investigation only for a concrete blocker or credible regression within the approved scope.

## Work units

| Unit | Ownership | Completion and sequencing |
| --- | --- | --- |
| N008-U1 | `src/infrastructure/config/EnvironmentConfigLoader.ts`, `src/main.ts` | One developer resolves the four fixed paths in the startup loader using existing Node filesystem support and strict UTF-8 decoding. Fall back per key on a missing file, including an absent secret directory. Reject other read failures and invalid contents with redacted startup outcomes that give the key and safe reason. Validate the existing refresh group from the resolved inputs and preserve current missing-credential outcomes, environment semantics and composition. Parent integrates and runs development checks before integrated review and QA. |
| N008-U2 | `.env.example`, `docs/operations.md` | After QA, one documentation-writer aligns operator instructions with the integrated behavior. Include placeholders and an example Swarm secret target mapping readable by the existing non-root container user. Explain fallback, invalid-file failures, refresh grouping and when a task replacement is needed. Compare both documents with the source. There are no generated docs. |

Each child has a five-minute assignment limit and returns structured evidence. Parent owns the SPEC/PLAN, review disposition, corrections, shared checks and Git. Serialize U1, assurance and U2. No dependencies, entrypoint scripts or new configuration knobs are needed. Infrastructure-specific tests and inline probes are excluded by project policy.

## Requirement-to-delivery trace

| SPEC anchor | Unit and owned paths | Planned evidence |
| --- | --- | --- |
| Credential sources table and bullet 1, acceptance 1–3 | N008-U1 loader and startup | Static review of fixed targets, precedence, independent fallback with missing directory or file, and failure on other reads even with env present. Preserve required and dry-run semantics. |
| Credential sources bullet 2, acceptance 3 and 5 | N008-U1 loader and startup | Static review of strict decoding, exact line ending handling, significant spaces, rejections and compatibility with existing environment values. |
| Credential sources bullet 3, acceptance 1 and 4 | N008-U1 loader and startup | Static review of environment-only, access-token-only, mixed complete and partial refresh groups, identifiers and existing warning. |
| Credential sources bullet 4, acceptance 3 | N008-U1 loader and startup | Trace startup-only reads and failure before scheduler start. Review safe key and failure outcomes, existing missing-value diagnostics and lack of persistence or environment mutation. |
| Scope and operating instructions | N008-U2 example and guide | Static review of placeholder-only examples, target names, runtime readability, and restart and credential behavior. Registry, other repositories, publication and deployment have no source changes. |
| Purpose and baseline, acceptance validation paragraph | Parent and QA, N008-U1 integrated diff | Run lint and type-check, business suite and build. Review unchanged consumer contracts and calibration scope. Record source and regression evidence and its runtime limits. |

## Assurance and validation

Use full assurance because startup loads secret material. The change is technical configuration within the service. No interacting business domains trigger architect planning assurance. No API operation or event change triggers contract review. Security specialist review has no explicit request.

Run `npm ci`, `npm run check`, `npm test`, and `npm run build` on Node.js 24 and run `git diff --check`. Freeze the integrated diff, baseline, artifact digests and evidence for independent code review. Parent resolves supported findings in one consolidated correction batch and reruns affected checks. The QA agent verifies the SPEC trace and final check evidence without editing source or accessing private credentials. Repeat the assurance cycle only for qualifying confirmed failures under the implement skill. After the documentation pass, validate the final diff and verify ordinary pull-request CI for the delivered head SHA. Record failing or missing required checks as DRAFT. The SPEC's credential cases are assessed by source review. Container startup, provider access, deployment and physical checks are outside the authorized validation.

## Workspace and delivery

Planning observed invoking `main` and locally recorded `origin/main` at `1d2a67009425ba23544baddaa6cc088f7d723d05` and unrelated `.idea/` content. Execution refreshes origin and uses `origin/feat/netatmo-docker-secrets` if it exists. Otherwise use refreshed `origin/main`, with `origin/master` fallback only if main is unavailable. Record the selected ref and SHA. Use the isolated `/tmp/agent-worktrees/netatmo-home-coach-control-integration/netatmo-008` worktree. For a new branch, start detached and verify the exact branch is absent locally and unattached immediately before creating it from the verified HEAD. If the exact temporary path is registered but absent, remove only that registration without force and verify removal. Stop on failed fetch, unapproved overlap, collision or other unsafe state.

Capture invoking checkout identity, ref, HEAD and both artifact paths, bytes, digests, index entries and HEAD states. Transfer the approved pair with byte verification. Stage only accepted source, docs and the approved pair. Immediately after the first verified commit containing both approved artifacts, run the two-path preflight and guarded origin cleanup for eligible identical copies. Record durable capture, commit proof, cleanup start and outcome before push. Stop on ambiguous lineage, changed bytes or cleanup failure. Preserve unrelated work and invoking main history.

Approval followed by valid fresh-session implement entry authorizes a non-force push to `origin/feat/netatmo-docker-secrets`. Set and verify upstream, verify the remote SHA and approved contents, and retain the isolated worktree. The approved delivery also authorizes creating or reusing the pull request from this branch into main and verifying its URL, base, head branch, head SHA and CI. Keep an incomplete pull request in draft. Merge and release are outside this authority. Unit handoffs proceed to the next unit or assurance step. Checkpoints report remaining criteria, next action, local commit and push state. Publish a safe incomplete checkpoint as DRAFT where authorized and detach. Resume from the refreshed same branch after verifying ancestry and absence of another attachment, using fast-forward only. For a local-only commit, verify the retained branch, SHA, pair and origin cleanup before a safe publication retry. Unresolved required evidence or unsafe identity yields DRAFT with the blocker and available commit/destination. Completion requires accepted units, review disposition, QA and checks, synchronized documentation and verified branch, pull request and CI delivery.

## Planning assurance

Independent readiness review covered the approved SPEC, source entry points, requirement trace, ownership, sequencing, validation and delivery. The initial reviewed PLAN SHA-256 was `d7d02163bd10e9d7ec9c6bdedd8ef9a59daf891c52659e567c8967c2ede4383a`. Parent identified that the delivery branch falls outside the CI push filters and incorporated an explicit pull request and head CI verification. The reviewer verified that correction against the CI workflow and implement delivery requirements in PLAN SHA-256 `6db135c432d18926088397dbbba9cfc63425041d9e5e8444cec36c35b8c3e23e`. No open readiness findings.
