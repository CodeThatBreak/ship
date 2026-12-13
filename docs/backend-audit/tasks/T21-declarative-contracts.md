# T21: Declarative output contracts from run config

- Priority: P1
- Size: M
- Depends on: none
- Findings: N-02, N-20, TR-13

## Context

Declarative kinds (`decision`, `http`, `script`) compile their output contract from `this.def` (the catalog `node_templates` row) at construction. At run time the node uses the merged instance config: `nodeConfigFor` merges `def.defaultConfig() <- app <- nodes.config` (`lib/engine/runtime/flowReadModel.ts:352-359`). The agent kind does it right: it compiles from the effective config (`agentTemplateNode.ts:237,260`).

## Problem

- `decisionNode.ts:120,143` - `decisionOutputContract(this.def)` never sees instance config; instance-level `pass` fields are silently stripped by `z.object`.
- `httpNode.ts:77,231` - `this.def.response_map ? HttpFreeOutput : HttpDefaultOutput`: an instance-added `response_map` makes the node fail its own output validation after the call.
- `scriptNode.ts:104,188` - `scriptOutputContract(this.def.output_schema, ...)`: an instance-added schema publishes unvalidated; an instance-removed schema refuses valid output.
- `decisionNode.ts:145` - `applyChoice` ignores the boolean from the `chooseBranch` CAS, then emits "branch chosen" and releases downstream (`flowApprovalService.ts:83-94`). On a lost race the decision has no `chosen` output, all labelled edges resolve inactive, and the feed lies.
- `decisionNode.ts:151-161,361` + `declarativeSchemas.ts:142-151` - choice labels are not checked for duplicates (both edges activate) and `pass` keys can collide with `chosen`/`rationale` (silently overwritten).

## Required change

1. Compile the output contract from `runConfig(config)` per run in decision/http/script, and use the same contract for `applyOutcome`'s terminal check.
2. Check the `chooseBranch` CAS result; on a miss throw `ConflictError` (no event, no release).
3. Reject duplicate choice labels and reserved `pass` keys in the schema.

## Acceptance criteria

- [ ] Instance-added `pass`/`response_map`/`output_schema` are honored by validation.
- [ ] A lost decision race does not claim a branch was chosen or release the wrong edges.
- [ ] Duplicate labels and reserved pass keys fail validation at save time.

## Tests

- Add per-kind tests with a catalog def + instance override.
- Add a decision CAS-miss test.
- `npx vitest run lib/engine/nodes/kinds/decision lib/engine/nodes/kinds/http lib/engine/nodes/kinds/script`

## Notes

- Do not compile contracts from the live row on every call if caching is needed; follow the agent kind's pattern.
