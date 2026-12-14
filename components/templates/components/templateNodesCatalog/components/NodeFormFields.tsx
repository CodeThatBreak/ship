import { Alert } from '@/components/ui/alert';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { OverlayFormSection } from '@/components/shared/overlayForm/OverlayFormSection';
import type { NodeContract } from '@/components/templateEditor/types';
import type { NodeTemplateKind } from '@/components/templateEditor/boilerplate';
import { DeclarativeConfigFields } from '@/components/templateEditor/components/configurator/components/fields/DeclarativeConfigFields';
import { NODE_FORM_SECTION_ID } from '../constants';
import { NODE_KINDS } from '../../../constants';
import type { NodeFormState } from '@/types/templates';

/**
 * The create/configure overlay form's body: the save error (when present)
 * plus two overlay sections — identity (name, description, the kind select
 * locked while configuring a stored row) and definition (the kind's full
 * definition, rendered by the same schema-driven field machinery the
 * builder drawer uses).
 */
export const NodeFormFields = ({
  form,
  formError,
  hasId,
  onPatch,
  onKindChange,
  contract,
  secretNames,
}: {
  form: NodeFormState;
  /** last save failure, shown above the sections it points at */
  formError: string | null;
  /** true = configuring a stored node (the kind is locked) */
  hasId: boolean;
  onPatch: (patch: Partial<NodeFormState>) => void;
  /** kind switch — the overlay reseeds the definition + description */
  onKindChange: (kind: NodeTemplateKind) => void;
  contract: NodeContract | null;
  /** configured secret names — http nodes' {{secrets.NAME}} chips */
  secretNames: string[] | null;
}) => {
  return (
    <>
      {formError ? <Alert variant="destructive">{formError}</Alert> : null}
      <OverlayFormSection
        id={NODE_FORM_SECTION_ID.IDENTITY}
        title="Identity"
        description="How the node reads in the builder's Library."
      >
        <div className="grid gap-3">
          <Field>
            <FieldLabel htmlFor="node-name">Name</FieldLabel>
            <Input
              id="node-name"
              value={form.name}
              onChange={e => onPatch({ name: e.target.value })}
              placeholder="Summarize diff"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="node-description">Description</FieldLabel>
            <Input
              id="node-description"
              value={form.description}
              onChange={e => onPatch({ description: e.target.value })}
              placeholder="Shows up under the node name in the builder"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="node-kind">Kind</FieldLabel>
            <Select
              value={form.kind}
              onValueChange={v => {
                if (v) onKindChange(v);
              }}
              disabled={hasId}
            >
              <SelectTrigger id="node-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {NODE_KINDS.map(k => (
                  <SelectItem key={k.kind} value={k.kind}>
                    {k.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!hasId && (
              <FieldDescription className="m-0">
                Seeded with a working {form.kind} boilerplate. Tweak it or remap the inputs in the builder; nothing to
                write from scratch.
              </FieldDescription>
            )}
          </Field>
        </div>
      </OverlayFormSection>

      <OverlayFormSection
        id={NODE_FORM_SECTION_ID.DEFINITION}
        title="Definition"
        description="The kind's full definition — seeded with boilerplate, so it runs as-is. Remap inputs and tweak knobs here."
      >
        <DeclarativeConfigFields
          kind={form.kind}
          config={form.config}
          contract={contract}
          secretNames={secretNames}
          onConfigChange={config => onPatch({ config })}
        />
      </OverlayFormSection>
    </>
  );
};
