'use client';
import { InlineError } from '@/components/shared/InlineError';
import { Modal } from '@/components/shared/Modal';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';
import type { LiveTask } from '@/types/tasks';
import { EMPTY_FIELD_MAPPINGS, FIELD_MAPPING_COPY } from '@/components/settings/integrations/constants/fieldMapping';
import { useFieldMappings } from '@/components/settings/integrations/hooks/useFieldMappings';
import { useMappingLiveTasks } from '@/components/settings/integrations/hooks/useMappingLiveTasks';
import type { InstanceRow } from '../../../types';
import { FieldMappingEditor } from './FieldMappingEditor';
import { FieldMappingSkeleton } from './FieldMappingSkeleton';

const MODAL_WIDTH = 'max-w-[560px]! sm:max-w-[560px]!';

/**
 * Data-loading shell for the per-instance field-mapping editor
 * (docs/canonical-task-fields-plan.md, PR 4): skeleton while the rules
 * load, error with retry, then the editor. The live-feed read for the
 * quick-add list is fetched here and passed down as plain data.
 */
export const FieldMappingModal = ({
  kind,
  instance,
  isActiveInstance,
  onClose,
}: {
  kind: string;
  instance: InstanceRow;
  /** Whether this instance is the active (first) one — the live feed browses only that one. */
  isActiveInstance: boolean;
  onClose: () => void;
}) => {
  const mappings = useFieldMappings(kind, instance.id);
  const liveTasks = useMappingLiveTasks();

  if (mappings.isPending) {
    return (
      <Modal open onClose={onClose} title={FIELD_MAPPING_COPY.TITLE} className={MODAL_WIDTH}>
        <FieldMappingSkeleton />
      </Modal>
    );
  }
  if (mappings.isError) {
    return (
      <Modal open onClose={onClose} title={FIELD_MAPPING_COPY.TITLE} className={MODAL_WIDTH}>
        <InlineError message={mappings.errorMessage ?? FIELD_MAPPING_COPY.LOAD_ERROR} onRetry={() => mappings.refetch()} />
      </Modal>
    );
  }

  const initial: TaskFieldMappingConfig = mappings.mappings ?? EMPTY_FIELD_MAPPINGS;
  const tasks: readonly LiveTask[] = liveTasks.tasks;

  return (
    <FieldMappingEditor
      kind={kind}
      instance={instance}
      isActiveInstance={isActiveInstance}
      initial={initial}
      tasks={tasks}
      tasksPending={liveTasks.isPending}
      tasksError={liveTasks.isError}
      onTasksRetry={() => liveTasks.refetch()}
      onClose={onClose}
    />
  );
};