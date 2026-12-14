# DevFlow backend audit: task backlog

Source report: [`docs/backend-audit-2026-12-13.md`](../backend-audit-2026-12-13.md)

This directory breaks the audit into small, independently actionable tasks. Every task file is self-contained: it explains the subsystem invariant, the concrete defect (with file:line), the required change, acceptance criteria, and the tests to add. An engineer or agent should be able to pick up one file without reading the others.

## How to use

1. Pick a task by priority (`P0` first) and dependency.
2. Read only that task file plus the files it names.
3. Implement, then run `npm run typecheck`, `npm run lint`, and the tests listed in the task.
4. Before opening a PR run `npm run check` (and `npm run build` where the task touches routes).
5. Tick the acceptance criteria in the task file once they are verified against the code (not just the commit message).

Partly runtime-dependent findings are marked *needs confirmation* in the task; confirm with a repro before changing behavior.

## Task index

| ID  | Task                                                        | Priority | Size | Depends on | Audit findings                         |
| --- | ----------------------------------------------------------- | -------- | ---- | ---------- | -------------------------------------- |
| T01 | Contain worker crashes from unhandled rejections            | P0       | S-M  | -          | TR-11, BG-06, POLLER-02, R1, R2, R14    |
| T02 | Advisory lock liveness and shutdown ordering                | P0       | S    | -          | TR-03, LOCK-04                         |
| T03 | Job lease lifecycle (heartbeat, reclaim, fencing)            | P0       | M    | T04        | LEASE-01, DF-01, TICK-11                |
| T04 | Dedup key lifecycle                                         | P0       | S    | -          | TR-10, DEDUP-08, DF-03, N-08            |
| T05 | Attempt-fence every terminal write                          | P1       | M    | T01        | TR-05, TR-06, P1, R6, BUILD-8, PLAN-1   |
| T06 | Durable edge advance and flow start intent                  | P1       | M    | T05        | PLAN-4, N-06, TR-04, TR-16, START-13    |
| T07 | Reconcile pending nodes                                     | P1       | M    | T06        | TR-08, DF-15                           |
| T08 | Loop iteration cap                                          | P1       | S-M  | -          | TR-07                                  |
| T09 | Finish a flow that holds an approved node                   | P1       | S    | -          | TR-09                                  |
| T10 | Scope durable node state by node id                        | P1       | M    | -          | V8, PLAN-5, N-09, BUILD-9               |
| T11 | Sandbox ownership by attempt                               | P1       | M    | T05, T10   | V2, SANDBOX-09                         |
| T12 | First chat turn detection across kinds                     | P1       | S    | -          | BUILD-1, BUILD-2, N-03                 |
| T13 | Plan node integrity                                        | P1       | M    | T05, T10   | PLAN-1..PLAN-9                         |
| T14 | Build node integrity                                       | P1       | M    | T05, T12   | BUILD-1..BUILD-10                      |
| T15 | Verify node integrity                                      | P1       | M    | T05, T11   | V1, V3, V5, V6                         |
| T16 | Pipeline node integrity                                    | P1       | M    | T05        | P1..P8                                 |
| T17 | Review node integrity                                      | P1       | S-M  | T05        | R1..R6                                 |
| T18 | Resolve node integrity                                     | P1       | M    | T10        | N-01, N-09, N-10, N-17                 |
| T19 | Merge-request push failure classification                  | P1       | S    | -          | N-07                                   |
| T20 | HTTP node hardening                                        | P1       | S-M  | -          | N-04, N-05                             |
| T21 | Declarative output contracts from run config                | P1       | M    | -          | N-02, N-20, TR-13                      |
| T22 | API boundary validation                                    | P1       | S-M  | -          | F1, F4, F5, F6, F7, F11                 |
| T23 | API resources, streams and ordering                        | P1       | M    | -          | F2, F3, F8, F9, F10, F12                |
| T24 | Hot query indexes and job retention                        | P1       | S    | -          | DF-04, DF-08, DF-18                    |
| T25 | Identity constraints and flow deletion                     | P1       | M    | -          | DF-05, DF-06, DF-07                    |
| T26 | Transaction boundaries, timeouts and pool safety            | P1       | M    | T25        | DF-02, DF-09, DF-13, R21                |
| T27 | Agent run deadlines                                        | P1       | S    | -          | SHARED-1, R3, R4                       |
| T28 | Script and start node hardening                            | P2       | S    | -          | N-14, N-15, N-16, N-21, N-22            |
| T29 | Git executor hardening                                    | P2       | S    | -          | R5, R6                                 |
| T30 | Network and SSRF hardening                                | P2       | S    | T20        | R16, R17, R18                          |
| T31 | Jira pagination and typed errors                           | P2       | S    | -          | R11, R12                               |
| T32 | Migration hygiene                                          | P2       | S-M  | -          | DF-11, DF-12                           |
| T33 | Split TemplateStore and TemplateSeeder                     | P2       | L    | -          | Q01, Q02                               |
| T34 | Remove the nodeSharedExports barrel, break the cycle       | P2       | M    | -          | Q03, Q22                               |
| T35 | Extract the job dispatch envelope                          | P2       | M    | T03, T04   | Q04, Q05                               |
| T36 | Unify status and event vocabularies                         | P2       | M    | -          | Q06..Q09                              |
| T37 | Delete dead and legacy-only modules                        | P2       | S    | -          | Q18..Q21                              |
| T38 | Add missing store and service tests                        | P2       | M    | -          | Q17                                   |

Sizes: S ≈ under half a day, M ≈ 1-2 days, L ≈ a focused week.

## Suggested lanes (can run in parallel)

- **Lane A (stability):** T01 → T02 → T03 → T04 → T05 → T06 → T07.
- **Lane B (node kinds):** T10 → T11 → T12 → T13 → T14 → T15 → T16 → T17 → T18 → T19 → T20 → T21 → T28.
- **Lane C (API/data):** T22 → T23 → T24 → T25 → T26 → T32.
- **Lane D (hardening/quality):** T08, T09, T27, T29, T30, T31, T33, T34, T35, T36.

Lane A should land first: it removes the crash and stuck-state classes that make every other fix harder to verify.
