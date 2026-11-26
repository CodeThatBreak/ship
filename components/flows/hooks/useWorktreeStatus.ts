"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/constants/queryKeys";
import { fetchJson } from "@/hooks/fetchJson";
import type { WorktreeStatus } from "@/types/flows";

/** Detailed git scans are I/O-heavy on large repos; branch names come from the
 *  flow row, so these optional indicators can refresh less often. */
const WORKTREE_POLL_MS = 60000;

type WorktreeStatusPayload = { statuses?: Record<string, WorktreeStatus> };

/**
 * Per-flow worktree status (dirty / ahead / behind) for local flows, polled
 * every minute while any local flow exists. `placeholderData` keeps the
 * previous statuses visible between polls (no flicker).
 */
export function useWorktreeStatus(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.flows.worktreeStatus,
    queryFn: async () => {
      const payload = await fetchJson<WorktreeStatusPayload>("/api/flows/worktree-status");
      return payload.statuses ?? {};
    },
    enabled,
    staleTime: 0,
    refetchInterval: WORKTREE_POLL_MS,
    placeholderData: keepPreviousData,
  });
}
