# T37: Delete dead and legacy-only modules

- Priority: P2
- Size: S
- Depends on: none
- Findings: Q18, Q19, Q20, Q21 (audit quality findings [18]-[21]); optional Q23-Q25

## Context

AGENTS.md says not to keep shims, normalizers or fallbacks for legacy data shapes, and dead exports mislead readers into thinking they are the canonical API.

## Problem

- `lib/db/migrateLegacyNodeTrigger.ts` is referenced only by its own test; the SQL migration is the actual writer.
- `lib/engine/prompts/utils/migratePromptVars.ts` is referenced only by its own test.
- `lib/composition/container.ts` `createContainer` is never called (see T23 for the instance bug).
- Dead exports: `bakeNodeConfig` (`nodeConfig.ts:104`), `schemaTypeOf` (`templates/utils/schemaTypeOf.ts:4`), `SANDBOX_PHASES`, `DISPATCHABLE_JOB_KINDS`, `NODE_ACTIVE_STATUSES` - referenced nowhere, not even tests.

## Required change

1. Delete the two legacy-only modules (move the mapping spec into the SQL migration docs or a fixture if it documents history).
2. Delete or wire the dead exports.
3. Optional low-priority cleanup in the same PR: `process.env` reads outside `lib/config.ts` (`verifySandboxSpec.ts:37`, `scriptNode.ts:300`, `schemas/repo.ts:7`, `app/api/repos/route.ts:13`), the hardcoded pricing URL (`harness/pricingSource.ts:18`), and the `index.ts` aggregators under `lib/git/**`.

## Acceptance criteria

- [ ] No module is referenced only by its own test.
- [ ] No unused export remains in the listed files.
- [ ] `npm run typecheck && npm run lint && npm test` pass.

## Tests

- Full suite after deletion.

## Notes

- Verify with a repo-wide reference count before deleting anything.
