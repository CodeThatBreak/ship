/**
 * Client-transport containment allowlist — shared by:
 * - the ESLint ratchet (`eslint.config.mjs` — `ignores` + `no-restricted-syntax`)
 * - the architecture scan (`tests/architecture/apiClientContainment.test.ts`)
 *
 * Rule (docs/query-mutation-infra-plan.md): client code calls the typed
 * verbs in `hooks/api/utils/apiClient.ts` (apiGet/apiPost/…) or the factories built on
 * them — never raw `fetch(`, `apiFetch(`, or the legacy stringly-typed
 * `fetchJson`/`postJson`/`patchJson` helpers. The sanctioned raw hatch is
 * `apiFetchRaw` + `throwIfNotOk` (hooks/api/helpers/apiHelpers.ts), which the scan does
 * not flag. Any NEW raw call outside this list fails both gates.
 */
export const API_CLIENT_CONTAINMENT = [
  // The transport itself: apiClient (verbs + apiFetchRaw), the token store
  // it builds on, and the legacy helper module (kept until its existing
  // callers migrate — out of scope for the infra build).
  'hooks/api/utils/apiClient.ts',
  'hooks/localApiToken.ts',
  'hooks/fetchJson.ts',
  // Frozen pre-existing offenders — shrink this list as each file moves to
  // the typed verbs/factories (or the apiFetchRaw hatch for stream/text).
  'components/builder/editor/hooks/useEditorQueries.ts',
  'components/builder/editor/hooks/useEditorSave.ts',
  'components/builder/editor/queries.ts',
  'components/chat/feed/ChatFeed.tsx',
  'components/chat/hooks/useModelCatalog.ts',
  'components/flows/components/flowView/hooks/useDeleteFlow.ts',
  'components/flows/components/flowView/hooks/useFinishFlow.ts',
  'components/flows/cockpit/hooks/useFlowData.ts',
  'components/flows/hooks/useAgentStatus.ts',
  'components/flows/hooks/useFlowComments.ts',
  'components/flows/hooks/useFlowMutation.ts',
  'components/flows/hooks/useFlowsQuery.ts',
  'components/flows/hooks/useGraphDef.ts',
  'components/flows/hooks/useWorktreeStatus.ts',
  'components/flows/panels/components/shell/WaitBanner.tsx',
  'components/flows/queries.ts',
  'components/settings/integrations/hooks/useInstances.ts',
  'components/settings/queries.ts',
  'components/settings/repos/hooks/useRepoMutations.ts',
  'components/settings/repos/hooks/useTestSetup.ts',
  'components/tasks/hooks/useLiveTasks.ts',
  'components/tasks/utils/executeStartBuild.ts',
  'components/templateEditor/components/palette/NodePalette.tsx',
  'components/templateEditor/components/webhook/webhookPayloadUtils.ts',
  'components/templateEditor/conditionBuilder/hooks/useExpressionPreview.ts',
  'components/templateEditor/hooks/useNodeCatalog.ts',
  'components/templateEditor/hooks/useNodePositions.ts',
  'components/templateEditor/hooks/usePaletteCatalog.ts',
  'components/templateEditor/hooks/useTemplateValidation.ts',
  'components/templateEditor/queries.ts',
  'components/templates/TemplateGallery.tsx',
  'components/templates/TemplateNodesCatalog.tsx',
  'components/templates/components/ImportTemplateDialog.tsx',
  'components/templates/components/NodeConfigureDialog.tsx',
  'components/templates/hooks/useNodeList.ts',
  'components/templates/hooks/useTemplateList.ts',
  'hooks/useFlowChat.ts',
];
