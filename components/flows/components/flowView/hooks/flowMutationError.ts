type FlowMutationErrorBody = { error?: string };

/**
 * Shared failure check for the flow-list mutations (delete / finish): the
 * routes answer `{ error }` on failure (the finish route 409s while a node
 * is still running), and that message is what the confirm dialog surfaces.
 * Throws with the server's message so TanStack Query exposes it as `error`.
 */
export async function throwIfFlowMutationFailed(res: Response): Promise<void> {
  const body = (await res.json().catch(() => ({}))) as FlowMutationErrorBody;
  if (!res.ok || body.error) {
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
}
