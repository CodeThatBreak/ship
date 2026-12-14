'use client';
import type { Settings } from '@/types/settings';
import { OverlayFormSection } from '@/components/shared/overlayForm/OverlayFormSection';
import { GENERAL_FORM_SECTION_ID } from './constants';
import { CustomNodesSection } from './components/CustomNodesSection';
import { SecretUsageCode } from './components/SecretUsageCode';
import { ExecutionSection } from './components/ExecutionSection';
import { StatusBar } from './components/StatusBar';

/**
 * Settings → General: the overlay-form section cards the page's nav rail
 * scrolls to — status strip, agent-execution defaults (harness → mode
 * cascade + default model) and the custom-node section (write-only secrets
 * + the SSRF HTTP allowlist). Fields keep their immediate-save behavior;
 * loading/error/empty states are handled by the page, so this renders only
 * with live settings.
 */
export const GeneralSection = ({ settings, onError }: { settings: Settings; onError: (e: string | null) => void }) => (
  <>
    <OverlayFormSection
      id={GENERAL_FORM_SECTION_ID.STATUS}
      title="Status"
      description="Harness, local runtime and configured integrations."
    >
      <StatusBar settings={settings} />
    </OverlayFormSection>
    <OverlayFormSection
      id={GENERAL_FORM_SECTION_ID.EXECUTION}
      title="Agent execution"
      description="Defaults every new flow starts with. Changes save as you pick them."
    >
      <ExecutionSection settings={settings} onError={onError} />
    </OverlayFormSection>
    <OverlayFormSection
      id={GENERAL_FORM_SECTION_ID.CUSTOM_NODES}
      title="Custom nodes"
      description={
        <>
          Secrets referenced as <SecretUsageCode /> in HTTP nodes, plus the outbound HTTP allowlist.
        </>
      }
    >
      <CustomNodesSection settings={settings} onError={onError} />
    </OverlayFormSection>
  </>
);
