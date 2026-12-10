'use client';
import { useCallback } from 'react';
import { Save } from 'lucide-react';
import { toast } from '@/components/ui/toast';
import { FormModal } from '@/components/shared/FormModal';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import { TASK_MAPPING_RULES_MAX } from '@/modules/taskMapping/schemas';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';
import type { LiveTask } from '@/types/tasks';
import { FIELD_MAPPING_COPY, TASK_FIELD_KINDS } from '@/components/settings/integrations/constants/fieldMapping';
import { usePutFieldMappings } from '@/components/settings/integrations/hooks/useFieldMappings';
import { useFieldMappingDraft } from '@/components/settings/integrations/hooks/useFieldMappingDraft';
import type { InstanceRow } from '../../../types';
import { MappingKindSection } from './MappingKindSection';
import { MappingPreviewPanel } from './MappingPreviewPanel';

/**
 * The field-mapping editor proper (owns the draft + the save mutation);
 * the modal's data-loading shell lives in `FieldMappingModal`.
 */
export const FieldMappingEditor = ({
  kind,
  instance,
  isActiveInstance,
  initial,
  tasks,
  tasksPending,
  tasksError,
  onTasksRetry,
  onClose,
}: {
  kind: string;
  instance: InstanceRow;
  isActiveInstance: boolean;
  initial: TaskFieldMappingConfig;
  tasks: readonly LiveTask[];
  tasksPending: boolean;
  tasksError: boolean;
  onTasksRetry: () => void;
  onClose: () => void;
}) => {
  const draft = useFieldMappingDraft(initial);
  const save = usePutFieldMappings(kind, instance.id);

  const submit = useCallback(() => {
    save.mutate(draft.config, {
      onSuccess: () => {
        // the live feed's 60 s cache still serves old-rule values until expiry
        toast.add({
          id: FIELD_MAPPING_COPY.SAVED_TOAST_ID,
          type: 'success',
          title: FIELD_MAPPING_COPY.SAVED_TOAST_TITLE,
          description: FIELD_MAPPING_COPY.SAVED_TOAST_DESCRIPTION,
        });
        onClose();
      },
    });
  }, [save, draft.config, onClose]);

  const ruleProps = {
    onAdd: draft.addRule,
    onPatternChange: draft.setPattern,
    onTargetChange: draft.setTarget,
    onRemove: draft.removeRule,
    onMove: draft.moveRule,
  };

  return (
    <FormModal
      open
      onClose={onClose}
      title={`${FIELD_MAPPING_COPY.TITLE} — ${instance.name || instance.baseUrl}`}
      width="lg"
      submitLabel={FIELD_MAPPING_COPY.SAVE}
      submitIcon={<Save size={13} />}
      canSubmit={draft.validation.isValid && !save.isPending}
      submitting={save.isPending}
      onSubmit={submit}
    >
      <p className="text-[12.5px] leading-relaxed text-muted-foreground">{FIELD_MAPPING_COPY.ORDER_HINT}</p>
      {TASK_FIELD_KINDS.map(fieldKind => (
        <MappingKindSection
          key={fieldKind}
          kind={fieldKind}
          rules={draft.config[fieldKind]}
          ruleErrors={draft.validation.ruleErrors[fieldKind]}
          kindError={draft.validation.kindErrors[fieldKind]}
          canAdd={draft.config[fieldKind].length < TASK_MAPPING_RULES_MAX}
          {...ruleProps}
        />
      ))}
      {save.isError && (
        <p role="alert" className="text-[12.5px] text-destructive">
          {errorMessageOf(save.error) ?? FIELD_MAPPING_COPY.SAVE_ERROR}
        </p>
      )}
      <MappingPreviewPanel
        config={draft.config}
        tasks={tasks}
        tasksPending={tasksPending}
        tasksError={tasksError}
        isActiveInstance={isActiveInstance}
        onQuickAdd={draft.addRule}
        onTasksRetry={onTasksRetry}
      />
    </FormModal>
  );
};