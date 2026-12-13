# T20: HTTP node hardening

- Priority: P1
- Size: S-M
- Depends on: none
- Findings: N-04, N-05

## Context

The `http` node (`lib/engine/nodes/kinds/http/httpNode.ts`) renders a request template and sends it through `lib/net/ssrfGuard.ts` (scheme/host allowlist, DNS-pinned IP, redirect re-validation, 5 MB cap). Templates can interpolate secrets into URL/headers/body.

## Problem

- **All secrets exposed** (`httpNode.ts:128-133`): `const secrets = await secretStore.all()` and an unrestricted `resolveSecret: (name) => secrets[name]`. Any template - including an imported or shared template - can interpolate any configured secret into a request to an allowlisted host. The host allowlist limits destination, not data. The agent kind already does this correctly with a declared `secret_refs` scope (`kinds/agent/secretRefs.ts:37-84`).
- **Dead deadline** (`ssrfGuard.ts:106-112`): `remainingMs()` returns `Math.max(1, deadline - Date.now())`, so `if (remainingMs() <= 0)` can never be true; the per-hop timeout is a socket **idle** timeout (`:225-227`) that resets on every byte, so a slow-drip server can hold the node indefinitely. Each redirect hop gets a fresh full timeout. `HttpDefSchema.timeout_ms` (`lib/schemas/declarativeSchemas.ts:166`) is `nonnegative()` with no upper bound.

## Required change

1. Give the http node a declared `secret_refs` list and scope the resolver to it (reuse `resolveSecretContext` if practical).
2. Enforce a wall-clock deadline across hops (`AbortSignal.timeout` on the remaining time, or check the remaining budget per read).
3. Cap `timeout_ms` in the schema.

## Acceptance criteria

- [x] A template can only read secrets it declared.
- [x] A slow-drip response cannot hold the node past the configured deadline.
- [x] `timeout_ms` has a sane upper bound.

## Tests

- Extend `httpNode` tests with an undeclared secret (must fail loudly) and a slow stream (must time out).
- `npx vitest run lib/engine/nodes/kinds/http lib/net`

## Notes

- Keep the existing SSRF posture intact: pinned IP, redirect re-validation, cross-origin auth strip, 5 MB cap.
- Redirect-count and body-cap issues are T30.

## Implementation notes (T20)

- `secret_refs` lives on `HttpDefSchema` (the template/instance config, exactly where the agent kind declares it) and resolves through the agent kind's `resolveSecretContext`: undeclared `{{secrets.NAME}}` refs and declared-but-unconfigured refs fail the run loudly (failed http outcome, no request sent); no refs declared = every secret ref throws, mirroring agent behavior for empty refs.
- Migration concern: existing http templates/flows that interpolate `{{secrets.*}}` without declaring `secret_refs` will now fail until they declare the ref — that failure is the point of this hardening. The in-repo builtin seeds (`lib/db/templateSeeder.ts`) and flow-template fixtures (`docs/flow-templates/{release-notify,sentry-triage}.yaml`) were migrated to declare `SLACK_WEBHOOK`; pre-existing DB rows/instances are not rewritten and will fail loudly with a "not declared in this node's secret_refs" message naming the fix.
- `GuardedRequest.timeoutMs` semantics (documented on the interface): one overall wall-clock budget across all redirect hops and body reads — enforced per hop with `AbortSignal.timeout(remaining)` (plus the existing socket idle timeout as a second guard). The sole caller is the http node; no other `guardedRequest` consumer exists, so the semantics change affects nothing else.
- `timeout_ms` cap: `HTTP_TIMEOUT_MS_MAX = 120_000` (`lib/engine/constants/declarative.ts`) — 4× the 30s default, matching `SANDBOX_EXEC_MAX_TIMEOUT_MS`, the codebase's existing bound for a bounded external operation. Interaction with T21 (contract-from-runConfig): untouched — the output contract still compiles from the template def; `secret_refs`/`timeout_ms` ride the same run-config parse, so T21's change stays separable.
