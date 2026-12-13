'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/constants/queryKeys';
import { apiGet } from '@/hooks/api/utils/apiClient';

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
};

const SANDBOX_LOGS_TAIL = 500;
const LIVE_POLL_MS = 3000;

/** The sandbox snapshot's read — fetched only while `enabled` (the log drawer
 *  open, or the timeline streaming while the node runs); polled live while
 *  the node runs. `keepPreviousData` keeps the last tail on screen across
 *  refetches (no skeleton flash). */
export const useSandboxSnapshot = (flowId: string, nodeKey: string, enabled: boolean, live: boolean) =>
  useQuery({
    queryKey: queryKeys.flows.sandbox(flowId, nodeKey),
    queryFn: () =>
      apiGet<{ sandbox: SandboxSnapshot }>(`/api/flows/${flowId}/nodes/${nodeKey}/sandbox?tail=${SANDBOX_LOGS_TAIL}`),
    enabled,
    refetchInterval: live ? LIVE_POLL_MS : false,
    placeholderData: keepPreviousData,
  });
