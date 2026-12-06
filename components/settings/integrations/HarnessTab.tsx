'use client';
import { useCallback, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { CursorIcon } from '../icons/CursorIcon';
import { ConfirmDeleteDialog } from '@/components/shared/ConfirmDeleteDialog';
import { useSettingsQuery } from '../hooks/useSettingsQuery';
import { CURSOR_HARNESS, PROVIDER_KIND } from './constants/providers';
import { useConnectForm } from './hooks/useConnectForm';
import { useUpdateCursorApiKey } from './hooks/useCursorApiKey';
import { ConnectEmpty } from './components/connect/ConnectEmpty';
import { ConnectModal } from './components/connect/ConnectModal';
import { InstanceCard } from './components/instances/InstanceCard';
import { LocalAgentOptions } from './components/LocalAgentOptions';
import { LocalAgentOptionsSkeleton } from './components/LocalAgentOptionsSkeleton';
import { ProviderSelect } from './components/ProviderSelect';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useLocalAgentOptions } from './hooks/useLocalAgentOptions';
import type { TabProps } from './types';

// ── Harness tab (agent runners — Cursor for now) ────────────────────────────

// hoisted option list — referentially stable across renders
const CURSOR_PROVIDER_OPTIONS = [
  {
    value: PROVIDER_KIND.CURSOR,
    label: 'Cursor',
    icon: <CursorIcon size={14} />,
  },
] as const;

export function HarnessTab({ open, onOpenChange, onError }: TabProps) {
  const [pendingClearKey, setPendingClearKey] = useState(false);
  const { settings, isError: settingsLoadFailed, refetch } = useSettingsQuery();
  const setCursorKey = useUpdateCursorApiKey();
  const localAgent = useLocalAgentOptions(onError);
  const { state, setProvider, setField, reset } = useConnectForm();

  const keySet = settings?.status.cursorApiKeySet ?? false;
  const { provider, fields } = state;
  const canConnect = provider === PROVIDER_KIND.CURSOR && Boolean(fields.apiKey);

  // closing (cancel, backdrop, or success) always rolls the stepper back;
  // `reset` is stable so this callback keeps its identity between renders
  const close = useCallback(() => {
    reset();
    onOpenChange(false);
  }, [reset, onOpenChange]);

  const requestClearKey = useCallback((instanceId: string) => {
    if (instanceId !== CURSOR_HARNESS.INSTANCE_ID) return;
    setPendingClearKey(true);
  }, []);

  const updateKey = useCallback(
    (apiKey: string) => {
      setCursorKey.mutate(apiKey, {
        onSuccess: () => {
          close();
          onError(null);
        },
        onError: e => onError(e.message),
      });
    },
    [setCursorKey, close, onError]
  );

  return (
    <section data-harness={PROVIDER_KIND.CURSOR} className="flex flex-1 flex-col">
      {settingsLoadFailed ? (
        <p className="text-[13px] text-destructive m-0 flex items-center gap-2">
          Couldn&apos;t load harness settings.
          <Button variant="outline" size="xs" onClick={() => void refetch()}>
            <RefreshCw size={12} /> Retry
          </Button>
        </p>
      ) : !keySet ? (
        <ConnectEmpty
          icon={<CursorIcon />}
          title="No harness connected"
          description="Connect an agent harness — Cursor for now — to run your agents."
          onConnect={() => onOpenChange(true)}
        />
      ) : (
        <div className="grid gap-2.5 content-start">
          <InstanceCard
            icon={<CursorIcon size={16} />}
            instance={{
              id: CURSOR_HARNESS.INSTANCE_ID,
              name: 'Cursor',
              baseUrl: CURSOR_HARNESS.API_BASE_URL,
              tokenMasked: 'API key set',
            }}
            onDelete={requestClearKey}
            deleting={setCursorKey.isPending && setCursorKey.variables === ''}
          >
            {/* local-run execution settings live inside the harness card once connected */}
            {localAgent.options ? (
              <LocalAgentOptions
                options={localAgent.options}
                savingField={localAgent.savingField}
                onToggle={localAgent.toggle}
              />
            ) : (
              <LocalAgentOptionsSkeleton />
            )}
          </InstanceCard>
        </div>
      )}

      <ConnectModal
        open={open}
        onClose={close}
        title="Connect Cursor"
        canSubmit={canConnect}
        submitting={setCursorKey.isPending}
        onSubmit={() => updateKey(fields.apiKey ?? '')}
      >
        <Field>
          <FieldLabel htmlFor="cursor-provider">Provider</FieldLabel>
          <ProviderSelect
            id="cursor-provider"
            value={provider}
            onChange={setProvider}
            options={CURSOR_PROVIDER_OPTIONS}
          />
        </Field>

        {provider === PROVIDER_KIND.CURSOR && (
          <Field>
            <FieldLabel htmlFor="cursor-api-key">API key</FieldLabel>
            <Input
              id="cursor-api-key"
              placeholder="Cursor API key"
              type="password"
              value={fields.apiKey ?? ''}
              onChange={e => setField('apiKey', e.target.value)}
              className="font-mono text-[12px]"
            />
            <a
              href={CURSOR_HARNESS.DASHBOARD_API_URL}
              target="_blank"
              rel="noreferrer"
              className="text-[12px] text-info hover:underline"
            >
              Create a key at cursor.com/dashboard/api ↗
            </a>
          </Field>
        )}
      </ConnectModal>

      <ConfirmDeleteDialog
        open={pendingClearKey}
        onClose={() => setPendingClearKey(false)}
        title="Clear Cursor API key?"
        description="Removes the stored key. Local agent runs won't work until you connect again."
        busy={setCursorKey.isPending}
        confirmLabel="Clear API key"
        onConfirm={() => {
          setCursorKey.mutate('', {
            onSuccess: () => {
              setPendingClearKey(false);
              onError(null);
            },
            onError: e => onError(e.message),
          });
        }}
      />
    </section>
  );
}
