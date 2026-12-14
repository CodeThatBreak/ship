'use client';
/**
 * The template gallery's "Copy webhook payload" table action: the dialog picks
 * the delivery's repo + harness (+ its exec mode), builds the request body,
 * and shows the whole curl that sends it. It is also the single home for the
 * hook details — the endpoint and shared secret (masked, reveal/copy) — the
 * editor's flow-settings drawer no longer repeats them.
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy } from 'lucide-react';
import { Button } from '../../../ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../../ui/dialog';
import { ScrollArea } from '../../../ui/scroll-area';
import { useCopy } from '@/hooks/useCopy';
import { queryKeys } from '@/constants/queryKeys';
import { settingsQueryOptions, reposQueryOptions, reposFromQueryData } from '@/components/settings/queries';
import type { Harness } from '@/types/settings';
import { fetchWebhookContext, sampleValue, shellSingleQuoted } from './webhookPayloadUtils';
import { WebhookRepoField } from './components/WebhookRepoField';
import { WebhookHarnessFields } from './components/WebhookHarnessFields';
import { WebhookPayloadBlock } from './components/WebhookPayloadBlock';
import { WebhookInboundHookField } from './components/WebhookInboundHookField';
import { WebhookCurlField } from './components/WebhookCurlField';
import { WebhookLoadErrorAlert } from './components/WebhookLoadErrorAlert';

export const WebhookPayloadDialog = ({
  template,
  defaultRepoId,
  onClose,
}: {
  template: { id: string; name: string } | null;
  defaultRepoId?: string | null;
  onClose: () => void;
}) => {
  const open = template != null;
  const templateId = template?.id ?? '';
  const { copied, copy } = useCopy();

  const [repoId, setRepoId] = useState<string | null>(null);
  const [harnessKey, setHarnessKey] = useState<string | null>(null);
  const [mode, setMode] = useState<string | null>(null);
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);

  const settingsQuery = useQuery({
    ...settingsQueryOptions(),
    enabled: open,
  });
  const reposQuery = useQuery({
    ...reposQueryOptions(),
    enabled: open,
  });
  const contextQuery = useQuery({
    queryKey: queryKeys.templates.webhook(templateId),
    queryFn: () => fetchWebhookContext(templateId),
    enabled: open,
  });

  const repos = reposFromQueryData(reposQuery.data);
  const settings = settingsQuery.data ?? null;
  const loading = settingsQuery.isPending || reposQuery.isPending || (open && contextQuery.isPending);
  const failed = (open && contextQuery.isError) || reposQuery.isError || settingsQuery.isError;

  const repo = repos.find(r => r.id === (repoId ?? defaultRepoId ?? '')) ?? repos[0] ?? null;
  const harnesses = settings?.harnesses ?? [];
  const harness: Harness | null =
    harnesses.find(h => h.key === (harnessKey ?? settings?.defaultHarness ?? '')) ?? harnesses[0] ?? null;
  const modeValue: string | null =
    harness?.modes.find(m => m.value === (mode ?? settings?.defaultExecutionMode ?? ''))?.value ??
    harness?.modes[0]?.value ??
    null;

  const payload = {
    ...(repo ? { repo: repo.name } : {}),
    ...(modeValue ? { execution_mode: modeValue } : {}),
    ...Object.fromEntries((contextQuery.data?.fields ?? []).map(f => [f.key, sampleValue(f)])),
  };
  const payloadText = JSON.stringify(payload, null, 2);
  const hook = contextQuery.data?.hook ?? null;
  const curlText = hook
    ? `curl -X POST ${origin}/api/hooks/${hook.id} ` +
      `-H "content-type: application/json" ` +
      `-H "webhook-id: demo-delivery-1" ` +
      `-H "webhook-timestamp: $(date +%s)" ` +
      `-H "x-devflow-secret: ${hook.secret}" ` +
      `-d ${shellSingleQuoted(payloadText)}`
    : null;
  let curlBefore = '';
  let curlAfter = '';
  if (hook && curlText) {
    const parts = curlText.split(hook.secret);
    curlBefore = parts[0] ?? '';
    curlAfter = parts.slice(1).join(hook.secret);
  }

  const retry = () => {
    void settingsQuery.refetch();
    void reposQuery.refetch();
    void contextQuery.refetch();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={v => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[560px]">
        <div className="grid max-h-[calc(100dvh-2rem)] min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
          <DialogHeader className="border-b border-border pr-12 pt-5 pb-3 px-5">
            <DialogTitle>Copy webhook payload.{template?.name ?? ''}</DialogTitle>
          </DialogHeader>
          <ScrollArea className="min-h-0">
            <div className="grid gap-3 px-5 py-4">
              <p className="text-[12px] text-muted-foreground m-0">
                Pick what the delivery pins. The engine consumes these at flow start. The remaining body fields must match
                the template&apos;s start contract (<code className="font-mono">{'{{trigger.payload.*}}'}</code>).
              </p>

              {!loading && failed && <WebhookLoadErrorAlert onRetry={retry} />}

              <WebhookRepoField
                repos={repos}
                repo={repo}
                pending={reposQuery.isPending}
                error={reposQuery.isError}
                onChange={setRepoId}
              />

              <WebhookHarnessFields
                harnesses={harnesses}
                harness={harness}
                modeValue={modeValue}
                pending={settingsQuery.isPending}
                onHarnessChange={setHarnessKey}
                onModeChange={setMode}
              />

              <WebhookPayloadBlock
                payloadText={payloadText}
                pending={contextQuery.isPending}
                copied={copied}
                onCopy={() => void copy(payloadText)}
              />

              <WebhookInboundHookField hook={hook} />

              <WebhookCurlField
                curlBefore={curlBefore}
                curlAfter={curlAfter}
                canShowCurl={Boolean(hook && contextQuery.data && !contextQuery.isError)}
                contextError={contextQuery.isError}
                copied={copied}
                onCopy={() => void copy(curlText ?? '')}
              />
            </div>
          </ScrollArea>
          <DialogFooter className="border-t border-border px-5 py-4">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => curlText && void copy(curlText)} disabled={!repo || !modeValue || !curlText}>
              {copied ? <Check size={13} className="text-success" /> : <Copy size={13} />}
              {copied ? 'Curl copied' : 'Copy curl'}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
};
