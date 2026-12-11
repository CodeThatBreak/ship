'use client';
import { InlineError } from '@/components/shared/InlineError';
import { FORM_MODAL_WIDTH } from '@/components/shared/FormModal';
import { Modal } from '@/components/shared/Modal';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';
import { EMPTY_FIELD_MAPPINGS, FIELD_MAPPING_COPY } from '@/components/settings/integrations/constants/fieldMapping';
import { useFieldMappings } from '@/components/settings/integrations/hooks/useFieldMappings';
import type { InstanceRow } from '../../../types';
import { FieldMappingEditor } from './FieldMappingEditor';
import { FieldMappingSkeleton } from './FieldMappingSkeleton';

const MODAL_WIDTH = FORM_MODAL_WIDTH.xl;

/**
 * Data-loading shell for the per-instance field-mapping editor
 * (docs/canonical-task-fields-plan.md, PR 4): skeleton while the rules
 * load, error with retry, then the editor.
 */
export const FieldMappingModal = ({
  kind,
  instance,
  onClose,
}: {
  kind: string;
  instance: InstanceRow;
  onClose: () => void;
}) => {
  const mappings = useFieldMappings(kind, instance.id);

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

  return <FieldMappingEditor kind={kind} instance={instance} initial={initial} onClose={onClose} />;
};