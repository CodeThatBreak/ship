'use client';
import { useCallback, useState } from 'react';
import { Save } from 'lucide-react';
import { toast } from '@/components/ui/toast';
import { FormModal } from '@/components/shared/FormModal';
import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { TabsContent } from '@/components/ui/tabs';
import { errorMessageOf } from '@/hooks/api/helpers/apiHelpers';
import { TASK_MAPPING_RULES_MAX } from '@/modules/taskMapping/schemas';
import type { TaskFieldKind, TaskFieldMappingConfig } from '@/modules/taskMapping/types';
import { FIELD_KIND_LABELS, FIELD_MAPPING_COPY, TASK_FIELD_KINDS } from '@/components/settings/integrations/constants/fieldMapping';
import { usePutFieldMappings } from '@/components/settings/integrations/hooks/useFieldMappings';
import { useFieldMappingDraft } from '@/components/settings/integrations/hooks/useFieldMappingDraft';
import type { InstanceRow } from '../../../types';
import { MappingKindSection } from './MappingKindSection';

/**
 * The field-mapping editor proper (owns the draft + the save mutation);
 * the modal's data-loading shell lives in `FieldMappingModal`. One tab per
 * field kind (status / priority / issue type), each holding that kind's
 * ordered, drag-reorderable rule list.
 */
export const FieldMappingEditor = ({
  kind,
  instance,
  initial,
  onClose,
}: {
  kind: string;
  instance: InstanceRow;
  initial: TaskFieldMappingConfig;
  onClose: () => void;
}) => {
  const draft = useFieldMappingDraft(initial);
  const save = usePutFieldMappings(kind, instance.id);
  const [activeKind, setActiveKind] = useState<TaskFieldKind>(TASK_FIELD_KINDS[0]);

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

  return (
    <FormModal
      open
      onClose={onClose}
      title={`${FIELD_MAPPING_COPY.TITLE} — ${instance.name || instance.baseUrl}`}
      width="xl"
      submitLabel={FIELD_MAPPING_COPY.SAVE}
      submitIcon={<Save size={13} />}
      canSubmit={draft.validation.isValid && !save.isPending}
      submitting={save.isPending}
      onSubmit={submit}
    >
      <p className="text-[12.5px] leading-relaxed text-muted-foreground">{FIELD_MAPPING_COPY.ORDER_HINT}</p>
      <ControlledTabs
        items={TASK_FIELD_KINDS.map(fieldKind => ({ value: fieldKind, label: FIELD_KIND_LABELS[fieldKind] }))}
        value={activeKind}
        onValueChange={setActiveKind}
        ariaLabel={FIELD_MAPPING_COPY.KIND_TABS_LABEL}
        className="gap-3"
      >
        {TASK_FIELD_KINDS.map(fieldKind => (
          <TabsContent key={fieldKind} value={fieldKind}>
            <MappingKindSection
              kind={fieldKind}
              rules={draft.config[fieldKind]}
              ruleErrors={draft.validation.ruleErrors[fieldKind]}
              kindError={draft.validation.kindErrors[fieldKind]}
              canAdd={draft.config[fieldKind].length < TASK_MAPPING_RULES_MAX}
              onAdd={draft.addRule}
              onPatternChange={draft.setPattern}
              onTargetChange={draft.setTarget}
              onRemove={draft.removeRule}
              onReorder={draft.reorderRule}
            />
          </TabsContent>
        ))}
      </ControlledTabs>
      {save.isError && (
        <p role="alert" className="text-[12.5px] text-destructive">
          {errorMessageOf(save.error) ?? FIELD_MAPPING_COPY.SAVE_ERROR}
        </p>
      )}
    </FormModal>
  );
};
