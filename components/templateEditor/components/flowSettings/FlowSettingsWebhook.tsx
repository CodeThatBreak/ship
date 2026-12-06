"use client";
/**
 * The webhook section: the template's always-provisioned inbound hook
 * endpoint (secret masked, reveal/copy). Its own collapsible section, split
 * from the delivery filter — the filter decides which deliveries start a
 * flow; the hook is the endpoint they arrive at.
 */
import { ConfigFieldSection } from '../configurator/components/fields/components/ConfigFieldSection';
import { HookCard } from '../webhook/HookCard';
import type { FlowSettingsHook } from './FlowSettings';

export function FlowSettingsWebhook({
  hook,
}: {
  /** the provisioned hook (null until the template is saved or duplicated) */
  hook: FlowSettingsHook;
}) {
  return (
    <ConfigFieldSection title="Webhook" bleed>
      {hook && <HookCard hook={hook} />}
      {!hook && (
        <p className="text-[11px] text-muted-foreground m-0">
          The hook endpoint appears once the template is saved or
          duplicated.
        </p>
      )}
    </ConfigFieldSection>
  );
}
