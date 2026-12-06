"use client";
/**
 * The delivery-filter section: which webhook deliveries start a flow, edited
 * through the ConditionBuilder. Its own collapsible section (the Config tab's
 * ConfigFieldSection group) — collapsed by default, since an empty filter
 * already means every delivery starts a flow.
 */
import { ConfigFieldSection } from '../configurator/components/fields/components/ConfigFieldSection';
import { Field, FieldDescription, FieldLabel } from '../../../ui/field';
import { ConditionBuilder } from '../../conditionBuilder/conditionBuilderExports';

export function FlowSettingsFilter({
  filter,
  templateId,
  readonly,
  onFilterChange,
}: {
  /** the trigger's `filter` expression (null = unset → every delivery starts a flow) */
  filter: string | null;
  /** the owning template's id (Phase 5) — the filter's live preview */
  templateId: string;
  readonly: boolean;
  onFilterChange: (raw: string | null) => void;
}) {
  return (
    <ConfigFieldSection title="Delivery filter" bleed>
      <Field>
        <FieldLabel>Filter — which deliveries start a flow?</FieldLabel>
        <ConditionBuilder
          value={filter}
          templateId={templateId}
          scope="delivery"
          placeholder={"payload.event"}
          disabled={readonly}
          onChange={onFilterChange}
        />
        <FieldDescription>
          The delivery starts a flow only when the filter is truthy —
          empty means every delivery. It sees the delivery body (
          <code className="font-mono">payload.*</code>) and headers. A
          delivery can also pin the repo + harness: build the body from
          the gallery&apos;s Copy-webhook-payload action.
        </FieldDescription>
      </Field>
    </ConfigFieldSection>
  );
}
