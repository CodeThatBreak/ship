'use client';

import { Braces } from 'lucide-react';
import { StartFieldInput } from '@/modules/startContract/components/StartFieldInput';
import type { StartContractField, StartContractValidationFailure } from '@/modules/startContract/types';

/** The selected template's Start contract, captured before the flow is created. */
export function StartValuesForm({
  fields,
  values,
  onChange,
  error,
}: {
  fields: StartContractField[];
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  error?: StartContractValidationFailure | null;
}) {
  return (
    <section aria-labelledby="start-values-heading" className="grid gap-3.5 border-t border-border pt-4">
      <div className="grid gap-1">
        <h3 id="start-values-heading" className="m-0 flex items-center gap-1.5 text-[13px] font-semibold">
          <Braces size={13} /> Start values
        </h3>
        <p className="m-0 text-[12px] leading-relaxed text-muted-foreground">
          Captured with the flow for automatic, manual, and approval starts.
        </p>
      </div>
      <div className="grid gap-3.5">
        {fields.map(field => (
          <StartFieldInput
            key={field.key}
            field={field}
            value={values[field.key]}
            onChange={onChange}
            error={error?.fieldKey === field.key ? error.error : undefined}
          />
        ))}
      </div>
      {error && !error.fieldKey && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error.error}
        </p>
      )}
    </section>
  );
}
