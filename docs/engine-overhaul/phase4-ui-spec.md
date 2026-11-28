# Phase 4 (UI half) build spec — `ResolveView` footer branch input

Source of truth: `docs/architecture/resolve-external-branch.md` — design decision
"Branch entry point" ("the panel grows a branch input"); rollout row "4 — UI & docs"
(only the UI half is this task — the doc flips are handled by the reviewer separately);
AGENTS.md §2.8 (every async UI has loading, error and empty states) and §2.9.

## Current code (verified anchors)

- `components/flows/panels/views/components/ResolveView.tsx` (86 lines): the footer's
  "Resolve comments" button dispatches `action(FLOW_ACTION.RESOLVE, { model: model || undefined })`
  — no branch entry point. `ResolveInput.branchName` exists and the `resolve` action's
  `branch` passthrough is landed (Phase 1 Pass B, C-R1 — `tests/engine-overhaul/
  resolveBranchAction.test.ts` pins the engine side).
- The context (`components/flows/panels/context.ts`): `action(a, payload)` posts
  `{ action, ...payload }` to `/api/flows/:id/action` (`useFlowMutation`); `actionPending`
  and `actionError` are exposed. **Errors already surface through `PanelShell`**
  (`components/flows/panels/components/shell/PanelShell.tsx` reads `actionError` via
  `errorMessageOf`) — the view does NOT need its own error banner.
- Input precedent: `modules/startContract/components/StartFieldInput.tsx` adapts
  domain metadata to the shared `FormFieldRenderer` (`components/ui/formFields/`),
  which owns label/control/description/error accessibility.
- Pending-button precedent: `PipelineView`/`ReviewView` footers hide/disable while running;
  `NodeChat` uses `actionPending` from the context.
- UI test convention: static-markup only (`renderToStaticMarkup` + a stubbed
  `NodePanelContext`, `tests/retriggerPipelinePanel.test.ts` / `tests/panelViewTabs.test.ts`
  style) — vitest runs with `environment: "node"`, no jsdom, no testing-library.

## Changes (one file + one test)

`ResolveView`'s footer (only when `!running`) grows an optional branch input:

- A small `Input` (ui primitive), controlled local state, `aria-label="Branch with an open MR"`,
  placeholder `Branch with an open MR (optional)`, monospace (`font-mono`) to read as a ref.
- The "Resolve comments" button click dispatches
  `action(FLOW_ACTION.RESOLVE, { model: model || undefined, branch: trimmed || undefined })`
  where `trimmed = branch.trim()` — an empty input resolves exactly as today (flow-level MR).
  Wire the input's `onKeyDown` Enter to the same dispatch.
- Submit states (AGENTS §2.8):
  - pending: `actionPending` → the button disabled (keep the label; add the `Loader2` spin
    icon replacing `CheckCheck` while pending — check for an existing spin-icon precedent in
    `components/flows/panels/**` first and follow it).
  - error: nothing new in the view — `PanelShell` already renders the action error.
  - empty/disabled state: none — the input is optional by design; the button stays enabled
    with an empty input (the current affordance).
- Keep the decomposition rules: one component per file, no new domain strings (the
  `FLOW_ACTION.RESOLVE` constant is reused; the placeholder/aria strings are UI copy —
  acceptable as literals per AGENTS §2.7's aria/UI-copy exemption).
- File stays under ~200 lines; if the footer grows past the view's readability, extract a
  small presentational `ResolveBranchInput` next to the view (components/<feature>/ pattern)
  — prefer inline while it fits.

### Test — `tests/resolvePanelBranchInput.test.ts` (new, static-markup style)

Following `tests/retriggerPipelinePanel.test.ts` (stub context via `NodePanelContext.Provider`,
`renderToStaticMarkup`):

1. The footer renders the branch input (assert the aria-label/placeholder survives markup).
2. `actionPending: true` renders the button disabled (assert `disabled` in the markup).
3. The existing "Resolve comments" button is still present with an empty input (the
   no-branch affordance unchanged).

(The payload-with-branch behavior is engine-pinned; the static test only covers rendered
states per the repo's UI-test conventions.)

### Do NOT

- Do not touch the chat rail (chat stays branchless — accepted trade-off 3), the prompt
  preview, ReviewView's footer, PanelShell, or any engine/engine-side file.
- Do not add dependencies or new CSS files; Tailwind utilities only, matching the
  neighboring classes (`text-xs`, `text-muted-foreground`, spacing patterns).
- Do not flip any docs (the reviewer handles `resolve-external-branch.md`,
  `resolve-node.md`, `pipeline-external-watch.md`).

### Definition of done

`npx tsc --noEmit`, `npx eslint` on the changed files (`--max-warnings=0`),
`npx vitest run tests/resolvePanelBranchInput.test.ts tests/panelViewTabs.test.ts`, then a
full `npm test`; no build needed beyond confirming `npm run build` passes.
