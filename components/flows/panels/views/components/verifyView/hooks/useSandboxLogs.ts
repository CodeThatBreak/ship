'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/constants/queryKeys';
import { apiGet } from '@/hooks/api/utils/apiClient';

/** Client mirror of the sandbox snapshot the log-drawer route returns
 *  (`SandboxManager.describeNode` through GET …/sandbox). Null status = the
 *  node has no sandbox row; null logs with a live status = the container
 *  could not be read. */
export type SandboxSnapshot = {
  status: string | null;
  baseUrl: string | null;
  logs: string | null;
};

const SANDBOX_LOGS_TAIL = 500;
const LIVE_POLL_MS = 3000;

/** The container-log drawer's read — fetched only while the drawer is open;
 *  polled live while the node runs, manual refetch otherwise. `keepPreviousData`
 *  keeps the last tail on screen across refetches (no skeleton flash). */
export const useSandboxLogs = (flowId: string, nodeKey: string, open: boolean, live: boolean) =>
  useQuery({
    queryKey: queryKeys.flows.sandbox(flowId, nodeKey),
    queryFn: () =>
      apiGet<{ sandbox: SandboxSnapshot }>(`/api/flows/${flowId}/nodes/${nodeKey}/sandbox?tail=${SANDBOX_LOGS_TAIL}`),
    enabled: open,
    refetchInterval: live ? LIVE_POLL_MS : false,
    placeholderData: keepPreviousData,
  });
