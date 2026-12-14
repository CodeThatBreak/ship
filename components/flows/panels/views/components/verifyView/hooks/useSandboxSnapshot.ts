'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/constants/queryKeys';
import { apiGet } from '@/hooks/api/utils/apiClient';
import { SANDBOX_LOGS_TAIL, SANDBOX_SNAPSHOT_POLL_MS } from '../constants/sandbox';

/** Client mirror of the snapshot's allocated-limits subset (the persisted
 *  spec snapshot) — each field null when the row's spec omits it. */
export type SandboxSnapshotSpec = {
  image: string | null;
  containerPort: number | null;
  cpus: number | null;
  memoryMb: number | null;
};

/** Client mirror of the sandbox snapshot the sandbox route returns
 *  (`SandboxManager.describeNode` through GET …/sandbox). Null status = the
 *  node has no sandbox row; null logs with a live status = the container
 *  could not be read. */
export type SandboxSnapshot = {
  status: string | null;
  baseUrl: string | null;
  logs: string | null;
  containerName: string | null;
  spec: SandboxSnapshotSpec | null;
  provisionStartedAt: string | null;
  phase: string | null;
  /** the provisioning failure's reason — non-null only on a failed row */
  error: string | null;
};

/** The sandbox snapshot's read — polled every {@link SANDBOX_SNAPSHOT_POLL_MS} while
 *  `enabled` (the verify panel is mounted): sandbox transitions driven from
 *  the panel itself (preview deploy/teardown) change no node status, so
 *  there is no flow poll to piggyback on — an idle poll that waited for a
 *  row to already exist never saw the first bring-up land. One row read per
 *  tick, scoped to the open panel. `keepPreviousData` keeps the last tail
 *  on screen across refetches (no skeleton flash). */
export const useSandboxSnapshot = (flowId: string, nodeKey: string, enabled: boolean) =>
  useQuery({
    queryKey: queryKeys.flows.sandbox(flowId, nodeKey),
    queryFn: () =>
      apiGet<{ sandbox: SandboxSnapshot }>(`/api/flows/${flowId}/nodes/${nodeKey}/sandbox?tail=${SANDBOX_LOGS_TAIL}`),
    enabled,
    refetchInterval: SANDBOX_SNAPSHOT_POLL_MS,
    placeholderData: keepPreviousData,
  });
