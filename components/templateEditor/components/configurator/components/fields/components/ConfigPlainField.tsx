'use client';
/**
 * The plain configure-field layout on the shared formFields primitives: each
 * control (the rich select / the text / string / number boxes) carries its
 * own label + description + error wiring, the knob's help renders as the
 * field description, the "Variables ▾" picker rides the label suffix, and
 * the http secrets chip group sits under the field when the caller
 * configured them (Phase 6).
 */
import { NumberField } from '@/components/ui/formFields/NumberField';
import { TextAreaField } from '@/components/ui/formFields/TextAreaField';
import { TextField } from '@/components/ui/formFields/TextField';
import { VariablesPicker } from '../../prompt/components/VariablesPicker';
import { SecretsChipGroup } from './SecretsChipGroup';
import { ConfigSelect } from './ConfigSelect';
import { describeDefault, type ConfigFieldDef } from '../../../../../configFieldLogic';
import type { VarGroup } from '../../../../../variables/types';

export function ConfigPlainField({
  field,
  effective,
  defaultValue,
  secrets,
  varGroups,
  insertRef,
  onChange,
}: {
  field: ConfigFieldDef;
  /** the effective value — the override, else the catalog/class default */
  effective: unknown;
  /** the catalog/class default (shown as placeholder when no override is set) */
  defaultValue?: unknown;
  /** configured secret names (Phase 6, http nodes) — undefined hides the chip group */
  secrets?: string[];
  /** the grouped variable vocabulary (Phase 3) — empty hides the picker */
  varGroups?: VarGroup[];
  insertRef: (ref: string) => void;
  onChange: (v: unknown) => void;
}) {
  const configControlId = `config-${field.key}`;
  const picker = varGroups?.length ? <VariablesPicker groups={varGroups} onInsert={insertRef} /> : null;
  const labelProps = {
    id: configControlId,
    name: field.key,
    label: field.label,
    /** the knob's help as the shared field's description (accessible help text) */
    description: field.help,
    labelSuffix: picker ?? undefined,
  };
  const control =
    field.type === 'select' ? (
      <ConfigSelect
        options={field.options ?? []}
        optionIcons={field.optionIcons}
        effective={effective}
        defaultValue={defaultValue}
        defaultLabel={describeDefault(defaultValue)}
        {...labelProps}
        onChange={onChange}
      />
    ) : field.type === 'text' ? (
      <TextAreaField
        {...labelProps}
        value={typeof effective === 'string' ? effective : effective != null ? JSON.stringify(effective, null, 2) : ''}
        onChange={v => onChange(v || undefined)}
        rows={5}
        inputClassName="font-mono text-[12px]"
        placeholder={describeDefault(defaultValue)}
      />
    ) : field.type === 'string' ? (
      <TextField
        {...labelProps}
        value={typeof effective === 'string' ? effective : ''}
        onChange={v =>
          onChange(
            v === '' && field.nullable
              ? null // "cleared" the override — don't snap back to the default
              : v || undefined
          )
        }
        inputClassName="font-mono text-[12.5px]"
        placeholder={describeDefault(defaultValue)}
      />
    ) : (
      <NumberField
        {...labelProps}
        value={typeof effective === 'number' ? String(effective) : ''}
        onChange={v => onChange(v === '' ? undefined : Number(v))}
        placeholder={describeDefault(defaultValue)}
        min={field.min}
        max={field.max}
        step={field.step}
      />
    );
  return (
    <>
      {control}
      {secrets != null && <SecretsChipGroup names={secrets} onInsert={insertRef} />}
    </>
  );
}
