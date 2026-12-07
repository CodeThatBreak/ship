---
node_key: declarative
kind: subsystem
status: current
owner: engine+flows
last_reviewed: 2026-11-30
---

# Declarative nodes

## Summary

Declarative nodes are workflow node types defined by **data** — `node_templates` rows with a `kind` (`agent`, `decision`, `http`, `script`) and a validated config — rather than by registered code. Each row hydrates into a runtime `NodeDefinition` on demand, so teams compose custom flows in the template editor without touching the engine. They reuse the full node infrastructure (status, streaming, artifacts, output validation, config layering) and add no new orchestration concepts.

## Architecture

### Registration and resolution

```mermaid
flowchart LR
  A[node_templates row: kind + config] -->|declarativeDef defKey, inst| B[DeclarativeDefCache]
  B -->|miss| C[loadRow by id or key]
  C --> D[DeclarativeKindRegistry.instantiate]
  D --> E[runtime NodeDefinition per row + instance]
  F[NodeRegistry.resolve] -->|builtin miss| B
```

- `declarativeBootstrap.ts` (imported once by `flowEngine.ts`) wires `declarativeDef` as the `NodeRegistry` declarative resolver and side-effect-imports `declarativeWiring.ts`, which registers each kind's runtime class on the `DeclarativeKindRegistry`.
- `declarative.ts` loads the row (by id, or by `key` for non-builtin rows), instantiates through the kind registry, and caches defs in `DeclarativeDefCache` keyed `defKey#instanceKey`; `invalidateDeclarativeDef` drops entries on template edit.
- `declarativeKindRegistry` is a plain module const (it holds only kind classes); `declarativeDefCache` pins through `pinnedProcessService` (`lib/composition/processServices.ts`) — the hydrated-def cache is genuinely process-bound.

### Base classes (`nodes/shared/declarativeNode.ts`)

- `DeclarativeNode` — identity (key = instance key ?? row id, label = row name), config validation via `parseDeclarativeRunConfig` (loud failure, no catalog fallback). There is no per-kind approval logic: a declarative def holds at `awaiting_approval` exactly like the built-ins — its instance trigger's `wait_for_approval` flag consulted by the central outcome policy (`NodeDefinition.applyOutcome` + `NodeApprovalPolicy` over the flow's frozen graph).
- `DeclarativeAgentNode` — the same over the `AgentRunNode` tier, for kinds whose runs may start an agent.

Declarative defs declare **no `consumes` schema on the def**: the run input is inherited from upstream `next`-edge outputs (`inheritsParentInput: true`), with `input_map` overlays — the `input_map` targets are what the ContractPipeline validates at stage start (a mapped expression that resolves to nothing fails loudly instead of silently vanishing); everything else reaches the run through flow-context variables (`{{task.*}}`, `{{nodes.X.output.*}}`, …).

### Kind contracts (`declarativeSchemas.ts`)

| Kind       | Runtime class                                             | Config highlights                                                                                                                                 | Output contract                                                                                                                 |
| ---------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `agent`    | `AgentTemplateNode` (`kinds/agent/agentNode.ts`)          | `prompt`, `mode` (`plan` read-only / `agent` workspace run), `model`, `mcp_sources`, `output` (`markdown` / `json` + `output_schema`)             | markdown → `{markdown}` + artifact; json + schema → converted-Zod-validated payload; json without a schema → `{}`-shaped record |
| `decision` | `DecisionTemplateNode` (`kinds/decision/decisionNode.ts`) | `source` (`expression` / `manual` / `agent`), `question`, `choices` (label + optional JSONata `condition`), `pass` variables forwarded downstream | `{chosen: string[], rationale?}` + pass-mapped fields                                                                           |
| `http`     | `HttpTemplateNode` (`kinds/http/httpNode.ts`)             | `url` / `headers` / `body` with `{{vars}}` and `{{secrets.NAME}}` interpolation, `method`, `timeout_ms`, `response_map` JSONata                   | strict default contract `{status, ok, body, headers}` (response body redacted before parsing), reshaped by `response_map`       |
| `script`   | `ScriptTemplateNode` (`kinds/script/scriptNode.ts`)       | `runtime` (`shell` / `node` / `python`), `script`, `cwd` (`repo` / `workspace`), `timeout_ms`, allowlisted `env`, `output_schema`                 | `$DEVFLOW_OUTPUT` payload validated against `output_schema` (no schema + output ⇒ typed violation)                              |

### Per-kind behavior

- **Agent** — renders the prompt through `TemplateRenderer` (PromptLibrary-style variables), runs through the standard agent lifecycle, and validates JSON output against the Zod contract converted from `output_schema` (`zod-from-json-schema` at config load; the prompt directive carries `z.toJSONSchema(outputSchema)`, so the advertised schema is byte-identical to the validator). The response runs through the shared agent-output pipeline: retryable misses (`no_json`, `schema_mismatch`) get bounded feedback turns; `agent_reported` refusals go to the user, not back to the agent. `capabilities: { refinable: true, promptNode: <per-instance key>, startLabel: "Run agent" }` — the first chat turn on a never-run node publishes the rendered prompt body as a run (no separate prompt body flag needed — `renderAgentPrompt` treats the message as the body override with `prompt_source: modal`); later turns are refine feedback. Agent runs may establish generic `branch` and `diff` facts; branch facts persist in `branches` rows, feed `{{branches.*}}` and the generic panel, and can be targeted by name. A `change_request` fact is established by `create_change_request`, never directly by agent output.
- **Decision** — picks the flow's branch among its outgoing labeled edges. `expression`: each truthy JSONata condition picks its branch. `manual`: the user picks via the decision card (`choose_node`). `agent`: the question plus flow state go to a plan-mode agent; the response is the schema-generated `{chosen, rationale?}` contract (exact label match — no case-insensitive salvage), published as `{chosen: string[], rationale?}` plus the `pass` fields, and a contract miss gets one bounded feedback turn before the node fails — the engine never silently picks. With `wait_for_approval: true` on the instance trigger, a produced (agent- or expression-made) pick holds at `awaiting_approval` pre-selected on the card; the manual source's waiting-for-a-choice hold is the declared domain wait and is independent of that flag. Edges activate exactly when their label ∈ `chosen`; everything else resolves inactive → downstream skips. Chat is declined (no `refinable`) — pushback happens through the card; `converse` still works.
- **HTTP** — every hop goes through the SSRF guard (scheme allowlist, hostname allowlist, pinned public IPs, redirect re-validation — see `platform.md`). `{{secrets.NAME}}` values resolve at execution time only and never persist into rows, inputs, or events.
- **Script** — execa-based local execution (deliberately not a sandbox — the audience is devs running DevFlow locally). Input arrives on stdin and as `DEVFLOW_INPUT`; `$DEVFLOW_OUTPUT` is the ONLY output channel (the node's `-e` wrapper re-channels a top-level `return` value into the file — stdout is never scavenged). With a declared `output_schema`, the written payload validates against it; producing output without a declared schema is a typed `output_contract_violation`. `timeout_ms` kills the process; non-zero exit fails the node with stderr. Env is allowlisted: PATH/HOME + declared names + DevFlow wiring.

The `mergeRequest` kind is **not** declarative — MR creation is the graph-level `MergeRequestService` (`kinds/mergeRequest/mergeRequestService.ts`), driven by the builtin build's flow-level `mr_create` effect (`SdlcChain.mrCreateSequence`) and by the declarative `create_change_request` verb's named branch-fact path; see `gitlab-integration.md`.

## UI architecture

`panelFactory.tsx` maps declarative kinds by `node.kind` (checked after the builtin def key): `agent` → `AgentView`; `decision` / `http` / `script` → `DeclarativeView`. The chat rail uses `NodeChat` when `refinable` (agent only). `AgentView` no longer shows a prompt card or a footer Run button — the first run goes through the chat rail like the built-in agentic nodes: the composer prefills with the rendered prompt from `previewPrompt()` via `capabilities.promptNode` and the first message is the prompt body, later messages are refine turns — prompt editing is entirely chat-side. `AgentView` only monitors output and handles approvals. Config editing in the template editor still rides `configFields`; contract tabs read `outputContract()`.

## API surface

| Route                                                                    | Purpose                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET/POST /api/node-templates`, `GET/PUT/DELETE /api/node-templates/:id` | Catalog CRUD; configs validated by the kind schemas at creation                                                                                                                                                             |
| `POST /api/flows/:id/action`                                             | `choose_node` (decision), generic `approve_node` (any hold at `awaiting_approval`); neither `run_node` nor `set_node_config` is dispatched from `AgentView` — the agent's first run and prompt edits happen through `/chat` |
| `POST /api/flows/:id/chat`                                               | Agent-kind first-turn prompt-body runs AND refine turns                                                                                                                                                                     |

## Data model

- **Catalog:** `node_templates` rows (`id`, `key`, `name`, `kind`, `config` JSON, `is_builtin`) — validated by `AgentDefSchema` / `DecisionDefSchema` / `HttpDefSchema` / `ScriptDefSchema` on write.
- **Instances:** `nodes` rows reference the template; instance-level config overrides merge over the row config (class ← app ← snapshot layering, `parseConfigSnapshot`).
- **Static checks:** template lint validates decision label/edge matching, JSONata conditions, and `{{refs}}` resolution before save — see `templates.md`.

## Out of scope

- Template storage, YAML import/export, and lint rules — see `templates.md`.
- Agent execution internals — see `agent-harness.md`.
- Builtin node kinds — see the per-node docs.

## Related code index

| Concern             | Location                                                                |
| ------------------- | ----------------------------------------------------------------------- |
| Resolution + cache  | `lib/engine/nodes/declarative.ts`, `declarativeRegistry.ts`             |
| Bootstrap / wiring  | `lib/engine/nodes/declarativeBootstrap.ts`, `declarativeWiring.ts`      |
| Kind config schemas | `lib/engine/nodes/schemas/declarativeSchemas.ts`                        |
| Base classes        | `lib/engine/nodes/shared/declarativeNode.ts`, `declarativeRunConfig.ts` |
| Agent kind          | `lib/engine/nodes/kinds/agent/agentNode.ts`                             |
| Decision kind       | `lib/engine/nodes/kinds/decision/decisionNode.ts`                       |
| HTTP kind           | `lib/engine/nodes/kinds/http/httpNode.ts`                               |
| Script kind         | `lib/engine/nodes/kinds/script/scriptNode.ts`                           |
| Panels              | `components/flows/panels/panelFactory.tsx`                              |
