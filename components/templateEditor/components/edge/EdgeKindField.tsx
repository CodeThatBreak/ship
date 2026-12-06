/**
 * The edge's kind field (next / loop): a shared select whose options describe
 * each kind; the field description below is static. The stored values stay
 * "next"/"loop".
 */
import { SelectOption } from '@/components/shared/SelectOption';
import { SelectField } from '../../../ui/formFields/SelectField';

/** The edge kinds the editor can author (the stored values stay these strings). */
const EDGE_KINDS = ["next", "loop"] as const;

/** Edge kinds as labeled options (the kind select's friendly labels). */
export const EDGE_KIND_OPTIONS: Record<string, { label: string; description: string }> = {
  next: {
    label: "Next",
    description:
      "Runs the target after the source finishes; its output joins the target's input.",
  },
  loop: {
    label: "Loop",
    description:
      "Runs the target again after it finishes, up to the target's retry limit.",
  },
};

export function EdgeKindField({
  kind,
  readonly,
  onKindChange,
}: {
  kind: string;
  readonly: boolean;
  /** delegates to the parent's edge patch ({ kind }) */
  onKindChange: (kind: string) => void;
}) {
  return (
    <SelectField
      id="edge-kind"
      label="Kind"
      value={kind}
      disabled={readonly}
      options={EDGE_KINDS.map((k) => ({
        value: k,
        label: EDGE_KIND_OPTIONS[k].label,
        hint: EDGE_KIND_OPTIONS[k].description,
      }))}
      onValueChange={onKindChange}
      triggerClassName="w-full rounded-lg border-border bg-card"
      description="Chooses what runs after the source finishes: the next node, or the target again for a loop."
      renderOption={(o) => (
        <SelectOption
          label={String(o.label)}
          description={o.hint != null ? String(o.hint) : ""}
        />
      )}
    />
  );
}
