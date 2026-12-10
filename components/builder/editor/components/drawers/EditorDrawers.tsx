'use client';
/**
 * The editor's drawer stack: node configurator, edge configurator and flow
 * settings, wired from the draft + action bundle. Derives the open targets,
 * connection info and the {{task.*}} vocabulary so the page container stays a
 * composition of state machines.
 */
import type { UseQueryResult } from '@tanstack/react-query';
import type { Draft } from '@/components/templateEditor/draft';
import type { EditorRepoChoice, EditorTaskChoice, EditorTaskProvider } from '@/types/templateEditor';
import { errorMessageOf } from '@/hooks/fetchJson';
import type { TemplateDraftMachine } from '@/components/templateEditor/hooks/useTemplateDraft';
import type { TemplateValidationApi } from '@/components/templateEditor/hooks/useTemplateValidation';
import type { InstanceContracts } from '../../hooks/useInstanceContracts';
import type { EditorActionsApi } from '../../types/editorActions';
import { resolveDrawerTargets } from '../../utils/drawerTargets';
import { resolveTaskFields } from '../../utils/taskContext';
import { EDITOR_MESSAGES } from '../../constants/editorMessages';
import { EditorNodeDrawer } from './components/node/EditorNodeDrawer';
import { EditorEdgeDrawer } from './components/edge/EditorEdgeDrawer';
import { EditorSettingsDrawer } from './components/settings/EditorSettingsDrawer';

export interface EditorDrawersProps {
  draft: Draft;
  readonly: boolean;
  actions: EditorActionsApi;
  machine: TemplateDraftMachine;
  validation: TemplateValidationApi;
  contracts: InstanceContracts;
  registerPendingFlush: (flush: () => void) => () => void;
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  providersQuery: UseQueryResult<EditorTaskProvider[], Error>;
  reposQuery: UseQueryResult<EditorRepoChoice[], Error>;
  tasksQuery: UseQueryResult<EditorTaskChoice[], Error>;
}

export function EditorDrawers({
  draft,
  readonly,
  actions,
  machine,
  validation,
  contracts,
  registerPendingFlush,
  settingsOpen,
  onSettingsOpenChange,
  providersQuery,
  reposQuery,
  tasksQuery,
}: EditorDrawersProps) {
  const providers = providersQuery.data ?? [];
  const repos = reposQuery.data ?? [];
  const tasks = tasksQuery.data ?? [];
  const providersError = providersQuery.isError
    ? (errorMessageOf(providersQuery.error) ?? EDITOR_MESSAGES.PROVIDERS_LOAD_FAILED)
    : null;
  const reposError = reposQuery.isError ? (errorMessageOf(reposQuery.error) ?? EDITOR_MESSAGES.REPOS_LOAD_FAILED) : null;
  const tasksError = tasksQuery.isError ? (errorMessageOf(tasksQuery.error) ?? EDITOR_MESSAGES.TASKS_LOAD_FAILED) : null;
  const taskFields = resolveTaskFields(draft, providers);
  const { configuring, editingEdge, configuringLocked, configuringIncoming } = resolveDrawerTargets(
    draft,
    actions.nodeDrawer,
    actions.edgeDrawer
  );

  return (
    <>
      <EditorNodeDrawer
        open={configuring != null}
        node={configuring}
        incoming={configuringIncoming}
        locked={configuringLocked}
        taskFields={taskFields}
        triggerFields={contracts.triggerFields}
        invalidRefs={configuring ? validation.invalidRefs[configuring.key] : undefined}
        problems={configuring ? validation.nodeProblems[configuring.key] : undefined}
        templateId={draft.template.id}
        readonly={readonly}
        onClose={() => actions.setNodeDrawer(null)}
        onPatch={patch => {
          if (readonly || !configuring) return;
          machine.patchNode(configuring.key, patch);
        }}
        registerPendingFlush={registerPendingFlush}
        onRemove={actions.removeNode}
      />

      {editingEdge != null && actions.edgeDrawer != null && (
        <EditorEdgeDrawer
          edge={editingEdge}
          edgeIndex={actions.edgeDrawer}
          edges={draft.edges}
          nodes={draft.nodes}
          sourceNode={draft.nodes.find(n => n.key === editingEdge.from) ?? null}
          templateId={draft.template.id}
          readonly={readonly}
          taskFields={taskFields}
          triggerFields={contracts.triggerFields}
          onClose={() => actions.setEdgeDrawer(null)}
          onPatch={patch => {
            if (readonly || actions.edgeDrawer == null) return;
            machine.apply(cur => ({
              ...cur,
              edges: cur.edges.map((e, i) => (i === actions.edgeDrawer ? { ...e, ...patch } : e)),
            }));
          }}
          onRemove={() => {
            if (actions.edgeDrawer != null) actions.removeEdge(actions.edgeDrawer);
          }}
        />
      )}

      <EditorSettingsDrawer
        open={settingsOpen}
        onOpenChange={onSettingsOpenChange}
        draft={draft}
        readonly={readonly}
        providers={providers}
        repos={repos}
        providersPending={providersQuery.isPending}
        providersError={providersError}
        onRetryProviders={() => void providersQuery.refetch()}
        reposPending={reposQuery.isPending}
        reposError={reposError}
        onRetryRepos={() => void reposQuery.refetch()}
        tasks={tasks}
        tasksPending={tasksQuery.isPending}
        tasksError={tasksError}
        onRetryTasks={() => void tasksQuery.refetch()}
        templateId={draft.template.id}
        triggerFields={contracts.triggerFields}
        onTemplateChange={t =>
          machine.apply(cur => ({
            ...cur,
            template: { ...cur.template, ...t },
          }))
        }
      />
    </>
  );
}
