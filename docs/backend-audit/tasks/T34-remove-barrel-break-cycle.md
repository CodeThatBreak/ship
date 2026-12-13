# T34: Remove the nodeSharedExports barrel, break the renderer cycle

- Priority: P2
- Size: M
- Depends on: none
- Findings: Q03, Q22 (audit quality findings [03], [22])

## Context

AGENTS.md forbids barrel imports and `index.ts` aggregators. `lib/engine/nodes/shared/nodeSharedExports.ts` is a hand-maintained facade.

## Problem

- `nodeSharedExports.ts` is imported by 76 non-test modules (109 including tests), e.g. `lib/engine/context/flowVariables.ts:3`, `pipelineNode.ts:15`. Any shared module can be pulled into any consumer's graph - ownership is unclear and circular-import risk grows.
- `lib/engine/nodes/shared/templateRenderer.ts` and `templateComposer.ts` form the only runtime import cycle in `lib` (both import each other as values).

## Required change

1. Replace every barrel import with the concrete defining module.
2. Delete `nodeSharedExports.ts`.
3. Move the fluent `compose` factory out of `templateRenderer` (into `templateComposer` or a third module) so the dependency is one-directional.
4. Add an `import/no-restricted-paths` rule (or extend the arch tests) to prevent the barrel from coming back.

## Acceptance criteria

- [ ] No file imports `nodeSharedExports`.
- [ ] No runtime import cycle remains in `lib` (run the import-graph check).
- [ ] Lint fails if a new barrel under `nodes/shared` is created.

## Tests

- `npm run typecheck && npm run lint && npm test`
- Re-run the import-cycle scan used in the audit.

## Notes

- Mechanical change; do it with a codemod and review the diff for accidental behavior changes.
