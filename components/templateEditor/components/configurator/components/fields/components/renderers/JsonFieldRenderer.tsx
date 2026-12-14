'use client';
/**
 * The `json` renderer: the JSON object knob — local draft, parse on blur,
 * emitting only valid `Record<string, unknown>` values (never a raw string)
 * — on the shared FormField layout (the knob's help as the field
 * description, parse errors in the shared inline-error slot), with the
 * "Variables ▾" picker beside the heading and the http secrets chips under
 * it.
 */
import { useState } from 'react';
import { FormField } from '@/components/ui/formFields/FormField';
import { Textarea } from '@/components/ui/textarea';
import { VariablesPicker } from '../../../prompt/components/VariablesPicker';
import { SecretsChipGroup } from '../SecretsChipGroup';
import { appendConfigRef, describeDefault, effectiveConfigValue } from '../../../../../../configFieldLogic';
import type { ConfigFieldProps } from '../../types/configFieldProps';

const formatJson = (value: unknown): string => {
  if (value == null) return '';
  if (typeof value === 'object' && !Array.isArray(value)) {
    return JSON.stringify(value, null, 2);
  }
  return '';
};

export const JsonFieldRenderer = ({ field, value, defaultValue, secrets, varGroups, onChange }: ConfigFieldProps) => {
  const controlId = `config-${field.key}`;
  const [text, setText] = useState(() => formatJson(effectiveConfigValue(value, defaultValue)));
  const [error, setError] = useState<string | null>(null);

  const commit = (raw: string) => {
    const src = raw.trim();
    if (!src) {
      setError(null);
      onChange(undefined);
      return;
    }
    try {
      const parsed: unknown = JSON.parse(src);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError('Expected a JSON object');
        return;
      }
      setError(null);
      onChange(parsed);
    } catch {
      setError('Invalid JSON');
    }
  };

  const insertRef = (ref: string) => {
    onChange(appendConfigRef(typeof value === 'string' ? value : '', ref));
  };
  const picker = varGroups?.length ? <VariablesPicker groups={varGroups} onInsert={insertRef} /> : null;

  return (
    <>
      <FormField
        id={controlId}
        name={field.key}
        label={field.label}
        description={field.help}
        labelSuffix={picker ?? undefined}
        error={error ?? undefined}
      >
        <Textarea
          id={controlId}
          value={text}
          onChange={e => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onBlur={() => commit(text)}
          rows={5}
          className="font-mono text-[12px]"
          placeholder={describeDefault(defaultValue)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${controlId}-error` : undefined}
        />
      </FormField>
      {secrets != null && <SecretsChipGroup names={secrets} onInsert={insertRef} />}
    </>
  );
};
