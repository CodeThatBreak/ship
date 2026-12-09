'use client';
import { BuildModal } from '../../../buildModal/BuildModal';
import type { ExecutionMode, LiveTask, RepoSummary, TemplateOption } from '@/types/tasks';
import { TASK_UI_ACTION } from '../constants/action';
import type { TaskUiAction } from '../types/action';

/**
 * The tasks screen's overlay: the start-build modal for the build target
 * named by the `buildTarget` state from `useTasksViewState`, or nothing
 * when no build is open. Close intents go back through the shared
 * `onAction` dispatch.
 */
export function TasksOverlay({
  buildTarget,
  repos,
  templates,
  defaultMode,
  defaultTemplateId,
  onAction,
}: {
  buildTarget: LiveTask | null;
  repos: RepoSummary[];
  templates: TemplateOption[];
  defaultMode: ExecutionMode;
  defaultTemplateId: string;
  onAction: (action: TaskUiAction) => void;
}) {
  if (!buildTarget) return null;

  return (
    <BuildModal
      task={buildTarget}
      repos={repos}
      templates={templates}
      defaultMode={defaultMode}
      defaultTemplateId={defaultTemplateId}
      onClose={() => onAction({ type: TASK_UI_ACTION.BUILD_CLOSED })}
    />
  );
}
