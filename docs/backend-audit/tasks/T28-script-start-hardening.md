# T28: Script and start node hardening

- Priority: P2
- Size: S
- Depends on: none
- Findings: N-14, N-15, N-16, N-21, N-22

## Context

The `script` node runs a declared command with an env allowlist and `$DEVFLOW_OUTPUT` as the only output channel. The `start` node validates the entry contract and is the first node of every flow.

## Problem

- **Uncapped output** (`scriptNode.ts:153-158,164-169,249`, `utils/exec.ts:39-49`): execa keeps up to its default maxBuffer for stdout/stderr, the 20-line tails in the log event have no per-line cap, and the artifact content/`reply` are the full parsed output. A chatty script can bloat events/artifacts and memory - inconsistent with the http node's discipline.
- **Misleading timeout text** (`scriptNode.ts:155,174`): the error names `cfg.timeout_ms` even when the 120 s fallback applied (`timeout_ms: 0` reports "exceeded the 0ms timeout").
- **Temp file leak** (`scriptNode.ts:148-158` vs `172-238`): `runProcess` is awaited outside the `try/finally` that removes `$DEVFLOW_OUTPUT`, so a launch failure leaks the file.
- **Silent contract** (`startNode.ts:57`, `modules/startContract/utils.ts:23-27`): `parseStartContract` safeParses and returns `[]` on failure, so a malformed contract silently disables validation instead of failing loudly.
- **Recover ABI** (`startNode.ts:80-82`, `shared/nodeDefinition.ts:269-279`): `StartNode.recover()` returns `{kind:'recovered'}` without publishing a terminal outcome, contrary to the documented ABI. Currently unreachable (start nodes create no run row), but it would leave the node `running` and loop recovery.

## Required change

1. Set an explicit `maxBuffer`, cap each tail line, and cap artifact content.
2. Compute the effective timeout once and use it in the message.
3. Move the process run inside the guarded block.
4. Throw on an invalid start contract.
5. Return `manual` (or apply a terminal) from `StartNode.recover()`.

## Acceptance criteria

- [ ] A large-output script produces bounded events/artifacts.
- [ ] A launch failure removes the temp output file.
- [ ] The timeout message matches the effective timeout.
- [ ] An invalid start contract fails the node.
- [ ] `recover()` never reports `recovered` without a terminal.

## Tests

- Extend `scriptNode` tests (if present) with a huge output and a missing binary.
- Add a start contract test with a malformed row.
- `npx vitest run lib/engine/nodes/kinds/script lib/engine/nodes/kinds/start`
