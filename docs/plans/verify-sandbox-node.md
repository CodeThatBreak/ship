# Plan: Verify node + sandbox runtime

A self-contained implementation plan for a `verify` node kind that runs the repo inside an isolated Docker sandbox, verifies changes there, and lets a running agent interact with the live sandbox through the agent-tools surface. Written to be executed task by task, in order, by a model with no prior context. Every phase ends with a green `npm run check` + `npm run build`.

---

## 0. Context

Today DevFlow can build changes in a per-flow worktree and gate them on the git host's CI pipeline, but it has no way to *run the repo* locally and verify changes against a live app. The script node is explicitly **not** a sandbox (it runs execa with the user's own trust). This plan adds:

1. A **sandbox runtime**: durable `sandboxes` rows + a `SandboxHost` port with a Docker implementation (`docker` CLI via execa — no new dependencies).
2. A **`verify` declarative node kind** that provisions a sandbox from the flow's worktree, starts the app, runs the author's verification command, and publishes a typed report.
3. **Agent tools** (`sandbox_exec`, `sandbox_logs`, `sandbox_http`) so a running agent can interact with the live sandbox — used first by the verify node's own fix loop.

## 1. Locked design decisions (do not re-decide these)

| Decision | Choice |
|---|---|
| Sandbox lifetime | Node-scoped: created by the verify node, destroyed at node terminal (or by the startup sweeper after a crash). Flow-scoped leases are future work. |
| Completion model | Synchronous run under the node claim with lease heartbeats (the `GateWaitLoop` precedent). No jobs, no trigger waits in v1. |
| Execution modes | Local only. Cloud mode fails the node loudly ("not yet supported"). Never fall back to the developer's checkout. |
| Provider | Docker CLI only in v1, behind the `SandboxHost` interface so a remote provider can slot in later. No registry needed yet — one wired instance. |
| Verification semantics | Deterministic script command in v1 (`verify_command`), mirroring the script node's `$DEVFLOW_INPUT` / `$DEVFLOW_OUTPUT` contract. Agent-driven verification arrives via the fix loop (Phase 4), not a separate node mode. |
| Output | `{ passed, report, sandboxId, baseUrl }`. The declared `output_schema` validates the `report` object exactly like the script node validates its output. |
| New dependencies | **None.** `docker` binary via execa (execa is already a dependency — verify in `package.json`). Node's global `fetch` for health probes. |
| Raw SQL | None. All sandbox queries go through the Prisma query API. |
| Code & data isolation | All work happens on the `feat/verify-sandbox-node` branch against a **cloned** `devflow_work` database (`npm run db:clone`). The real `devflow` DB is written exactly once: the final `prisma migrate deploy` at merge-back (Task I.5). |

## 2. Guardrails (read before writing any code)

These are repo rules that reviewers will enforce. Violations in touched code must be fixed before finishing a task.

1. **Ask the human before touching `prisma/schema.prisma` and before running `prisma migrate dev`.** This plan changes the schema in Phase 0 — get explicit confirmation first. Enum values are sticky: removing one later is hard, so spell every value exactly as specced.
2. **No new npm dependencies** without asking.
3. **Never run a seed script with `--reset`** or point seeds at a non-demo database.
4. **Read before write**: for every new file, read its reference file first (table in §7). Follow neighboring patterns over personal preference.
5. Every new module under `lib/engine/**` starts with `import 'server-only';`.
6. **Class files are pure**: no module-level constants parked at the top/bottom of a class file. Domain constants go in a sibling `constants/<name>.ts` file. (Enforced by the `classFilePurity` architecture test.)
7. **Named exports only.** Never a default export. Module-level exported helpers are arrow functions (`export const foo = async (...) => ...`); classes are class exports and methods are ordinary methods (the repo's service-class mandate — the arrow-function rule applies to functions, not methods).
8. **No `any`, no non-null `!` on possibly-missing data.** Validate boundaries with Zod and infer types with `z.infer`.
9. **No barrel imports** — import the concrete defining module, never an `index.ts` or a directory.
10. **File naming**: camelCase for all non-component modules and folders under `lib/` (`sandboxManager.ts`, `constants/sandboxLimits.ts`). One class per file, named after the class.
11. **Every service class and row mapper gets tests** (Definition of Done, AGENTS.md §0). Unit tests must not require Docker running — inject a fake host (see Phase 1).
12. After every phase: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all pass. Fix violations in code you touched; flag anything else in the PR description.
13. Keep diffs focused: no drive-by reformatting, no renames of untouched code.
14. No UI work is required: the generic node panel already renders config fields (from `configFields`), events, and artifacts. Do not add components in this plan.
15. Do not add author-attribution headers to files.
16. **Database isolation**: while on the feature branch, `DATABASE_URL` in `.env` points at the cloned `devflow_work` database (see § Development isolation). Every `prisma` command carries the URL inline — the Prisma 7 CLI loads no `.env` on its own (`prisma7.config.ts` composes it from `process.env`). The real `devflow` database is never written until the Task I.5 merge-back, and `prisma migrate reset` is banned outright — it drops all data.

## 3. Architecture map

New modules and how they connect:

```
lib/db/rows.ts                                  SandboxRow mapper (Zod)
prisma/schema.prisma                            Sandbox model + SandboxStatus enum + 'verify' template kind
lib/engine/errors/sandboxError.ts               typed SandboxError
lib/engine/runtime/sandboxes/
  constants/sandboxVocabulary.ts                SANDBOX_STATUS, SANDBOX_PROVIDER, limits
  constants/sandboxLimits.ts                    timeouts, caps, quota
  types/sandboxTypes.ts                         SandboxSpec, SandboxHandle, ExecResult, SandboxBinding
  utils/dockerCli.ts                            runDocker(args, opts) — the ONLY place that shells out to docker
  utils/withHeartbeat.ts                        keep a node lease alive across a long await
  dockerSandboxHost.ts                          DockerSandboxHost implements SandboxHost
  sandboxStore.ts                               durable row CRUD (Prisma, Zod-validated)
  sandboxManager.ts                             ensure/destroy/exec/sweep facade (the WorktreeManager analog)
  sandboxSweeper.ts                              startup reconcile of stale rows
  *.test.ts                                     unit tests with a fake host
lib/engine/ports/sandboxHost.ts                 the SandboxHost interface (the gitHost precedent)
lib/engine/nodes/schemas/declarativeSchemas.ts  VerifyDefSchema (added beside ScriptDefSchema)
lib/engine/nodes/shared/outputSchemaContract.ts  extracted from script kind (see Task 2.2)
lib/engine/nodes/kinds/verify/
  constants/verifyVocabulary.ts                  artifact kinds, defaults
  schema.ts                                     input/output/progress schemas
  verifyNode.ts                                 VerifyTemplateNode (DeclarativeNode subclass)
  promptTemplate.ts                             (Phase 4) the fix prompt template
  verifyFixRunner.ts                            (Phase 4) the GateFixRunner analog
  *.test.ts
lib/engine/agentTools/…                          3 new tools + vocabulary + schema union cases
lib/composition/container.ts                     wire SandboxManager + register tool executors
```

Data flow (script mode, happy path): verify node run → `worktreeManager.ensureFlowWorktree` → `sandboxManager.ensureNodeSandbox` (creates `sandboxes` row → `docker run` → health probe → row `running`) → `sandboxManager.execIn` runs `verify_command` inside the container → report read back through the `$DEVFLOW_OUTPUT` file → sandbox destroyed → `applyOutcome` publishes `{ passed, report, … }` in one transaction → events appear in the UI's activity feed automatically.

Crash safety: the `sandboxes` row is the durable truth. On restart mid-run, `recover()` returns `manual` (retry re-runs; `ensureNodeSandbox` adopts or re-creates the container idempotently), and the sweeper destroys containers whose nodes/flows are no longer running.

---

## Development isolation — set up BEFORE Phase 0

All work happens on a feature branch against a **cloned database**, so the Phase 0 schema changes and the sandbox experiments can never touch the real `devflow` DB. Merge back only when the Phase 5 checklist is green. (Repo state at authoring time: on `main`, only `docs/plans/` untracked.)

### Task I.1 — Feature branch

```bash
git checkout -b feat/verify-sandbox-node
```

Commit everything on this branch — the plan doc (`docs/plans/`) is the branch's first commit. `main` stays untouched until Task I.5.

### Task I.2 — Clone the database

**Files**: create `scripts/db/clone-db.mjs`; add `"db:clone": "node scripts/db/clone-db.mjs"` to `package.json` scripts (a script, not a dependency).

**Reference — read both first**: `scripts/db/migrate-test-db.mjs` and `scripts/init-prod-db.mjs`. This script follows their exact shape: `process.loadEnvFile('.env')`, parse the database name out of the URL, connect to the `postgres` admin DB via the `pg` package, refuse loudly on ambiguity.

Spec:

- **Source**: `DATABASE_URL` from `.env`, default `postgresql://devflow:devflow@localhost:5432/devflow`.
- **Target**: the `--to` CLI arg or `DEVFLOW_WORK_DB` env, default `devflow_work`. Target URL = source URL with only the pathname swapped (same host/port/credentials).
- Refuse (exit 1, named reason) when the parsed source or target name is empty, or source name equals target name. If the target already exists, print `devflow_work already exists — reusing` and exit 0 (idempotent, like every other db script here).
- Clone mechanics: `CREATE DATABASE "devflow_work" TEMPLATE "devflow"`. **Postgres refuses a template clone while the source has open connections** — if that error appears, print `stop the dev server (and anything else holding devflow open), then re-run` and exit 1. No fallbacks, nothing destructive.
- Print the exact line to paste into `.env`:

```bash
npm run db:clone
# → cloned devflow → devflow_work
# → set: DATABASE_URL=postgresql://devflow:devflow@localhost:5432/devflow_work
```

The clone carries everything — templates, settings, integration credentials, existing flows — so the feature branch's dev server is fully functional without ever writing the real DB.

### Task I.3 — Point the work at the clone

`.env` is local-only (never committed — AGENTS §1). Edit it for the branch's lifetime, keeping the original beside it as a comment for a one-line restore:

```dotenv
# DATABASE_URL=postgresql://devflow:devflow@localhost:5432/devflow   # restore at merge-back (Task I.5)
DATABASE_URL=postgresql://devflow:devflow@localhost:5432/devflow_work
```

Note the git gotcha: `.env` is untracked, so **checking out branches does not switch it** — restoring the real DB at merge-back is a manual edit (Task I.5 step 3).

**Pre-flight rule for every prisma command** (Prisma 7 CLI loads no `.env`; `prisma7.config.ts` composes the URL from `process.env`, so the URL rides inline):

```bash
grep DATABASE_URL .env   # MUST show devflow_work before you proceed
DATABASE_URL="postgresql://devflow:devflow@localhost:5432/devflow_work" \
  npx prisma migrate dev --name verify_sandbox --config prisma7.config.ts
```

- `npm test` is unaffected: it targets `devflow_test` via `TEST_DATABASE_URL` and provisions its own database (`npm run db:test:setup`, run by `tests/globalSetup.ts`).
- Seed scripts are out of scope for this work — do not run them on this branch. The clone already carries real templates, settings, and flows; nothing in this plan needs seeded demo data.

### Task I.4 — Working rules while on the branch

- The dev server, the prisma CLI, and node scripts all read the same `DATABASE_URL` — they all hit `devflow_work`. Verify once per session after `npm run dev` boots (the health route: `curl localhost:3000/api/health`).
- Docker sandboxes (Phase 1+) never connect to Postgres — but if the *verified repo* needs a database, its `run_command`/`verify_command` must target a throwaway DB of its own, never `devflow`, `devflow_work`, or `devflow_test`.
- If you need fresh data later (the real `devflow` moved on), re-clone: `psql` admin `DROP DATABASE devflow_work;` then `npm run db:clone` again. Dropping the WORK database is safe; never drop the real one.

### Task I.5 — Merge back once stable

Only after the Phase 5 checklist is green on the feature branch:

1. Review the full diff: `git diff main...feat/verify-sandbox-node` — focused, no unrelated reformatting (PR flow if that's the team convention).
2. `git checkout main && git merge --no-ff feat/verify-sandbox-node`.
3. Restore `.env`: comment the `devflow_work` line back to the original `devflow` line.
4. Apply the (additive) migration to the real DB — the **only** command in this entire plan that touches it:

```bash
grep DATABASE_URL .env   # MUST show devflow again
DATABASE_URL="postgresql://devflow:devflow@localhost:5432/devflow" \
  npx prisma migrate deploy --config prisma7.config.ts
```

5. Boot `npm run dev` against the real DB, re-run `npm run check`, smoke one verify node end-to-end.
6. Optionally drop `devflow_work` — or keep it for the next feature branch.

**Never** run `prisma migrate reset` against any of these databases.

---

## Phase 0 — Schema, vocabulary, and types (no behavior)

### Task 0.1 — Prisma schema

**Files**: modify `prisma/schema.prisma`.

Ask the user for confirmation before editing (Guardrail 1), then add:

```prisma
// ── sandboxes ────────────────────────────────────────────────────────────────

enum SandboxStatus {
  provisioning
  running
  destroying
  done
  failed

  @@map("sandbox_status")
}

model Sandbox {
  id        String        @id
  flowId    String        @map("flow_id")
  nodeId    String?       @map("node_id")
  provider  String        @default("docker")
  handle    String // docker container name
  status    SandboxStatus @default(provisioning)
  baseUrl   String?       @map("base_url")
  spec      Json? // resolved spec snapshot (image, port, commands, limits)
  error     String?
  createdAt DateTime      @map("created_at") @db.Timestamptz
  updatedAt DateTime      @map("updated_at") @db.Timestamptz

  flow Flow @relation(fields: [flowId], references: [id])

  @@index([flowId], map: "idx_sandboxes_flow")
  @@index([status], map: "idx_sandboxes_status")
  @@map("sandboxes")
}
```

Also:

- Add `verify` to the `NodeTemplateKind` enum (`enum NodeTemplateKind { builtin agent http script decision verify … }`). **This value is sticky — spell it exactly `verify`.**
- Add `sandboxes Sandbox[]` to the `Flow` model's relation list (beside `events Event[]`).

Generate the migration **against the cloned DB only** (see § Development isolation, Task I.3 — the Prisma 7 CLI loads no `.env`, so the URL rides inline, and `prisma7.config.ts` must be passed explicitly like every other prisma command in this repo):

```bash
grep DATABASE_URL .env   # must show devflow_work
DATABASE_URL="postgresql://devflow:devflow@localhost:5432/devflow_work" \
  npx prisma migrate dev --name verify_sandbox --config prisma7.config.ts
```

The real `devflow` DB gets the migration later, at merge-back (Task I.5), via `prisma migrate deploy` — never from this phase.

### Task 0.2 — Row mapper

**Files**: modify `lib/db/rows.ts`.

Read the `WorktreeRemovalRow` block first (search `WorktreeRemovalRow`). Add beside it, following the same conventions (`isoTs`, nullable columns as `.nullable()`, Json columns however `NodeTemplateRow.config` is typed in that file):

```ts
// ── sandboxes ─────────────────────────────────────────────────────────────────
export const SandboxRow = z.object({
  id: z.string(),
  flowId: z.string(),
  nodeId: z.string().nullable(),
  provider: z.string(),
  handle: z.string(),
  status: z.enum(['provisioning', 'running', 'destroying', 'done', 'failed']),
  baseUrl: z.string().nullable(),
  spec: z.record(z.string(), z.unknown()).nullable(),
  error: z.string().nullable(),
  createdAt: isoTs,
  updatedAt: isoTs,
});
export type SandboxRow = z.infer<typeof SandboxRow>;
```

Also in this file: `NodeTemplateRow`'s `kind` field is `z.enum(['builtin', 'agent', 'http', 'script', 'decision'])` — add `'verify'` to that union.

**Tests**: add a case to the existing row-mapper test file (search `rows.test.ts` under `lib/db/` — if none exists, create `lib/db/rows.test.ts` mirroring how other mapper tests assert round-tripping) asserting `SandboxRow.parse` accepts a representative Prisma row (camelCase keys, ISO timestamps) and rejects a bad `status`.

**Done when**: `npm run typecheck` passes and the migration exists.

### Task 0.3 — Engine vocabulary and types

**Files**: create `lib/engine/runtime/sandboxes/constants/sandboxVocabulary.ts`:

```ts
import 'server-only';

/** The sandbox row status vocabulary — mirrors the Prisma SandboxStatus enum. */
export const SANDBOX_STATUS = {
  PROVISIONING: 'provisioning',
  RUNNING: 'running',
  DESTROYING: 'destroying',
  DONE: 'done',
  FAILED: 'failed',
} as const;
export type SandboxStatusValue = (typeof SANDBOX_STATUS)[keyof typeof SANDBOX_STATUS];

/** The provider discriminator (the `sandboxes.provider` column). */
export const SANDBOX_PROVIDER = {
  DOCKER: 'docker',
} as const;
```

Create `lib/engine/runtime/sandboxes/constants/sandboxLimits.ts`:

```ts
import 'server-only';

/** Max sandboxes in provisioning+running at once, per server. V1 hard cap; a setting can replace it later. */
export const MAX_CONCURRENT_SANDBOXES = 3;
/** How often the health probe retries while the app boots. */
export const SANDBOX_HEALTH_POLL_MS = 2_000;
/** Default overall deadline for one sandbox run (config overrides). */
export const SANDBOX_TIMEOUT_MS_DEFAULT = 600_000;
/** Default time the app may take to become healthy (config overrides). */
export const SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT = 120_000;
/** Caps on agent-tool payload sizes. */
export const SANDBOX_EXEC_MAX_TIMEOUT_MS = 120_000;
export const SANDBOX_EXEC_OUTPUT_CAP = 20_000;
export const SANDBOX_LOGS_MAX_TAIL = 500;
export const SANDBOX_LOGS_DEFAULT_TAIL = 100;
export const SANDBOX_LOGS_CAP = 20_000;
export const SANDBOX_HTTP_MAX_TIMEOUT_MS = 30_000;
export const SANDBOX_HTTP_BODY_CAP = 50_000;
/** Container resource limits — protect the dev machine. */
export const SANDBOX_CPUS_DEFAULT = 2;
export const SANDBOX_MEMORY_MB_DEFAULT = 2048;
export const SANDBOX_PIDS_LIMIT = 512;
```

Create `lib/engine/ports/sandboxHost.ts` (read `lib/engine/ports/gitHost.ts` first for the port style — interfaces for boundaries, per AGENTS §3.2):

```ts
import 'server-only';

import type { ExecResult, SandboxHandle, SandboxSpec } from '../runtime/sandboxes/types/sandboxTypes';

/** Everything the provider needs to run the repo in isolation. */
export interface SandboxSpec {
  /** docker image, e.g. "node:22" */
  image: string;
  /** the flow's worktree dir, bind-mounted rw at /workspace */
  worktreeDir: string;
  /** container port the app listens on */
  containerPort: number;
  /** argv that starts the app inside the container */
  runCommand: string[];
  /** optional argv run BEFORE runCommand (deps install inside the container) */
  installCommand: string[] | null;
  /** env set inside the container (already allowlisted by the caller) */
  env: Record<string, string>;
  cpus: number;
  memoryMb: number;
}

/** A live sandbox as the manager sees it. */
export interface SandboxHandle {
  containerName: string;
  /** http://127.0.0.1:<assignedHostPort> — null until the port is known */
  baseUrl: string | null;
}

/** The sandbox provider port. Docker is today's only implementation; a remote
 * provider slots in here without touching the manager or the node kind. */
export interface SandboxHost {
  /** Create + start the container. Resolves once started (NOT healthy — the
   * manager polls health). Throws SandboxError('unavailable') when the docker
   * CLI is missing and SandboxError('create_failed') on a docker failure. */
  create(spec: SandboxSpec, containerName: string): Promise<SandboxHandle>;
  status(containerName: string): Promise<'running' | 'exited' | 'missing'>;
  /** Run a command inside the container. Never receives a capability token. */
  exec(
    containerName: string,
    command: string[],
    opts?: { timeoutMs?: number; env?: Record<string, string> }
  ): Promise<ExecResult>;
  logs(containerName: string, tail: number): Promise<string>;
  restart(containerName: string): Promise<void>;
  /** Best-effort teardown: stop + rm + network rm. Never throws. */
  destroy(containerName: string): Promise<void>;
}
```

Create `lib/engine/runtime/sandboxes/types/sandboxTypes.ts` with `SandboxSpec`/`SandboxHandle` **re-exported from the port module** (define them in exactly one place — the port file — and re-export here if the sandbox folder needs them; pick the port file as the single home) plus:

```ts
export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number | null;
}

/** What SandboxManager.ensureNodeSandbox returns. */
export interface SandboxBinding {
  sandboxId: string;
  containerName: string;
  baseUrl: string | null;
  /** true when an existing healthy sandbox was adopted instead of created */
  reused: boolean;
}
```

Resolve the import direction so there is no cycle: `sandboxTypes.ts` holds ALL type definitions; `ports/sandboxHost.ts` imports them. (If you find existing ports define their types inline, follow the ports file style instead — one home either way, no duplication.)

Create `lib/engine/errors/sandboxError.ts` (read `lib/engine/errors/outputContractError.ts` first and mirror its shape):

```ts
import 'server-only';

export type SandboxErrorCode =
  | 'unavailable' // docker CLI missing / daemon down
  | 'quota' // MAX_CONCURRENT_SANDBOXES reached
  | 'create_failed'
  | 'health_timeout' // app never became healthy
  | 'not_found'; // no sandbox for this node

export class SandboxError extends Error {
  readonly code: SandboxErrorCode;
  constructor(code: SandboxErrorCode, message: string) {
    super(message);
    this.name = 'SandboxError';
    this.code = code;
  }
}
```

**Done when**: typecheck passes; no behavior changed anywhere.

---

## Phase 1 — Sandbox runtime (docker host, store, manager, sweeper)

### Task 1.1 — `dockerCli` util

**Files**: create `lib/engine/runtime/sandboxes/utils/dockerCli.ts`. **Reference**: read `lib/engine/nodes/kinds/script/utils/exec.ts` (the `runProcess` helper) and mirror its execa usage, timeout handling, and result mapping.

Spec:

- Export `export const runDocker = async (args: string[], opts: { timeoutMs: number }): Promise<…>` — a named arrow export that runs `docker` with `args` via execa (promise API), captures stdout/stderr (trim trailing newlines), enforces `timeoutMs` by killing the process, and returns `{ exitCode, stdout, stderr, timedOut, durationMs }`.
- When the binary is missing (execa `ENOENT` / `commandNotFound`), throw `new SandboxError('unavailable', 'docker CLI not found. Install Docker to run sandbox nodes')`.
- Non-zero exit does **not** throw — callers decide. Only throwing case: binary missing. (A `docker` daemon-down error surfaces as non-zero exit with stderr; callers wrap it in `SandboxError('create_failed', …)` where appropriate.)
- Export a second seam for tests: the module must be testable without docker — accept an injectable runner. Simplest shape: `export const runDockerWith = (spawn: typeof runDockerSpawn) => …` is overkill; instead make `DockerSandboxHost` take `runDocker` as a constructor param with the real function as the default (Task 1.2). Keep `dockerCli.ts` pure-exec.

**Tests**: `dockerCli.test.ts` — mock execa (follow how existing tests mock execa; search `vi.mock` + `execa` in `lib/engine/nodes/kinds/script/` tests). Assert: missing binary → `SandboxError` code `unavailable`; success returns trimmed stdout; timeout sets `timedOut`.

### Task 1.2 — `DockerSandboxHost`

**Files**: create `lib/engine/runtime/sandboxes/dockerSandboxHost.ts`.

Spec — implements `SandboxHost`. Constructor: `constructor(private readonly docker: typeof runDocker = runDocker)`. Class doc comment must state the security contract:

- **Never mount the docker socket.** The only bind-mount is `spec.worktreeDir` at `/workspace` (rw, `-w /workspace`).
- Publish ports on `127.0.0.1` only (`-p 127.0.0.1::<containerPort>` — empty host port = docker assigns). Never expose on other interfaces.
- Resource limits on every run: `--cpus`, `--memory`, `--pids-limit`, `--init`.
- One docker network per sandbox: `<containerName>-net`, created before run and removed on destroy.
- **No secrets in env**: `spec.env` is the caller's allowlisted set; the capability token never reaches this layer.

Concrete commands (build args arrays — never a shell string):

- `create`: network `docker network create <name>-net`; then
  ```
  docker run -d --name <name> --network <name>-net --init
    --cpus <spec.cpus> --memory <spec.memoryMb>m --pids-limit <SANDBOX_PIDS_LIMIT>
    -v <worktreeDir>:/workspace -w /workspace
    -p 127.0.0.1::<spec.containerPort>
    [-e K=V …]
    <spec.image> <runCommand…>
  ```
  Then `docker port <name> <containerPort/tcp>` → parse the first line (`127.0.0.1:NNNNN`) → `baseUrl = http://127.0.0.1:NNNNN`. Return the handle. On any non-zero exit of `docker run`, run best-effort `destroy` and throw `SandboxError('create_failed', stderr head)`.
- `installCommand` support: when non-null, run `docker exec` of it right after `docker run`, ignoring failure except capturing stderr into the returned… — **simplification: fold install into the container's command chain instead**: `docker run … <image> sh -lc "<install> && <runCommandJoined>"`. Build the `sh -lc` string by joining `spec.installCommand` and `spec.runCommand` with `&&`; never shell-interpolate anything else (the config author owns these strings, same trust level as the script node).
- `status`: `docker inspect -f {{.State.Status}} <name>` → map `running`→`running`, other states→`exited`, "No such object"→`missing` (inspect exit 1 + that stderr message).
- `exec`: `docker exec -w /workspace [-e K=V…] <name> <command…>` with `opts.timeoutMs ?? SANDBOX_EXEC_MAX_TIMEOUT_MS`… note the tool schema caps timeouts; this layer just executes. Env passed through `exec` opts.
- `logs`: `docker logs --tail <tail> <name>` → stdout string.
- `restart`: `docker restart <name>`.
- `destroy`: `docker rm -f <name>` then `docker network rm <name>-net`, both best-effort (`.catch(() => undefined)`); never throws.

**Tests**: `dockerSandboxHost.test.ts` — inject a fake `docker` fn recording args. Assert: `create` passes `--init`, cpus/memory/pids limits, the bind-mount, `127.0.0.1::` port publish, and parses `docker port` output into `baseUrl`; `destroy` never throws even when the fake rejects; `status` maps the three cases; install+run are joined with `&&`.

### Task 1.3 — `SandboxStore`

**Files**: create `lib/engine/runtime/sandboxes/sandboxStore.ts`. **Reference**: `lib/engine/nodes/kinds/pipeline/gateProgressStore.ts` for the store style; Prisma calls directly like `worktreeRemover.ts` does.

```ts
export class SandboxStore {
  async create(params: { flowId: string; nodeId: string; handle: string; spec: Record<string, unknown> }): Promise<SandboxRow>
  async forNode(nodeId: string): Promise<SandboxRow | null>       // latest by createdAt desc
  async markStatus(id: string, status: SandboxStatusValue, patch?: { baseUrl?: string | null; error?: string | null }): Promise<void>
  async activeCount(): Promise<number>                            // status in [provisioning, running]
  async listStale(): Promise<SandboxRow[]>                        // status in [provisioning, running, destroying]
}
```

- Use `db.prisma.sandbox.*` (import `db` from `lib/db/app`). Zod-validate every read through `SandboxRow.parse` (row shape from DB is snake→camel mapped by Prisma; validate anyway, loudly).
- No raw SQL anywhere (architecture test `noRawSqlOutsideContainment` will fail you).

**Tests**: `sandboxStore.test.ts` — mirror the DB-touching test setup used by a neighboring store test (search for how existing tests stub `db.prisma` — e.g. `worktreeManager.test.ts` or `planStore.test.ts` — and copy that approach). Assert the five methods' shapes and that `forNode` returns the newest row.

### Task 1.4 — `SandboxManager` (the facade)

**Files**: create `lib/engine/runtime/sandboxes/sandboxManager.ts`. **Reference**: read `lib/engine/runtime/worktreeLifecycle/worktreeManager.ts` in full first — this class is its structural analog (ensure/reuse semantics, event emission, loud failure, no fallback).

```ts
export class SandboxManager {
  constructor(
    private readonly host: SandboxHost = new DockerSandboxHost(),
    private readonly store: SandboxStore = new SandboxStore()
  ) {}

  /** Ensure a live, healthy sandbox for THIS node. Idempotent: a running
   *  container is adopted (reused=true); a provisioning row with a live
   *  container finishes its health check (crash adoption); anything else is
   *  destroyed and re-created. Throws SandboxError('quota') past the cap. */
  async ensureNodeSandbox(params: {
    ctx: FlowCtx;
    nodeId: string;
    spec: SandboxSpec;
    healthPath: string;
    healthTimeoutMs: number;
  }): Promise<SandboxBinding>

  /** The node's live sandbox row, or null. Tools resolve through this. */
  async sandboxForNode(nodeId: string): Promise<SandboxRow | null>

  async execInNode(params: { ctx: FlowCtx; nodeId: string; command: string[]; opts?: { timeoutMs?: number; env?: Record<string, string> } }): Promise<ExecResult>

  async logsForNode(nodeId: string, tail: number): Promise<string>

  /** Restart the container (fix loop). */
  async restartNode(nodeId: string): Promise<void>

  /** Destroy the node's sandbox and terminal the row. Idempotent, never throws. */
  async destroyNodeSandbox(nodeId: string, opts?: { reason?: string }): Promise<void>

  /** Flow terminal / flow deletion hook. */
  async destroyFlowSandboxes(flowId: string, opts?: { reason?: string }): Promise<void>
}
```

Behavior details:

- `ensureNodeSandbox` sequence: (1) `store.forNode` → if status `running` and `host.status(handle) === 'running'`, still probe health once (the app may have crashed); healthy → return reuse; unhealthy → destroy + recreate. (2) row `provisioning` + container running → adopt: health-check + mark `running`. (3) quota check `store.activeCount() >= MAX_CONCURRENT_SANDBOXES` → throw `SandboxError('quota', …)` BEFORE creating anything. (4) create row (status `provisioning`, spec snapshot in `spec`) → emit lifecycle event `sandbox provisioning (image <image>)…` → `host.create` → poll health. (5) health probe: `fetch(baseUrl + healthPath, { signal: AbortSignal.timeout(5_000) })` every `SANDBOX_HEALTH_POLL_MS` until `healthTimeoutMs` elapses; 2xx/3xx = healthy → `markStatus(running, { baseUrl })` + event `sandbox ready at <baseUrl>`; timeout → `destroyNodeSandbox` + throw `SandboxError('health_timeout', …)`. Every event: `db.emitEvent(ctx.flow.id, nodeId, EVENT_KIND.LIFECYCLE, message, data)` (read `lib/engine/runtime/worktreeLifecycle/worktreeActivity.ts` for the event-data shape neighbors use).
- All destroy paths: `markStatus(destroying)` → `host.destroy(handle)` → `markStatus(done)` (or `failed` with the error). `host.destroy` never throws; row transitions always complete.
- `execInNode` / `logsForNode` / `restartNode`: resolve `sandboxForNode`; null or status ≠ `running` → throw `SandboxError('not_found', …)`.

**Composition**: export a process-pinned instance — a barrel `index.ts` is BANNED. Mirror the exact pattern of `lib/engine/runtime/worktreeLifecycle.ts` (read it — it pins the manager instance behind a module const) with a new `lib/engine/runtime/sandboxes/sandboxRuntime.ts`:

```ts
import 'server-only';
import { SandboxManager } from './sandboxManager';
/** Process pin — see worktreeLifecycle.ts for the rationale (one instance, no module-graph copies). */
export const sandboxManager = new SandboxManager();
```

**Tests**: `sandboxManager.test.ts` with a `FakeSandboxHost` (in-test class implementing `SandboxHost`) + store against a stubbed `db` (copy the stubbing approach from `worktreeManager.test.ts`). Cases: reuse of a healthy running sandbox; adopt of provisioning+live; destroy+recreate of an unhealthy one; quota throws before creating; health timeout destroys and throws with code `health_timeout`; destroy is idempotent (second call no-ops).

### Task 1.5 — Sweeper + wiring into startup and flow teardown

**Files**: create `lib/engine/runtime/sandboxes/sandboxSweeper.ts`. **Reference**: read `lib/engine/runtime/worktreeLifecycle/worktreeSweeper.ts` and mirror its structure.

Spec:

- `export class SandboxSweeper` with `async sweepSandboxes(): Promise<void>`: list stale rows; for each, check the node/flow: if the node row no longer exists, or the node status is not `running`, or the flow is in a terminal status → destroy the container + mark the row terminal (`done`, error note `swept: <reason>`). A row whose node is still `running` and whose container answers `host.status === 'running'` is left alone (an in-flight verify across a server restart is adopted by the retry, and the row is the durable truth).
- Wire it: find where `worktreeManager.sweepWorktrees()` is called at startup (grep `sweepWorktrees(`) and call `sandboxSweeper.sweepSandboxes()` beside it, through the same lazy-start path.
- Flow teardown: grep `removeFlowWorktree(` call sites that fire on flow terminal/deletion and add `sandboxManager.destroyFlowSandboxes(flowId, { reason })` beside them. Keep changes minimal — one line per call site, mirroring the existing error handling around it.

**Tests**: `sandboxSweeper.test.ts` — stale row with missing node is destroyed; stale row with `running` node and live container survives; terminal flow's rows are destroyed.

**Done when (Phase 1)**: `npm run check` and `npm run build` pass; nothing user-visible changed yet.

---

## Phase 2 — The `verify` node kind (script mode)

### Task 2.1 — `VerifyDefSchema`

**Files**: modify `lib/engine/nodes/schemas/declarativeSchemas.ts`.

Add beside `ScriptDefSchema` (keep the same comment style — each field documented):

```ts
export const VerifyDefSchema = z.looseObject({
  /** docker image the repo runs in, e.g. "node:22" */
  image: z.string().min(1).default('node:22'),
  /** deps install run inside the container BEFORE the app (empty = skip) */
  install_command: z.string().default(''),
  /** how the app starts inside the container, in /workspace (the flow worktree) */
  run_command: z.string().min(1).default('npm run dev'),
  /** container port the app listens on */
  app_port: z.number().int().min(1).max(65535).default(3000),
  /** path polled until it answers 2xx/3xx */
  health_path: z.string().default('/'),
  /** how long the app may take to become healthy */
  health_timeout_ms: z.number().int().positive().default(SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT),
  /** the verification command — the author's logic, run inside the container */
  verify_command: z.string().default(''),
  /** overall node deadline (provisioning + health + verify) */
  timeout_ms: z.number().int().positive().default(SANDBOX_TIMEOUT_MS_DEFAULT),
  /** env var NAMES passed into the container from the server env (allowlist, same rule as script env) */
  env: z.array(z.string()).default([]),
  /** JSON Schema the verify report must satisfy (validates the `report` output field) */
  output_schema: z.unknown().optional().default(null),
  /** bounded fix-agent budget on failure (0 = watch mode: record and advance) */
  max_fix_attempts: z.number().int().min(0).max(5).default(0),
  effects: DeclarativeEffectsSchema,
  needs: z.array(z.enum(NEEDABLE_FACTS)).default([]),
});
export type VerifyDef = z.infer<typeof VerifyDefSchema>;
```

Import the two limits constants from `lib/engine/runtime/sandboxes/constants/sandboxLimits.ts`. (`z.looseObject` on purpose — same as script/agent kinds; unknown keys tolerated.)

### Task 2.2 — Extract the output-schema contract helper

**Files**: create `lib/engine/nodes/shared/outputSchemaContract.ts`; modify `lib/engine/nodes/kinds/script/schema.ts` to import from it instead of defining locally.

`scriptOutputContract` (currently in the script kind's `schema.ts`) converts a declared `output_schema` (TS-lite members or JSON Schema) into a Zod contract. Extract it verbatim into the shared module (named arrow export), have script's `schema.ts` re-export it for its existing importers so no other file changes, and write a small test beside it copying the cases from the script schema tests.

**Done when**: `npm run test` passes with zero script-node test changes (the extraction is behavior-identical).

### Task 2.3 — Verify node schema + constants

**Files**: create `lib/engine/nodes/kinds/verify/constants/verifyVocabulary.ts` and `lib/engine/nodes/kinds/verify/schema.ts`.

`constants/verifyVocabulary.ts`:

```ts
import 'server-only';

/** Durable progress artifact kind (artifact meta = VerifyProgress, the GateProgressStore precedent). */
export const VERIFY_PROGRESS_ARTIFACT = 'verify_progress';
/** The report artifact kind. */
export const VERIFY_REPORT_ARTIFACT = 'verify_report';
```

`schema.ts` — mirror `lib/engine/nodes/kinds/pipeline/schema.ts` + the script kind's schema:

- `VerifyRunInput = z.looseObject({ branchName: z.string().optional() })` (the engine seeds inherited upstream output; `input_map` overlays).
- `VerifyProgressSchema = z.object({ phase: z.enum(['provisioning', 'verifying']), deadlineAt: z.number().nullable(), lastEvent: z.string().nullable() })` — persisted as `VERIFY_PROGRESS_ARTIFACT` meta.
- `VerifyOutputSchema = z.object({ passed: z.boolean(), sandboxId: z.string(), baseUrl: z.string().nullable(), report: z.record(z.string(), z.unknown()) })` — the node's persisted `output` contract.
- `verifyReportContract = (declared: unknown, label: string) => …` — thin wrapper over the Task 2.2 shared helper for the `report` field.

### Task 2.4 — `VerifyTemplateNode`

**Files**: create `lib/engine/nodes/kinds/verify/verifyNode.ts`. **References — read all three first**: `lib/engine/nodes/kinds/script/scriptNode.ts` (the run/contract/recovery shape to mirror), `lib/engine/nodes/kinds/pipeline/gateWaitLoop.ts` (deadline + heartbeat discipline), `lib/engine/nodes/shared/declarativeNode.ts` (the base class).

Class shape:

```ts
export class VerifyTemplateNode extends DeclarativeNode<VerifyDef> {
  readonly promptKeys = [] as const;          // script mode runs no agent
  readonly order = 1004;                       // after script's 1003
  override readonly retryable = true;
  override readonly inheritsParentInput = true;
  readonly inputSchema = VerifyRunInput;
  readonly outputSchema = VerifyOutputSchema;
  override readonly configFields = [ /* see below */ ];
  declare readonly def: VerifyDef;
  // agentTools(): returns the sandbox trio + read_flow_state + report_failure (Phase 3 wires the executors;
  // declaring them now means Phase 4's fix runs are already authorized)
  override agentTools(): ToolDescriptor[] { … }
  async run(ctx, rawInput, config): Promise<RunOutcome> { … }
  async recover(_ctx, _node, result, _note): Promise<RecoveryResult> { … }
}
```

`configFields` (the auto-generated form; mirror script node's entries including `EFFECTS_CONFIG_FIELD`): `image` (text), `install_command` (text), `run_command` (text), `app_port` (number), `health_path` (text), `health_timeout_ms` (number), `verify_command` (text, help: "runs inside the sandbox with the mapped input on stdin and in $DEVFLOW_INPUT; write the report JSON to $DEVFLOW_OUTPUT"), `timeout_ms` (number), `env` (text, help like script's), `output_schema` (ts_output, help like script's), `max_fix_attempts` (number).

`run()` — the full flow, mirroring scriptNode's error style (every failure = a `failed` RunOutcome with a clear message, never a thrown raw error except contract bugs):

1. `const cfg = this.runConfig(config)`. Empty `verify_command` → failed outcome: "no verify_command configured. Set one in the template editor".
2. `await this.markRunning(ctx, { …rawInput, mapped: true })`.
3. Resolve the worktree: `const branch = input.branchName ?? ctx.flow.mrBranch ?? this.ctxHelper.buildBranch(ctx)`; `const binding = await worktreeManager.ensureFlowWorktree(ctx, branch, { nodeId: node.id })`. Catch a throw → failed outcome with its message. If `binding.dir == null` → failed outcome: "verification sandboxes are local-mode only (cloud sandboxes are not supported yet)".
4. Load-or-arm progress: `progress = await progressStore.load(ctx)` (null → `fresh()` with `deadlineAt = Date.now() + cfg.timeout_ms`, persisted). Deadline already elapsed → failed outcome "verify timed out…".
5. Build the `SandboxSpec` from `cfg` + `binding.dir` (env: allowlist names from `cfg.env` out of `process.env` — same rule as script's `childEnv`, but do NOT add `DEVFLOW_INPUT/OUTPUT` here; those ride the exec call only).
6. `sandbox = await withHeartbeat(this.support, node.id, sandboxManager.ensureNodeSandbox({ ctx, nodeId: node.id, spec, healthPath: cfg.health_path, healthTimeoutMs: cfg.health_timeout_ms }))` — see Task 2.5.
7. Run the verify command inside: build `inputJson = JSON.stringify(rawInput ?? {})`; `const result = await withHeartbeat(this.support, node.id, sandboxManager.execInNode({ ctx, nodeId: node.id, command: ['sh', '-lc', cfg.verify_command], opts: { env: { DEVFLOW_INPUT: inputJson }, timeoutMs: remaining-deadline } }))`. Note: `$DEVFLOW_INPUT` is an env var on `docker exec`; ALSO write the input to a file and pass its path? **Keep it simple and mirror script**: pass `DEVFLOW_INPUT` (env) and `DEVFLOW_OUTPUT=/tmp/devflow-verify-output.json` (env). stdin is not piped through `docker exec` in v1 — the env var is the channel. Emit a log event with the exit code + stdout/stderr tails (mirror scriptNode's emit).
8. Read the report: `sandboxManager.execInNode(… ['cat', '/tmp/devflow-verify-output.json'])` → if non-empty, `JSON.parse` (bad JSON → `OutputContractError` path exactly like scriptNode); missing/empty file → the script produced nothing (report `{}` — and if `cfg.output_schema` was declared, that's a contract violation, mirror script's rule; if not declared, publishing `{}` with `passed` still allowed — **the report field is always `{}` when no file**: the declared schema governs whether that's valid).
9. Verdict: `timedOut` → failed "verify command exceeded the timeout and was killed"; `exitCode !== 0` → failed outcome, message includes stderr head (script node's `headLines`/`firstLines` helpers — import from `../../script/utils/exec`), `passed: false`; else `passed: true`.
10. `finally`: `await sandboxManager.destroyNodeSandbox(node.id, { reason })` — always destroy, success or failure, before returning the outcome.
11. Success: `applyOutcome(ctx, { status: 'done', output: { passed: true, sandboxId, baseUrl, report }, artifact: { kind: VERIFY_REPORT_ARTIFACT, content: JSON.stringify(report, null, 2), meta: { exitCode } }, event: '<label> verification passed', reply: summary })`. The declared `output_schema` validates `report` — use the Task 2.3 `verifyReportContract` as `opts.outputSchema` is NOT how it works; instead validate `report` yourself before `applyOutcome` (parse against the converted contract; on ZodError → the `OutputContractError` path mirroring scriptNode) and let `VerifyOutputSchema` validate the envelope.

`recover()` — mirror scriptNode: any status other than a provable terminal → `{ kind: 'manual', reason: 'the verify run did not finish. Retry re-runs the verification (the sandbox is adopted or re-created)' }`. Never attempt recovery tricks; the ensure idempotency makes retry cheap.

Registration at the bottom of the file, exactly like scriptNode's:

```ts
declarativeKindRegistry.register(
  'verify',
  VerifyDefSchema,
  (row, inst) => new VerifyTemplateNode(row, inst) as NodeDefinition<unknown, Record<string, unknown>>
);
```

And add the side-effect import to `lib/engine/nodes/declarativeWiring.ts`: `import './kinds/verify/verifyNode';`.

### Task 2.5 — `withHeartbeat` util

**Files**: create `lib/engine/runtime/sandboxes/utils/withHeartbeat.ts` (it serves the sandbox runtime's node-kind callers; place it there).

```ts
import 'server-only';
import type { NodeSupport } from '../../nodes/shared/nodeSupport';

/** Keep a node's lease alive across a long await: the reconciler treats an
 *  expired lease as a dead claim (Invariant 2), so provisioning/verify waits
 *  re-extend on an interval — the GateWaitLoop's per-cycle heartbeat, lifted. */
export const withHeartbeat = async <T>(
  support: NodeSupport,
  nodeId: string,
  work: Promise<T>,
  intervalMs = 15_000
): Promise<T> => {
  const timer = setInterval(() => void support.heartbeatLeases(nodeId, null), intervalMs);
  try {
    return await work;
  } finally {
    clearInterval(timer);
  }
};
```

**Test**: fake timer test (follow an existing `vi.useFakeTimers` test in the repo — search `useFakeTimers`) asserting `heartbeatLeases` fires at the interval and stops after resolution/rejection.

### Task 2.6 — Kind plumbing (unions and parser)

**Files**: grep for `'script'` inside `lib/engine/**` and `lib/db/**` and add `'verify'` beside it in every closed union/switch that enumerates template kinds. Known spots:

1. `lib/engine/nodes/shared/declarativeRunConfig.ts` — `DeclarativeTemplateKind` type: add `| 'verify'`.
2. `lib/engine/nodes/declarativeConfigParser.ts` — add `case 'verify': return VerifyDefSchema.parse(config ?? {}) as unknown as Record<string, unknown>;` (mirror the `script` case; import `VerifyDefSchema`).
3. `lib/db/rows.ts` — `NodeTemplateRow.kind` union (done in Task 0.2).
4. `prisma/schema.prisma` — `NodeTemplateKind` (done in Task 0.1).
5. Any type in `lib/engine/nodes/declarativeRegistry/types/` that enumerates kinds — mirror.

Do NOT add `verify` to `NODE_KEYS` (built-in SDLC chain only) or to any UI switch — declarative kinds need neither.

### Task 2.7 — Node tests

**Files**: create `lib/engine/nodes/kinds/verify/verifyNode.test.ts`. **Reference**: read `lib/engine/nodes/kinds/script/scriptNode.env.test.ts` (the script kind's test — note it is named for what it covers) and `lib/engine/nodes/kinds/pipeline/gateFixRunner.test.ts` for the harness/stubbing style.

Cases (inject a fake `SandboxManager` and a fake `worktreeManager.ensureFlowWorktree` by the same seams scriptNode tests use):

1. No `verify_command` → failed outcome naming the config.
2. Cloud mode (`binding.dir === null`) → failed outcome naming local-only.
3. Happy path: sandbox ensured with the spec built from config; verify command exec'd with `DEVFLOW_INPUT`/`DEVFLOW_OUTPUT` env; report cat'd and parsed; `done` outcome carries `{ passed: true, sandboxId, report }`; sandbox destroyed even on success (assert destroy called).
4. Verify command exits non-zero → failed outcome with `passed: false` and stderr in the message; sandbox still destroyed.
5. Verify command times out → failed outcome; sandbox destroyed.
6. Report file with invalid JSON → the `OutputContractError` path (typed event + failed outcome).
7. Report present but no declared `output_schema` → failed outcome mirroring script's publishing rule.
8. Report violating the declared schema → typed `output_contract_violation` event + failed outcome.
9. Deadline already elapsed on resume → failed "timed out" outcome without provisioning.
10. `recover()` → always `manual` with the retry reason.

**Done when (Phase 2)**: `npm run check` + `npm run build` pass; a template author can create a `verify` node in the template editor (kind `verify`), and running it against a local repo with docker provisions a sandbox, runs the command, and publishes the outcome.

---

## Phase 3 — Agent tools (`sandbox_exec`, `sandbox_logs`, `sandbox_http`)

### Task 3.1 — Vocabulary

**Files**: modify `lib/engine/agentTools/constants/agentTools.ts`.

Add to `AGENT_TOOL` (keep the comment style):

```ts
/** Run a shell command inside this node's live sandbox. */
SANDBOX_EXEC: 'sandbox_exec',
/** Tail this node's sandbox logs (the app's stdout/stderr). */
SANDBOX_LOGS: 'sandbox_logs',
/** One HTTP call against this node's running app. */
SANDBOX_HTTP: 'sandbox_http',
```

Add the three to `AGENT_TOOL_NAMES` and `AGENT_TOOL_DESCRIPTORS` (descriptors are prompt-facing — write them like the existing ones: name, payload shape, when to use):

```ts
[AGENT_TOOL.SANDBOX_EXEC]: {
  name: AGENT_TOOL.SANDBOX_EXEC,
  description:
    'sandbox_exec: {"command": "npm run test:e2e"} runs a shell command inside this node's live sandbox (cwd /workspace). Output is capped. Use it to reproduce, inspect, and re-check — never claim a result you did not observe.',
},
[AGENT_TOOL.SANDBOX_LOGS]: {
  name: AGENT_TOOL.SANDBOX_LOGS,
  description:
    'sandbox_logs: {"tail": 100} returns the sandbox app's recent stdout/stderr.',
},
[AGENT_TOOL.SANDBOX_HTTP]: {
  name: AGENT_TOOL.SANDBOX_HTTP,
  description:
    'sandbox_http: {"method": "GET", "path": "/api/health"} makes one HTTP call against the app running in this node's sandbox. Use it to check real behavior, not assumptions.',
},
```

### Task 3.2 — Call schema + call type

**Files**: modify `lib/engine/agentTools/schemas/agentToolCalls.ts` (add union cases) and `lib/engine/agentTools/types/tools.ts` (add the optional payload fields to `AgentToolCall`, mirroring how `stepIds`/`reason`/`branchName` are declared).

Union cases (import the limits from `constants/sandboxLimits.ts`):

```ts
z.object({
  tool: z.literal(AGENT_TOOL.SANDBOX_EXEC),
  command: z.string().min(1).max(4000),
  timeoutMs: z.number().int().positive().max(SANDBOX_EXEC_MAX_TIMEOUT_MS).optional(),
}),
z.object({
  tool: z.literal(AGENT_TOOL.SANDBOX_LOGS),
  tail: z.number().int().min(1).max(SANDBOX_LOGS_MAX_TAIL).default(SANDBOX_LOGS_DEFAULT_TAIL),
}),
z.object({
  tool: z.literal(AGENT_TOOL.SANDBOX_HTTP),
  method: z.enum(HTTP_METHODS).default('GET'),
  path: z.string().regex(/^\//, 'path must start with /'),
  headers: z.record(z.string(), z.string()).default({}),
  body: z.string().max(32_000).nullable().default(null),
  timeoutMs: z.number().int().positive().max(SANDBOX_HTTP_MAX_TIMEOUT_MS).optional(),
}),
```

(`HTTP_METHODS` already exists in `lib/engine/constants/declarative.ts`.)

### Task 3.3 — Executors

**Files**: create one class per file in `lib/engine/agentTools/tools/`: `sandboxExecTool.ts`, `sandboxLogsTool.ts`, `sandboxHttpTool.ts`. **Reference**: `lib/engine/agentTools/tools/readFlowStateTool.ts` — the executor shape (readonly `name` + `description` from the descriptors, `execute(auth, call)`).

All three share one resolution rule — put it in a tiny shared helper `lib/engine/agentTools/utils/sandboxForNode.ts`:

```ts
export const sandboxForNode = async (manager: SandboxManager, auth: AgentToolAuth): Promise<SandboxRow> => {
  const sandbox = await manager.sandboxForNode(auth.nodeId);
  if (!sandbox || sandbox.status !== SANDBOX_STATUS.RUNNING) {
    throw new NotFoundError('sandbox', auth.nodeKey);
  }
  return sandbox;
};
```

Note the security property to document in each class: `AgentToolService.authenticate` already proved the caller's attempt owns THIS node; binding tools to `auth.nodeId` means an agent can only ever reach its own node's sandbox — never another node's, never another flow's.

- `SandboxExecTool.execute` → resolve sandbox → `manager.execInNode({ ctx-less direct host call })`… the tools have no `FlowCtx`; add a manager method that takes `nodeId` only (the `sandboxForNode`/host layer already works off the row — if Task 1.4's `execInNode` demands `ctx`, refactor its signature now to `{ nodeId, command, opts }` and let the node kind build events itself; tools must not need a ctx). Command: `['sh', '-lc', call.command]`, timeout from `call.timeoutMs`. Return `{ exitCode, stdout (capped SANDBOX_EXEC_OUTPUT_CAP), stderr (capped), timedOut }`.
- `SandboxLogsTool.execute` → `manager.logsForNode(sandbox.nodeId ?? auth.nodeId, call.tail)` — hmm, logsForNode resolves by nodeId again; pass `auth.nodeId`, cap the returned string at `SANDBOX_LOGS_CAP`. Return `{ logs }`.
- `SandboxHttpTool.execute` → `fetch(sandbox.baseUrl + call.path, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(call.timeoutMs ?? 10_000) })` → `{ status, ok: status >= 200 && status < 400, body: (await res.text()).slice(0, SANDBOX_HTTP_BODY_CAP) }`. Null `baseUrl` → `SandboxError('not_found', …)`. Never follow into another origin (redirect: manual) — the app is the only target.

**Registration**: modify `lib/composition/container.ts` — build `const sandboxManager = new SandboxManager();` before the tool registry (import from `lib/engine/runtime/sandboxes/sandboxRuntime` pin OR construct inline in `createEngineParts` — follow how neighboring singletons in that file are built; prefer constructing it inside `createEngineParts` so tests get fresh instances), then:

```ts
agentToolRegistry.register(new SandboxExecTool(sandboxManager));
agentToolRegistry.register(new SandboxLogsTool(sandboxManager));
agentToolRegistry.register(new SandboxHttpTool(sandboxManager));
```

Add the three to `engineParts`'s return type + object (there is an `agentToolRegistry` exposure precedent).

### Task 3.4 — Verify node allowlist

**Files**: modify `lib/engine/nodes/kinds/verify/verifyNode.ts` — implement `agentTools()` returning descriptors for `READ_FLOW_STATE`, `REPORT_FAILURE`, `SANDBOX_EXEC`, `SANDBOX_LOGS`, `SANDBOX_HTTP` (pull from `AGENT_TOOL_DESCRIPTORS`, like `AGENT_TOOL_SETS.build` composes its list). `declaredAgentTools()` stays the default (null) — the kind's allowlist governs. Add the doc comment: script-mode runs call no tools themselves; the allowlist exists for the fix runs (Phase 4) and any future agent-mode verification.

### Task 3.5 — Tool tests

**Files**: `sandboxExecTool.test.ts`, `sandboxLogsTool.test.ts`, `sandboxHttpTool.test.ts`, plus cases in the existing `agentToolService.test.ts` style (read it first). Cases: exec resolves only the auth node's running sandbox (wrong/missing sandbox → `NotFoundError`); output capping applied; logs honors tail + cap; http rejects a path not starting with `/` at the schema layer (test the schema, not the executor); http caps body; `redirect: 'manual'` asserted via fetch mock.

**Done when (Phase 3)**: `npm run check` + build pass; an agent run on a verify node whose sandbox is live can call the three tools through `POST /api/flows/[id]/nodes/[nodeKey]/agent-tools` and every call lands as a `tool` event in the activity feed (the service already emits that — no new code).

---

## Phase 4 — Fix loop (agent reproduction inside the failed sandbox)

### Task 4.1 — Fix prompt template

**Files**: create `lib/engine/nodes/kinds/verify/promptTemplate.ts`; modify `lib/engine/prompts/promptDefaults.ts`. **Reference**: read `lib/engine/nodes/kinds/pipeline/promptTemplate.ts` and `lib/engine/prompts/promptDefaults.ts` first — AGENTS §3.2: the template is authored in the node's folder and merely registered by `promptDefaults`.

- Key: `VERIFY_FIX_PROMPT_KEY = 'verify_fix'` (add to `constants/verifyVocabulary.ts`).
- Template vars the runner provides: `run.branch`, `sb.baseUrl`, `sb.report` (the failed report JSON), `sb.verifyCommand`, `dev.message`. The template's editable body instructs: reproduce using the sandbox tools, fix in the worktree, restart the app, re-run the verify command. Engine-authored behavioral rules live in locked contract blocks, never as a user-style "Rules" list (AGENTS §3.2).

### Task 4.2 — `VerifyFixRunner`

**Files**: create `lib/engine/nodes/kinds/verify/verifyFixRunner.ts`. **Reference**: read `lib/engine/nodes/kinds/pipeline/gateFixRunner.ts` in full — this is its structural analog. The wait loop owns the budget; the runner owns HOW one fix run happens.

```ts
export class VerifyFixRunner {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly runner: AgentRunner = agentRunner,
    private readonly ctxHelper: FlowContextHelper = flowCtxHelper
  ) {}

  async fix(args: {
    ctx: FlowCtx;
    node: NodeRow;
    branch: string | null;
    report: Record<string, unknown>;
    verifyCommand: string;
    baseUrl: string | null;
    attempt: number;
    maxFixAttempts: number;
    label: string;
  }): Promise<void>
}
```

Behavior mirrors GateFixRunner: build vars → resolve the prompt from `VERIFY_FIX_PROMPT_KEY` → emit lifecycle `verification failed. Fix run <attempt>/<max>` → `runner.executeRun(ctx, node.id, () => runner.startAgent(ctx, { prompt, mode: 'agent', name: '<label> fix <task.key>', startingRef: branch }), '<label> fix')` → on `RunSupersededError` return quietly → in one `support.transaction`: save the fix artifact (`ARTIFACT_KIND.FIX`, content = run result, meta `{ attempt }`) + usage artifact when present (mirror gateFixRunner exactly).

### Task 4.3 — The bounded retry loop inside `run()`

**Files**: modify `lib/engine/nodes/kinds/verify/verifyNode.ts`.

Extract the "run verify command + read report + verdict" block into a private method returning `{ passed, report, result }`. Then in `run()`:

```ts
let fixes = 0;
const maxFixAttempts = cfg.max_fix_attempts;
for (;;) {
  const attempt = await this.runVerifyCommand(…);          // steps 7–9 of Task 2.4
  if (attempt.passed) → success outcome (existing path)
  if (maxFixAttempts === 0) → watch mode: done outcome with passed:false… 
```

Watch mode decision (mirror the gate): `max_fix_attempts: 0` publishes a **done** outcome with `passed: false` and the report (the chain advances; the honest verdict rides the output). Budget ≥ 1: while `fixes < maxFixAttempts` → `fixes++`, persist `fixes` into the VerifyProgress artifact (the budget survives restarts — GateProgress precedent), run `VerifyFixRunner.fix(…)`, then `sandboxManager.restartNode(node.id)`, wait health again (`withHeartbeat` + the same probe sequence — add `manager.awaitNodeHealthy(nodeId, healthPath, timeoutMs)` in Phase 4 if ensure's health block isn't already factored into a reusable method; refactor it out rather than duplicating), re-run the verify command. Exhausted → failed outcome `verification still failing after <max> fix run(s)`. Every cycle: heartbeat (already inside the awaits), persist progress, emit lifecycle events.

**Tests** (extend `verifyNode.test.ts`): watch mode advances `done` with `passed:false`; budget runs exactly N fix cycles then fails; a fix cycle restarts the container and re-runs health + verify; the budget persists in the progress artifact; a `RunSupersededError` from a fix run ends the loop quietly (mirror gateFixRunner.test.ts's supersede case).

**Done when (Phase 4)**: `npm run check` + build pass; a failing verification with `max_fix_attempts: 2` spawns two fix agent runs that can call the sandbox tools, restart, and re-verify.

---

## Phase 5 — Definition of Done (global checklist)

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all pass.
- [ ] No raw SQL added anywhere (`tests/architecture/noRawSqlOutsideContainment.test.ts` passes untouched).
- [ ] No new dependencies in `package.json`.
- [ ] Every new service class (`DockerSandboxHost`, `SandboxStore`, `SandboxManager`, `SandboxSweeper`, the three tools, `VerifyFixRunner`, `VerifyTemplateNode`) and the `SandboxRow` mapper have tests.
- [ ] `classFilePurity` arch test passes (constants live in `constants/` files).
- [ ] The Prisma migration is committed; `lib/db/rows.ts` mappers updated in the same diff.
- [ ] Diff is focused: no unrelated reformatting; untouched files unchanged.
- [ ] PR description flags: the schema change (Sandbox model, `NodeTemplateKind.verify`), the local-only limitation, the known v1 caveat that host-installed native `node_modules` may conflict with the Linux container (mitigate with `install_command`), and that flow-scoped sandbox leases + remote providers are explicitly out of scope.
- [ ] Merge-back (Task I.5) completed: diff reviewed, branch merged to `main`, `.env` restored to the real DB, `prisma migrate deploy --config prisma7.config.ts` applied to `devflow`, `npm run check` green against the real DB, one verify node smoked end-to-end.

## 6. Out of scope (do not build)

- Remote/cloud sandbox providers (the `SandboxHost` interface is the seam — stop there).
- Flow-scoped sandbox leases for downstream nodes; push-based completion via the trigger gateway; a `sandboxes` UI panel; a quota setting; docker-compose topologies (sidecar DBs) — the spec carries a single image + one app port in v1.

## 7. Read-before-write reference table

| File you will create/modify | Read this first |
|---|---|
| `scripts/db/clone-db.mjs` | `scripts/db/migrate-test-db.mjs` + `scripts/init-prod-db.mjs` (both, in full) |
| `lib/engine/runtime/sandboxes/utils/dockerCli.ts` | `lib/engine/nodes/kinds/script/utils/exec.ts` |
| `lib/engine/runtime/sandboxes/dockerSandboxHost.ts` | same, plus `lib/engine/ports/gitHost.ts` (port style) |
| `lib/engine/runtime/sandboxes/sandboxStore.ts` | `lib/engine/nodes/kinds/pipeline/gateProgressStore.ts` |
| `lib/engine/runtime/sandboxes/sandboxManager.ts` | `lib/engine/runtime/worktreeLifecycle/worktreeManager.ts` (in full) |
| `lib/engine/runtime/sandboxes/sandboxSweeper.ts` | `lib/engine/runtime/worktreeLifecycle/worktreeSweeper.ts` |
| `lib/engine/nodes/kinds/verify/verifyNode.ts` | `lib/engine/nodes/kinds/script/scriptNode.ts` (in full), `…/pipeline/gateWaitLoop.ts`, `…/shared/declarativeNode.ts` |
| `lib/engine/agentTools/tools/sandbox*Tool.ts` | `lib/engine/agentTools/tools/readFlowStateTool.ts`, `…/agentToolService.test.ts` |
| `lib/engine/nodes/kinds/verify/promptTemplate.ts` | `lib/engine/nodes/kinds/pipeline/promptTemplate.ts`, `lib/engine/prompts/promptDefaults.ts` |
| `lib/engine/nodes/kinds/verify/verifyFixRunner.ts` | `lib/engine/nodes/kinds/pipeline/gateFixRunner.ts` (in full) |
| `lib/db/rows.ts` addition | the `WorktreeRemovalRow` + `NodeTemplateRow` blocks in the same file |
