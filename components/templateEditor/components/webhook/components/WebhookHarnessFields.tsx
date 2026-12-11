'use client';
/**
 * The delivery harness + execution-mode pickers.
 */
import { Field, FieldLabel } from '../../../../ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../../ui/select';
import { Skeleton } from '../../../../ui/skeleton';
import { SettingsIntegrationsHarnessPath } from '@/components/shared/settingsPathLinks';
import type { Harness } from '@/types/settings';

export interface WebhookHarnessFieldsProps {
  harnesses: Harness[];
  harness: Harness | null;
  modeValue: string | null;
  pending: boolean;
  onHarnessChange: (key: string | null) => void;
  onModeChange: (value: string | null) => void;
}

export function WebhookHarnessFields({
  harnesses,
  harness,
  modeValue,
  pending,
  onHarnessChange,
  onModeChange,
}: WebhookHarnessFieldsProps) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Field>
        <FieldLabel htmlFor="webhook-harness">Harness</FieldLabel>
        {pending ? (
          <Skeleton className="h-9 rounded-lg" />
        ) : harness ? (
          <Select value={harness.key} onValueChange={onHarnessChange}>
            <SelectTrigger id="webhook-harness" className="w-full rounded-lg border-border bg-card" aria-label="Harness">
              <SelectValue>{harness.label}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {harnesses.map((h: Harness) => (
                <SelectItem key={h.key} value={h.key}>
                  {h.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
        <div
          className="flex h-9 items-center rounded-lg border border-dashed border-border bg-muted/30 px-3 text-[12.5px] text-muted-foreground"
          aria-disabled
        >
          no harness connected — <SettingsIntegrationsHarnessPath className="inline" />
          </div>
        )}
      </Field>
      <Field>
        <FieldLabel htmlFor="webhook-mode">Mode</FieldLabel>
        {pending ? (
          <Skeleton className="h-9 rounded-lg" />
        ) : harness?.modes.length ? (
          <Select value={modeValue ?? ''} onValueChange={onModeChange}>
            <SelectTrigger
              id="webhook-mode"
              className="w-full rounded-lg border-border bg-card"
              aria-label="Execution mode"
            >
              <SelectValue>{harness.modes.find(m => m.value === modeValue)?.label ?? ''}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {harness.modes.map(m => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                  {!m.configured && ' · not configured'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <div
            className="flex h-9 items-center rounded-lg border border-dashed border-border bg-muted/30 px-3 text-[12.5px] text-muted-foreground"
            aria-disabled
          >
            —
          </div>
        )}
      </Field>
    </div>
  );
}
