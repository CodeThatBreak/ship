'use client';
/**
 * The Trigger tab's approval-gate row (node-trigger-approval-split plan §6.1):
 * "Wait for approval before continuing" — one toggle available to EVERY node
 * kind. Disabled for debounced triggers (debounced + approval is rejected by
 * the canonical parser); switching the start mode to Debounced clears the
 * flag in TriggerTab.
 */
import { Switch } from '../../../../ui/switch';
import { Field, FieldDescription, FieldLabel } from '../../../../ui/field';
import { APPROVAL_GATE_FIELD } from '../../../constants/editorCopy';

export function ApprovalGateField({
  approval,
  disabled,
  onChange,
}: {
  /** the draft's `wait_for_approval` flag (absent = off) */
  approval: boolean;
  /** debounced start mode — the gate cannot ride a debounced trigger */
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <Field orientation="horizontal">
      <div className="min-w-0 flex-1">
        <FieldLabel htmlFor={APPROVAL_GATE_FIELD.INPUT_ID}>{APPROVAL_GATE_FIELD.LABEL}</FieldLabel>
        <FieldDescription>{APPROVAL_GATE_FIELD.DESCRIPTION}</FieldDescription>
      </div>
      <Switch
        id={APPROVAL_GATE_FIELD.INPUT_ID}
        size="sm"
        checked={approval}
        disabled={disabled}
        onCheckedChange={checked => onChange(checked === true)}
      />
    </Field>
  );
}
