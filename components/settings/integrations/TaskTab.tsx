'use client';
import { useCallback, useState } from 'react';
import { JiraIcon } from '../icons/JiraIcon';
import { ConfirmDeleteDialog } from '@/components/shared/ConfirmDeleteDialog';
import { INSTANCE_SURFACE, PROVIDER_KIND } from './constants/providers';
import { useConnectForm } from './hooks/useConnectForm';
import { useRecordTestResult, testResultKey, useTestResults } from './hooks/useTestResults';
import { useConnectInstance, useInstances, useRemoveInstance, useTestInstance } from './hooks/useInstances';
import { ConnectEmpty } from './components/connect/ConnectEmpty';
import { ConnectModal } from './components/connect/ConnectModal';
import { EditInstanceModal } from './components/instances/editInstance/EditInstanceModal';
import { InstanceCard } from './components/instances/InstanceCard';
import { InstanceList } from './components/instances/InstanceList';
import { FieldMappingSection } from './components/instances/fieldMapping/FieldMappingSection';
import { TaskConnectFields } from './components/connect/TaskConnectFields';
import type { TabProps } from './types';

// ── Task tab (task providers — Jira for now) ────────────────────────────────

export function TaskTab({ open, onOpenChange, onError }: TabProps) {
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const { instances, isPending, isError, refetch } = useInstances(INSTANCE_SURFACE.TASK, PROVIDER_KIND.JIRA);
  const connect = useConnectInstance(INSTANCE_SURFACE.TASK, PROVIDER_KIND.JIRA);
  const remove = useRemoveInstance(INSTANCE_SURFACE.TASK, PROVIDER_KIND.JIRA);
  const test = useTestInstance(INSTANCE_SURFACE.TASK, PROVIDER_KIND.JIRA);
  const recordTest = useRecordTestResult();
  const testResults = useTestResults();
  const { state, setProvider, setHosting, setField, reset } = useConnectForm();

  const { provider, hosting, fields } = state;
  const isCustom = hosting === 'custom';
  const canConnect =
    provider === PROVIDER_KIND.JIRA &&
    hosting !== '' &&
    Boolean(fields.baseUrl) &&
    Boolean(fields.email) &&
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
        baseUrl: fields.baseUrl,
        email: fields.email,
        token: fields.token,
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
        onSuccess: result => recordTest.mutate({ provider: PROVIDER_KIND.JIRA, id, result }),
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
    <section data-host={PROVIDER_KIND.JIRA} className="flex flex-1 flex-col">
      <InstanceList
        isError={isError}
        onRetry={retryList}
        isPending={isPending}
        isEmpty={instances.length === 0}
        empty={
          <ConnectEmpty
            icon={<JiraIcon />}
            title="No task provider connected"
            description="Connect a task provider, Jira for now, to bring in tasks."
            onConnect={() => onOpenChange(true)}
          />
        }
      >
        {instances.map(i => (
          <InstanceCard
            key={i.id}
            icon={<JiraIcon size={15} />}
            instance={i}
            testing={test.isPending && test.variables === i.id}
            testResult={testResults[testResultKey(PROVIDER_KIND.JIRA, i.id)]}
            onTest={runTest}
            onEdit={requestEdit}
            onDelete={requestDelete}
            deleting={remove.isPending && remove.variables === i.id}
          >
            <FieldMappingSection kind={PROVIDER_KIND.JIRA} instance={i} />
          </InstanceCard>
        ))}
      </InstanceList>

      <ConnectModal
        open={open}
        onClose={close}
        title="Connect Jira"
        canSubmit={canConnect}
        submitting={connect.isPending}
        onSubmit={submit}
      >
        <TaskConnectFields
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
          surface={INSTANCE_SURFACE.TASK}
          kind={PROVIDER_KIND.JIRA}
          title="Edit Jira instance"
          instance={editingInstance}
          onClose={() => setEditingId(null)}
          onError={onError}
        />
      )}

      <ConfirmDeleteDialog
        open={pendingDeleteId != null}
        onClose={() => setPendingDeleteId(null)}
        title="Remove Jira connection?"
        description={
          <>
            Disconnects{' '}
            <span className="font-medium">{pendingInstance?.name || pendingInstance?.baseUrl || 'this instance'}</span>{' '}
            and deletes its stored credentials.
          </>
        }
        busy={remove.isPending}
        confirmLabel="Remove connection"
        onConfirm={confirmRemove}
      />
    </section>
  );
}
