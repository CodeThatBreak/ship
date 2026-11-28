'use client';

import { useReducer } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorMessage } from '@/components/shared/ErrorMessage';
import { Modal } from '@/components/shared/Modal';
import { Separator } from '@/components/ui/separator';
import { prefillStartContractValues, validateAgainstContract } from '@/modules/startContract/utils';
import { useStartBuild } from './hooks/useStartBuild';
import { StartValuesForm } from './components/StartValuesForm';
import { BuildTaskSummary } from './components/BuildTaskSummary';
import { BUILD_MODAL_ACTION } from './buildModal/constants/buildModalActions';
import { BuildModalFooter } from './buildModal/components/BuildModalFooter';
import { BuildModalSelections } from './buildModal/components/BuildModalSelections';
import { buildModalReducer, createInitialBuildModalState } from './buildModal/reducer/buildModalReducer';
import type { BuildModalProps } from './buildModal/types/buildModal';

/**
 * The "Start build" modal: repo/template/execution-mode pick, then the start
 * chain (use-start-build). Mounts fresh per picked task so the selects reset.
 */
export function BuildModal({ task, repos, templates, defaultMode, defaultTemplateId, onClose }: BuildModalProps) {
  const [state, onAction] = useReducer(
    buildModalReducer,
    { defaultMode, defaultTemplateId },
    createInitialBuildModalState
  );
  const router = useRouter();

  const selectedRepo = repos.find(repo => repo.id === state.repoId);
  const selectedTemplate = templates.find(template => template.id === state.templateId);
  const localModeUnavailable = !selectedRepo?.localPath;
  const startFields = selectedTemplate ? selectedTemplate.startFields : [];
  const startValues = state.startValuesByTemplate[state.templateId] ?? prefillStartContractValues(startFields);
  const start = useStartBuild(flowId => {
    onClose();
    router.push(`/flows/${flowId}`);
  });

  const setStartValue = (fieldKey: string, value: unknown) => {
    onAction({
      type: BUILD_MODAL_ACTION.START_VALUE_CHANGED,
      templateId: state.templateId,
      fields: startFields,
      fieldKey,
      value,
    });
  };

  const startBuild = () => {
    if (!selectedRepo || start.isPending) return;
    const validation = validateAgainstContract(startFields, startValues);
    if (!validation.ok) {
      onAction({
        type: BUILD_MODAL_ACTION.START_VALIDATION_FAILED,
        failure: validation,
      });
      return;
    }
    onAction({ type: BUILD_MODAL_ACTION.START_ERROR_CLEARED });
    start.mutate({
      task,
      repo: selectedRepo,
      executionMode: state.executionMode,
      templateId: state.templateId,
      startValues: validation.values,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Start build"
      className="sm:max-w-[520px]"
      footer={
        <BuildModalFooter
          onCancel={onClose}
          onStartBuild={startBuild}
          canStartBuild={selectedRepo !== undefined}
          isPending={start.isPending}
        />
      }
    >
      <div className="flex flex-col gap-4">
        <BuildTaskSummary task={task} />

        <Separator />

        {start.error && (
          <ErrorMessage
            title="Unable to start build"
            message={start.error.message}
          />
        )}

        <BuildModalSelections
          repos={repos}
          templates={templates}
          repoId={state.repoId}
          templateId={state.templateId}
          executionMode={state.executionMode}
          localModeUnavailable={localModeUnavailable}
          onAction={onAction}
        />

        {startFields.length > 0 && (
          <StartValuesForm
            fields={startFields}
            values={startValues}
            onChange={setStartValue}
            error={state.startError}
          />
        )}
      </div>
    </Modal>
  );
}
