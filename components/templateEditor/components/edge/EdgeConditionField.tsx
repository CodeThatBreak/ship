/**
 * The edge's activation condition: a shared field wrapper around the
 * structured condition builder (its raw JSONata lands in the edge patch).
 * The vocabulary (varGroups) is derived by the parent — an edge condition
 * sees the whole flow context at traversal time.
 */
import { FormField } from '../../../ui/formFields/FormField';
import { ConditionBuilder } from '../../conditionBuilder/conditionBuilderExports';
import type { VarGroup } from '../../variables';

export function EdgeConditionField({
  condition,
  varGroups,
  templateId,
  readonly,
  onConditionChange,
}: {
  /** the edge's raw condition (null / "" = none — always runs) */
  condition: string | null;
  /** JSONata-stripped variable groups (the builder's pickers' lists) */
  varGroups: VarGroup[];
  templateId: string;
  readonly: boolean;
  /** delegates to the parent's edge patch ({ condition }) */
  onConditionChange: (raw: string | null) => void;
}) {
  return (
    <FormField
      id="edge-condition"
      label="Condition"
      description="The edge runs only when its condition passes. Leave it empty to always run. It's checked against the flow's context as the source node finishes."
    >
      <ConditionBuilder
        value={condition}
        varGroups={varGroups}
        templateId={templateId}
        scope="context"
        placeholder="nodes.build.output.mr_url"
        disabled={readonly}
        onChange={onConditionChange}
      />
    </FormField>
  );
}
