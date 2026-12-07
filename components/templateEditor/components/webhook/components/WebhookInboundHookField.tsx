'use client';
/**
 * The hook endpoint + shared secret (masked), or the not-provisioned hint.
 */
import { Field, FieldTitle } from '../../../../ui/field';
import { MaskedSecret } from '../../configurator/components/fields/components/MaskedSecret';
import type { HookInfo } from '../webhookPayloadUtils';

export interface WebhookInboundHookFieldProps {
  hook: HookInfo | null;
}

export function WebhookInboundHookField({ hook }: WebhookInboundHookFieldProps) {
  return (
    <Field>
      <FieldTitle className="uppercase tracking-[0.8px] text-muted-foreground text-[11.5px]">Inbound hook</FieldTitle>
      {hook ? (
        <div className="grid gap-1.5">
          <code className="font-mono text-[12px] break-all">POST /api/hooks/{hook.id}</code>
          <MaskedSecret value={hook.secret} />
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground m-0">
          The hook endpoint appears once the template is saved or duplicated.
        </p>
      )}
    </Field>
  );
}
