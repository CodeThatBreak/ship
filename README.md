<div align="center">

<img src="app/icon.svg" width="80" height="80" alt="DevFlow" />

# DevFlow

**One screen for a developer's whole SDLC — powered by Cursor agents.**

Task → Plan → Build → Merge Request → CI/CD → AI Review → Comment resolution

[![Node](https://img.shields.io/badge/node-%E2%89%A522.13-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Postgres](https://img.shields.io/badge/Postgres-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white)](https://www.prisma.io)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

</div>

---

DevFlow turns a ticket into a merged, reviewed pull request — with humans in the loop only where you want them. It reads assigned issues from Jira (or any registered task provider), has a Cursor agent draft an implementation plan, build it on a branch, open a GitLab MR, wait for green CI (fixing failures itself), run an AI review, and resolve every open comment — all orchestrated from a single flow screen with a live workflow graph, in-screen diff review, and a unified chat panel.

Everything is pluggable: git hosts, agent runners, and task providers are adapters behind engine-side ports — adding one is a single adapter file + one `register()` line. Beyond the built-in SDLC loop, **flow templates** let you compose built-in and custom nodes (agent, decision, HTTP, script) into your own automated workflows, edited visually or as YAML.

<!-- Screenshot of the flow cockpit with the Plan node selected. -->

![DevFlow flow cockpit — workflow graph, plan version history, editable checklist, and the node chat rail](docs/assets/flow-screen.png)

## Table of contents

- [How it works](#how-it-works)
- [Features](#features)
- [Quickstart](#quickstart)
- [Configuration](#configuration)
- [Using it](#using-it)
- [Extending DevFlow](#extending-devflow)
- [Architecture](#architecture)
- [Demos](#demos)
- [Documentation](#documentation)

## How it works

DevFlow is a **template-driven workflow engine**. A template is a graph of nodes wired by edges: each node has a start mode (`auto`, `manual`, `debounced`), a join mode, and an independent approval gate; edges are plain `next`, loop-backs, or labelled decision branches (JSONata expression, manual pick, or agent classifier). Flows snapshot their template at creation, so editing a template never changes a flow that is already running.

The built-in **SDLC template** wires five nodes (the diagram lives under [Features](#features)):

1. **Plan** — an agent (plan mode) reads the repo + task PRD + Figma links and drafts an implementation plan as an ordered, editable step checklist. Refine it in a loop; every iteration is versioned (`v1, v2, …`) and diffable.
2. **Build** — an agent implements the approved plan in one run: one branch, one MR. Checklist steps get checked off automatically as the agent reports progress. Push-hook rejections (lint/type gates) are repaired by a fix agent in place.
3. **Pipeline** — a CI gate waits for a green MR-head pipeline, triggering and playing manual jobs when needed. A failed pipeline spawns a fix agent that reads the failed job logs and pushes to the MR branch.
4. **Review** — an agent reviews the MR diff and posts inline comments.
5. **Resolve** — an agent fixes every open comment; new comments batch through a quiet period (default 10 min), the pipeline re-gates after every code change, and the loop repeats until the MR is clean.

Every node carries an independent **approval gate** (per-node in the template editor): gate on → a successful step holds at `awaiting_approval` for a human **Approve** click; gate off → the flow continues automatically. The SDLC template ships the gate on for Plan and Build and off everywhere else — flip the switches for a fully zero-touch run.

The SDLC loop is just the template that ships with DevFlow. Compose your own graph from built-in and custom nodes in the visual builder (`/templates`) or as YAML.

## Features

The SDLC loop at a glance:

```mermaid
flowchart LR
    plan["Plan<br/>versioned plan · editable checklist"] --> build["Build<br/>branch · diff · merge request"]
    build --> pipeline["Pipeline<br/>CI gate · self-fixes red builds"]
    pipeline -->|green| review["Review<br/>AI inline comments"]
    review --> resolve["Resolve<br/>fix · answer · decline"]
    resolve -->|"pushed fixes"| pipeline
```

Plan and Build ship with the approval gate on (a human approves before the flow continues); every other node runs automatically. The pipeline re-gates after each pushed fix, so the review ↔ resolve loop repeats until the MR is clean.

|                                                                                                   |                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/assets/icons/task-intake.svg" width="16" height="16" alt="" /> **Task intake**     | Jira first; pluggable task providers feed a live, filterable feed on the home page and a `{{task.*}}` context universe into every agent prompt. A task row is materialized only when a build starts.                                                                                                       |
| <img src="docs/assets/icons/agent-harness.svg" width="16" height="16" alt="" /> **Agent harness** | Cursor Cloud Agents, or in-process local runs (`@cursor/sdk`) in your checkout with your git credentials. Model catalog, per-flow model choice, and token/cost capture per run.                                                                                                                            |
| <img src="docs/assets/icons/templates.svg" width="16" height="16" alt="" /> **Flow templates**    | A drag-drop builder (`@xyflow/react`) plus YAML import/export (config-as-code), static lint and JSONata preview. Built-in nodes (start, plan, build, merge request, pipeline, review, resolve) compose with declarative agent, decision, HTTP and script kinds. Flows snapshot their template at creation. |
| <img src="docs/assets/icons/cockpit.svg" width="16" height="16" alt="" /> **Workflow cockpit**    | One flow screen: the live workflow graph, per-node panels, in-screen diff review, artifact rendering (markdown, Mermaid, diffs, JSON) and the flow's event timeline.                                                                                                                                       |
| <img src="docs/assets/icons/chat.svg" width="16" height="16" alt="" /> **Unified chat**           | Talk to any node's agent; follow-ups resume the same session. Streaming thinking, tool calls and token cost interleave in one timeline.                                                                                                                                                                    |
| <img src="docs/assets/icons/triggers.svg" width="16" height="16" alt="" /> **Triggers & gates**   | Flow triggers: manual, inbound webhook (per-template hook secret) or schedule. Per node: auto / manual / debounced starts, `wait_for` events, join-all/any, labelled decision edges, and an independent approval gate.                                                                                     |
| <img src="docs/assets/icons/sdlc-nodes.svg" width="16" height="16" alt="" /> **SDLC nodes**       | Plan (versioned, editable checklist), Build (one branch, one MR, push-hook repair), Pipeline (triggers CI, plays manual jobs, bounded fix agents), Review (inline MR comments), Resolve (per-comment fix/answer/decline, debounced quiet period, CI re-gate).                                              |
| <img src="docs/assets/icons/engine.svg" width="16" height="16" alt="" /> **Durable engine**       | Every transition is DB-fenced in Postgres: durable waits and leases, a write-ahead job journal, and reconciler-based crash recovery. The worker owns time-driven work behind a Postgres advisory lock; a second worker idles.                                                                              |
| <img src="docs/assets/icons/adapters.svg" width="16" height="16" alt="" /> **Ports & adapters**   | GitLab git host, Cursor cloud + local agent runners, and the Jira task provider behind neutral ports. One adapter file + one `register()` to add yours.                                                                                                                                                    |
| <img src="docs/assets/icons/settings.svg" width="16" height="16" alt="" /> **Settings & secrets** | Integration credentials live in the database, sealed at rest with AES-256-GCM. Repos, git/task/harness instances and the model catalog are managed from Settings.                                                                                                                                          |

The template builder, editing a custom copy of the SDLC template:

![DevFlow template builder — drag-drop graph editor for a flow template](docs/assets/template-builder.png)

## Quickstart

Prerequisites: **Node ≥ 22.13**, **Docker** (or any Postgres 16).

```bash
cp .env.example .env   # fill in workspace path; leave DATABASE_URL unset for production
npm install
npm run db:up          # docker compose up -d postgres (dev `devflow` + test `devflow_test` databases)
npm run db:migrate     # prisma migrate deploy + builtin template seed
```

Then run the two processes:

```bash
npm run dev            # terminal 1 — the web app at http://localhost:3000
npm run worker         # terminal 2 — poller + reconciler + job sweeps
```

Any Postgres works instead of Docker: point `DATABASE_URL` at it and run `npm run db:migrate`.

### The worker process

The web process is pure request/response: every user action (approve, retry, run, chat, webhook) claims synchronously in-request through DB-fenced paths, so the UI works without the worker. **Time-driven** behavior — `wait_for` timer/comment fires, template schedules, job retries, the reconcile pass, and MR pipeline/comment polling — lives in the worker. It is idempotent: a second worker fails to take the Postgres advisory lock and idles. Without it, timers and schedules simply pause — nothing is lost, since every deadline and claim lives in Postgres. `GET /api/health` reports whether the writer lock is held.

### GitLab webhook (for live CI + comment triggers)

Project → **Settings → Webhooks**:

- URL: `https://<this-app-host>/api/webhooks/gitlab`
- Secret token: your `GITLAB_WEBHOOK_SECRET`
- Triggers: **Comments**, **Merge request events**, **Pipeline events**

> Webhooks need a publicly reachable URL. For local dev use `ngrok http 3000`, or rely on the built-in **30s poller** (no webhook needed) — it drives the same fix/resolve loop.

## Configuration

Infrastructure only — integration credentials (GitLab, Jira, Cursor) live in the DB via **Settings → Integrations** (Git / Task / Harness tabs). See `.env.example`.

| Key                     | What                                                                                                                                                                                                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`          | Postgres connection string. Dev default: the dockerized `postgresql://devflow:devflow@localhost:5432/devflow`; production `next start` uses `.../devflow_prod` when unset                                                                                                                    |
| `WORKSPACE_DIR`         | Directory for clones and local-agent worktrees (default `./workspaces`)                                                                                                                                                                                                                      |
| `DEFAULT_MODEL`         | Optional last-resort default model id when settings do not specify one                                                                                                                                                                                                                       |
| `DEVFLOW_SECRETS_KEY`   | base64url 32-byte AES key for credentials sealed at rest (required in production; a dev key is derived from the database URL otherwise)                                                                                                                                                      |
| `GITLAB_WEBHOOK_SECRET` | Shared secret for `POST /api/webhooks/gitlab` (required unless `GITLAB_WEBHOOK_ALLOW_UNSIGNED=1`)                                                                                                                                                                                            |
| `SERVER_PUBLIC_URL`     | Optional public base URL agents reach this server on. When set, running agents get the step-08 self-repair tools (`read_flow_state`, `claim_checklist_progress`, `report_failure`) with a per-attempt capability token. Cloud agents cannot reach `localhost` — unset, the feature stays off |

## Using it

1. Register your repos (and GitLab / Jira / Cursor instances) on **Settings**.
2. On the **Tasks** home page (`/`), use **Refresh** to load assigned issues from the configured task provider. Materialize a row when you start a build.
3. Pick a repo + execution mode (☁ Cloud / 💻 Local) for the task, click **▶ Build** → a flow is created.
4. In **Plan**: _Generate plan_ → refine with feedback (each creates a new version) → **Approve plan**.
5. In **Build**: review the diff in-screen → **Approve & create MR** (automatic when the gate is off) — the Pipeline gate waits for green CI, fixing failures itself.
6. From there the loop is automatic: review → Resolve → pipeline re-gate → back to Review, until the MR is clean.

## Extending DevFlow

### Flow templates

The built-in SDLC loop is one template among many. **Templates** (`/templates`) compose the built-in nodes with your own — **agent** (prompt, plan or agent mode, markdown/JSON out), **decision** (expression / manual pick / agent classifier with branch edges), **http** (outbound call, `{{secrets.NAME}}` interpolated at run time, SSRF-guarded), and **script** (shell / node / python via execa) — into reusable flows, edited as a drag-drop canvas _and_ config-as-code (YAML import/export; fixtures in `docs/flow-templates/`).

Running flows snapshot their template at creation, so edits never affect mid-run flows.

Four starter templates ship alongside the SDLC loop: **Docs generation**, **Release notes + notify**, **Sentry triage**, and **A11y fixer**.

### Custom nodes

The workflow is a registry of `NodeDefinition` classes — one folder per node type in `lib/engine/nodes/`. To add one:

1. **Create the node folder** — `lib/engine/nodes/<name>/` with:
   - `schema.ts` — strict Zod `inputSchema` (validated on trigger and retry) and `outputSchema` (what gets persisted to the node's `output` column)
   - `<name>Node.ts` — the node class extending `NodeDefinition<I, O>`: declare `key` (from `NODE_KEYS`), `label`, `order`, `edges`; implement `run(ctx, input)` via the base `execute()` helper; optionally override `chat()` and `recover()`
   - a registration-only export module (`<kind>Exports.ts`) — no barrel imports elsewhere
2. **Register it** — one line in `lib/engine/nodes/registry.ts`.
3. **(Optional) UI panel** — under `components/flows/panels/`, or the declarative kind's generic panel covers it automatically.

Everything else is automatic: node rows are created per flow from the registry, the graph layout/edges/labels come from `/api/graph` (registry-derived), retry re-validates the recorded input, chat routes to the node's `chat()`, and reconcile delegates recovery to the node's `recover()`.

### Integrations (ports & adapters)

`lib/engine/ports/` defines what an integration _is_ to the engine — neutral names (change request, pipeline, comment, agent run), no vendor types. Each integration ships an adapter under `lib/integrations/` and registers itself:

| Port                               | Adapters                                          | Registry              | Consumed by                                                          |
| ---------------------------------- | ------------------------------------------------- | --------------------- | -------------------------------------------------------------------- |
| `GitHostClient` / `GitHostService` | `integrations/gitlab`                             | `gitHostRegistry`     | pipeline/review/resolve nodes, poller, MR service, `/api/webhooks/*` |
| `AgentPort`                        | `integrations/cursor`, `integrations/local-agent` | agent-runner registry | agent runs, `/api/models`, settings, usage tracking                  |
| `TaskProvider`                     | `tasks/providers/jira`                            | `taskRegistry`        | `{{task.*}}` context, task sync/import, lint universe                |

Adding an integration = one adapter file + one `register()` line; engine, UI, and DB never learn the vendor's names.

## Architecture

DevFlow is two processes over one Postgres database:

- **Web** (`app/`, Next.js App Router) — the single-screen cockpit (workflow graph + node panels + unified chat), tasks home, settings, and the visual template builder. Server Components + TanStack Query.
- **Worker** (`worker/`) — all time-driven behavior: the 30s pipeline/comment poller, durable-wait timers, job sweeps, and crash recovery. Holds a Postgres advisory lock; a second worker idles.
- **`lib/engine/`** — a generic, template-driven flow engine: a **TransitionAuthority** is the only writer of node status, a **TriggerGateway** dedupes every trigger (approve/retry/chat/webhook/timer), a **ContractPipeline** validates stage input/output against Zod schemas, and durable waits + a write-ahead `jobs` journal make every claim survive restarts. The SDLC plan→build→pipeline→review→resolve loop is template _data_, not engine code.
- **Ports & adapters** — integrations (GitLab, Cursor, Jira) implement neutral ports in `lib/engine/ports/` and register themselves; engine, UI, and DB never learn the vendor's names.

Full subsystem deep dives live in [`docs/architecture/`](docs/architecture/) (flow engine, each node, database, git, templates).

## Demos

Seeded demo data for showcasing the structured plan / editable checklist:

```bash
npm run db:seed                            # DEMO-142 SDLC flow, mid-review (idempotent)
node scripts/seed-demo-flow.mjs --reset    # remove it
```

Seeds a flow with a realistic PRD, a 2-version plan history (v1 draft → v2 refined), and the checklist mid-flight: two steps done by hand, two checked off by a trial build run, one added manually, one superseded by the refine. Open the flow and try toggling / editing steps — it's all live data.

Custom-flow demo (two complete flows on the "Release notes + notify" starter — decision card, taken-edge highlight, skipped branch — no agent runs needed):

```bash
node scripts/seed-custom-flow.mjs          # DEMO-201, decision picks send / drop
node scripts/seed-custom-flow.mjs --reset  # remove them
```

## Documentation

| Doc                                                  | What                                                                                                                                            |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [`docs/architecture/`](docs/architecture/)           | Per-subsystem deep dives: flow engine, nodes (plan/build/pipeline/review/resolve), database, git, GitLab integration, task providers, templates |
| [`docs/coding-patterns.md`](docs/coding-patterns.md) | Working recipes: route handlers, typed errors, transactions, node claims, query options, mutations, decision cards, waiting-node hooks          |
| [`docs/flow-templates/`](docs/flow-templates/)       | Template YAML fixtures (config-as-code reference)                                                                                               |
| [`AGENTS.md`](AGENTS.md)                             | Contribution rules: commands, Definition of Done, safety rules, React clean-code and OOP-service conventions                                    |

## Contributing

PRs welcome. Before opening one, make sure the Definition of Done holds:

```bash
npm run check        # typecheck + lint + test
npm run build        # production build
```

See [`AGENTS.md`](AGENTS.md) for the full contributor guide — keep diffs focused, fix violations in touched code, and flag anything else in the PR description.

## License

DevFlow is released under the [MIT License](LICENSE).
