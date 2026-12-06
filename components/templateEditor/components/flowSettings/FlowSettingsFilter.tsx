'use client';
/**
 * The delivery-filter section: which webhook deliveries start a flow, edited
 * through the ConditionBuilder. Its own collapsible section (the Config tab's
 * ConfigFieldSection group), collapsed by default, since an empty filter
 * already means every delivery starts a flow — the collapsed header shows
 * which case is live.
 */
import { ConfigFieldSection } from '../configurator/components/fields/components/ConfigFieldSection';
import { Field, FieldDescription, FieldLabel } from '../../../ui/field';
import { ConditionBuilder } from '../../conditionBuilder/ConditionBuilder';
import { deliveryVarGroups } from '../../variables/groupBuilders';

export function FlowSettingsFilter({
  filter,
  templateId,
  triggerFields,
  readonly,
  onFilterChange,
}: {
  /** the trigger's `filter` expression; null = unset, so every delivery starts a flow */
  filter: string | null;
  /** the owning template's id (Phase 5), the filter's live preview */
  templateId: string;
  /** the start contract's fields — the delivery's payload.* vocabulary */
  triggerFields?: { key: string; label?: string; type?: string }[];
  readonly: boolean;
  onFilterChange: (raw: string | null) => void;
}) {
  return (
    <ConfigFieldSection title="Delivery filter" bleed>
      <FieldDescription>
        A condition sees the delivery body (<code className="font-mono">payload.*</code>) and its headers. It can also
        pin the repo + harness. Build the body from the gallery&apos;s Copy-webhook-payload action.
      </FieldDescription>
      <Field>
        <FieldLabel>Start a flow when</FieldLabel>
        <ConditionBuilder
          value={filter}
          templateId={templateId}
          scope="delivery"
          varGroups={deliveryVarGroups(triggerFields ?? [])}
          placeholder={'payload.event'}
          disabled={readonly}
          onChange={onFilterChange}
        />
      </Field>
    </ConfigFieldSection>
  );
}
