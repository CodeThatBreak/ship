# T27: Agent run deadlines

- Priority: P1
- Size: S
- Depends on: none
- Findings: SHARED-1, R3, R4

## Context

Agent runs are the longest operations in the system. The node lease is heartbeated during a run, so a hung run keeps its node alive forever instead of being recovered.

## Problem

- **Cloud runs have no deadline** (`lib/integrations/cursorSdk.ts:270-281`, also `:286-307`, `:338-356`): `pumpRun` awaits `run.stream()`/`run.wait()` indefinitely; `getRun`/`inspectLocalRun` await `run.wait()` with no timeout. Local runs are bounded by `LOCAL_AGENT_TIMEOUT_MS` (`lib/integrations/localAgent/agent.ts:237-257`), cloud runs are not.
- **Local start handshake has no deadline** (`lib/integrations/localAgent/host/localAgentHost.ts:71-106`): `createRun` awaits the `started` message; the child can block inside `sdk.create`/`agent.send` without posting or exiting. The configured local timeout only covers `streamRun`.
- Consequence: a wedged run pins the node, the worker slot and agent spend forever.

## Required change

1. Add a per-run wall-clock deadline (or stream-idle timeout) to cloud streaming and probing, mapped to a typed `AgentRunTimeoutError` -> failed node.
2. Race the local `started` handshake against a deadline; kill the child and reject typed on expiry.
3. Make the deadline configurable with a safe default.

## Acceptance criteria

- [x] A stalled cloud stream fails the node after the deadline.
- [x] A hung local agent start is killed and fails typed.
- [x] A normal long run is unaffected.

## Tests

- Use the fake agent port to simulate a stalled stream and a hung start.
- `npx vitest run lib/integrations lib/engine/harness`

## Notes

- Do not rely on the lease as the deadline: the heartbeat intentionally keeps long runs alive.
