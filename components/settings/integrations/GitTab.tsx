'use client';
import { useCallback, useState } from 'react';
import { GitLabIcon } from '../icons/GitLabIcon';
import { ConfirmDeleteDialog } from '@/components/shared/ConfirmDeleteDialog';
import { INSTANCE_SURFACE, PROVIDER_KIND } from './constants/providers';
import { useConnectForm } from './hooks/useConnectForm';
import { useRecordTestResult, testResultKey, useTestResults } from './hooks/useTestResults';
import { useConnectInstance, useInstances, useRemoveInstance, useTestInstance } from './hooks/useInstances';
import { parseLabels } from './utils/parseLabels';
import { ConnectEmpty } from './components/connect/ConnectEmpty';
import { ConnectModal } from './components/connect/ConnectModal';
import { EditInstanceModal } from './components/instances/editInstance/EditInstanceModal';
import { InstanceCard } from './components/instances/InstanceCard';
import { InstanceList } from './components/instances/InstanceList';
import { GitConnectFields } from './components/connect/GitConnectFields';
import type { TabProps } from './types';

// ── Git tab (git hosts — GitLab for now) ────────────────────────────────────

export function GitTab({ open, onOpenChange, onError }: TabProps) {
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const { instances, isPending, isError, refetch } = useInstances(INSTANCE_SURFACE.HOST, PROVIDER_KIND.GITLAB);
  const connect = useConnectInstance(INSTANCE_SURFACE.HOST, PROVIDER_KIND.GITLAB);
  const remove = useRemoveInstance(INSTANCE_SURFACE.HOST, PROVIDER_KIND.GITLAB);
  const test = useTestInstance(INSTANCE_SURFACE.HOST, PROVIDER_KIND.GITLAB);
  const recordTest = useRecordTestResult();
  const testResults = useTestResults();
  const { state, setProvider, setHosting, setField, reset } = useConnectForm();

  const { provider, hosting, fields } = state;
  const isCustom = hosting === 'custom';
  const canConnect =
    provider === PROVIDER_KIND.GITLAB &&
    hosting !== '' &&
    (isCustom ? Boolean(fields.baseUrl) : true) &&
    Boolean(fields.token);

  // closing (cancel, backdrop, or success) always rolls the stepper back;
  // `reset` is stable so this callback keeps its identity between renders
  const close = useCallback(() => {
    reset();
    onOpenChange(false);
  }, [reset, onOpenChange]);

  const submit = () => {
    connect.mutate(
      {
        name: isCustom ? fields.name : null,
        baseUrl: isCustom ? fields.baseUrl : 'https://gitlab.com',
        token: fields.token,
        labels: parseLabels(fields.labels),
      },
      {
        onSuccess: () => {
          close();
          onError(null);
        },
        onError: e => onError(e.message),
      }
    );
  };

  const runTest = useCallback(
    (id: string) => {
      test.mutate(id, {
        onSuccess: result => recordTest.mutate({ provider: PROVIDER_KIND.GITLAB, id, result }),
        onError: e => onError(e.message),
      });
    },
    [test, recordTest, onError]
  );

  const requestDelete = useCallback((id: string) => {
    setPendingDeleteId(id);
  }, []);

  const requestEdit = useCallback((id: string) => {
    setEditingId(id);
  }, []);

  const retryList = useCallback(() => {
    void refetch();
  }, [refetch]);

  const pendingInstance = pendingDeleteId ? (instances.find(i => i.id === pendingDeleteId) ?? null) : null;
  const editingInstance = editingId ? (instances.find(i => i.id === editingId) ?? null) : null;

  const confirmRemove = () => {
    if (!pendingDeleteId) return;
    remove.mutate(pendingDeleteId, {
      onSuccess: () => {
        setPendingDeleteId(null);
        onError(null);
      },
      onError: e => onError(e.message),
    });
  };

  return (
    <section data-host={PROVIDER_KIND.GITLAB} className="flex flex-1 flex-col">
      <InstanceList
        isError={isError}
        onRetry={retryList}
        isPending={isPending}
        isEmpty={instances.length === 0}
        empty={
          <ConnectEmpty
            icon={<GitLabIcon />}
            title="No git provider connected"
            description="Connect a GitLab instance, cloud (gitlab.com) or self-hosted, to work with your repos."
            onConnect={() => onOpenChange(true)}
          />
        }
      >
        {instances.map(i => (
          <InstanceCard
            key={i.id}
            icon={<GitLabIcon size={16} />}
            instance={i}
            testing={test.isPending && test.variables === i.id}
            testResult={testResults[testResultKey(PROVIDER_KIND.GITLAB, i.id)]}
            onTest={runTest}
            onEdit={requestEdit}
            onDelete={requestDelete}
            deleting={remove.isPending && remove.variables === i.id}
          />
        ))}
      </InstanceList>

      <ConnectModal
        open={open}
        onClose={close}
        title="Connect GitLab"
        canSubmit={canConnect}
        submitting={connect.isPending}
        onSubmit={submit}
      >
        <GitConnectFields
          provider={provider}
          hosting={hosting}
          fields={fields}
          isCustom={isCustom}
          onProviderChange={setProvider}
          onHostingChange={setHosting}
          onFieldChange={setField}
        />
      </ConnectModal>

      {editingInstance && (
        <EditInstanceModal
          surface={INSTANCE_SURFACE.HOST}
          kind={PROVIDER_KIND.GITLAB}
          title="Edit GitLab instance"
          instance={editingInstance}
          onClose={() => setEditingId(null)}
          onError={onError}
        />
      )}

      <ConfirmDeleteDialog
        open={pendingDeleteId != null}
        onClose={() => setPendingDeleteId(null)}
        title="Remove GitLab connection?"
        description={
          <>
            Disconnects{' '}
            <span className="font-medium">{pendingInstance?.name || pendingInstance?.baseUrl || 'this instance'}</span>{' '}
            and deletes its stored token.
          </>
        }
        busy={remove.isPending}
        confirmLabel="Remove connection"
        onConfirm={confirmRemove}
      />
    </section>
  );
}
