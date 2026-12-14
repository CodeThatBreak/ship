/**
 * T23 API resources/streams: the repo test-setup NDJSON stream aborts its
 * probe on client disconnect (no unhandled close rejection), non-UUID
 * GitLab deliveries are journaled with a synthetic dedup key (a redelivery
 * answers `dedup` instead of double-processing, and handler failures
 * answer 200 like the UUID path), and the health `since` stamp lives in
 * the process-services container.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const probeState = vi.hoisted(() => ({
  signal: undefined as AbortSignal | undefined,
  behavior: 'wait-for-abort' as 'wait-for-abort' | 'succeed',
}));

const webhookState = vi.hoisted(() => {
  const liveKeys = new Map<string, string>();
  let seq = 0;
  return {
    liveKeys,
    enqueue: vi.fn(async ({ dedupKey }: { dedupKey: string }) => {
      const existing = liveKeys.get(dedupKey);
      if (existing) return { id: existing, deduplicated: true };
      seq += 1;
      const id = `job_${seq}`;
      liveKeys.set(dedupKey, id);
      return { id, deduplicated: false };
    }),
    claimById: vi.fn(async (id: string) => ({ id, attempts: 1 })),
    complete: vi.fn<(id: string, attempts: number) => Promise<boolean>>(async () => true),
    fail: vi.fn<(id: string, msg: string, attempts: number) => Promise<{ status: string }>>(async () => ({
      status: 'queued',
    })),
    runWithLeaseHeartbeat: vi.fn(async (_job: unknown, fn: () => Promise<unknown>) => fn()),
    handle: vi.fn(async () => ({})),
    reset: () => {
      liveKeys.clear();
      seq = 0;
    },
  };
});

const healthState = vi.hoisted(() => ({
  held: vi.fn(async (): Promise<boolean> => true),
}));

vi.mock('../lib/git/worktrees/setup/worktreeSetup', () => ({
  worktreeSetup: {
    probe: vi.fn(
      (input: { signal?: AbortSignal; onEvent?: (message: string) => void }) =>
        new Promise<Record<string, unknown>>(resolve => {
          probeState.signal = input.signal;
          input.onEvent?.('working');
          if (probeState.behavior === 'succeed') {
            resolve({ ok: true, actions: [], durationMs: 1 });
            return;
          }
          input.signal?.addEventListener(
            'abort',
            () => resolve({ ok: false, error: 'aborted', actions: [], durationMs: 1 }),
            { once: true }
          );
        })
    ),
  },
}));

vi.mock('../lib/engine/ports/gitHost', () => ({
  gitHostRegistry: {
    maybe: () => ({
      verifyWebhook: () => true,
      parseWebhook: () => ({ kind: 'pipeline', projectId: 1, projectUrl: 'x', crNumber: null, pipeline: { id: 1, status: 'success' } }),
    }),
  },
}));

vi.mock('@/lib/engine/runtime/jobs/jobQueue', () => ({
  JobQueue: class {
    enqueue = webhookState.enqueue;
    claimById = webhookState.claimById;
    complete = webhookState.complete;
    fail = webhookState.fail;
    runWithLeaseHeartbeat = webhookState.runWithLeaseHeartbeat;
    // T35 mock update: the routes now call the one dispatchInline envelope;
    // the fake composes the same hoisted primitives so the route-level
    // expectations (synthetic key, dedup answer, 200 + delivery verdict)
    // stay unchanged.
    dispatchInline = async (input: {
      dedupKey?: string | null;
      handler: (job: { id: string; attempts: number }) => Promise<unknown>;
    }) => {
      const { id, deduplicated } = await webhookState.enqueue({ dedupKey: input.dedupKey ?? '' });
      if (deduplicated) return { outcome: 'deduplicated', jobId: id };
      const job = await webhookState.claimById(id);
      if (!job) return { outcome: 'deduplicated', jobId: id };
      try {
        const result = await webhookState.runWithLeaseHeartbeat(job, () => input.handler(job));
        await webhookState.complete(id, job.attempts);
        return { outcome: 'dispatched', jobId: id, result };
      } catch (e: unknown) {
        const delivery = await webhookState.fail(id, e instanceof Error ? e.message : String(e), job.attempts);
        return { outcome: 'failed', jobId: id, delivery, error: e };
      }
    };
  },
}));

vi.mock('@/lib/engine/runtime/jobs/webhookDeliveryHandler', () => ({
  WebhookDeliveryHandler: class {
    handle = webhookState.handle;
  },
}));

vi.mock('../lib/config', () => ({
  config: {
    gitlab: { logStartupWarnings: () => undefined },
    workspace: { dir: () => '/tmp/devflow-ws' },
  },
}));

vi.mock('@/lib/db/app', () => ({ db: { prisma: {} } }));

vi.mock('@/lib/engine/runtime/locks/utils/writerLockStatus', () => ({
  writerLockHeld: healthState.held,
}));

import { POST as testSetupPOST } from '@/app/api/repos/test-setup/route';
import { POST as gitlabPOST } from '@/app/api/webhooks/gitlab/route';
import { GET as healthGET } from '@/app/api/health/route';
import { writerLockTracker } from '@/lib/composition/processServices';

const jsonRequest = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

describe('POST /api/repos/test-setup stream lifecycle', () => {
  beforeEach(() => {
    probeState.signal = undefined;
    probeState.behavior = 'wait-for-abort';
  });

  it('streams the probe result and closes cleanly on success', async () => {
    probeState.behavior = 'succeed';
    const res = await testSetupPOST(jsonRequest('http://local/api/repos/test-setup', { localPath: '/tmp/some-repo' }));
    expect(res.status).toBe(200);
    if (!res.body) throw new Error('stream body missing');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      text += decoder.decode(chunk.value);
    }
    const lines = text.trim().split('\n').map(line => JSON.parse(line) as { type: string });
    expect(lines.at(-1)?.type).toBe('result');
    expect(probeState.signal).toBeInstanceOf(AbortSignal);
    expect(probeState.signal?.aborted).toBe(false);
  });

  it('aborts the probe on client disconnect without an unhandled close rejection', async () => {
    const res = await testSetupPOST(jsonRequest('http://local/api/repos/test-setup', { localPath: '/tmp/some-repo' }));
    if (!res.body) throw new Error('stream body missing');
    const reader = res.body.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    await reader.cancel();
    expect(probeState.signal?.aborted).toBe(true);
    // let the probe task settle: its guarded close() must not reject
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(probeState.signal?.aborted).toBe(true);
  });
});

describe('POST /api/webhooks/gitlab without X-Gitlab-Event-UUID', () => {
  const payloadA = { object_kind: 'pipeline', object_attributes: { id: 42 } };
  const payloadB = { object_kind: 'pipeline', object_attributes: { id: 43 } };

  beforeEach(() => {
    webhookState.reset();
    vi.clearAllMocks();
    webhookState.handle.mockResolvedValue({});
  });

  it('journals the delivery with a synthetic dedup key and dispatches once', async () => {
    const res = await gitlabPOST(jsonRequest('http://local/api/webhooks/gitlab', payloadA));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(webhookState.enqueue).toHaveBeenCalledTimes(1);
    const enqueueArg = webhookState.enqueue.mock.calls[0]?.[0] as { dedupKey: string } | undefined;
    expect(enqueueArg?.dedupKey).toMatch(/^gitlab:synthetic-[0-9a-f]{64}$/);
    expect(webhookState.handle).toHaveBeenCalledTimes(1);
  });

  it('a redelivery of the same body dedups instead of double-processing', async () => {
    await gitlabPOST(jsonRequest('http://local/api/webhooks/gitlab', payloadA));
    const res = await gitlabPOST(jsonRequest('http://local/api/webhooks/gitlab', payloadA));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, dedup: true });
    expect(webhookState.handle).toHaveBeenCalledTimes(1);
  });

  it('a different body is a new delivery, not a duplicate', async () => {
    await gitlabPOST(jsonRequest('http://local/api/webhooks/gitlab', payloadA));
    const res = await gitlabPOST(jsonRequest('http://local/api/webhooks/gitlab', payloadB));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(webhookState.handle).toHaveBeenCalledTimes(2);
  });

  it('a handler failure answers 200 with the delivery verdict, not a retry-inviting 500', async () => {
    webhookState.handle.mockRejectedValueOnce(new Error('poison'));
    const res = await gitlabPOST(jsonRequest('http://local/api/webhooks/gitlab', payloadB));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; delivery: unknown };
    expect(body.ok).toBe(true);
    expect(body.delivery).toEqual({ status: 'queued' });
  });
});

describe('GET /api/health writer-lock since tracker', () => {
  beforeEach(() => {
    writerLockTracker.firstSeenHeld = null;
    healthState.held.mockResolvedValue(true);
  });

  it('stamps since once while held, clears it when released, and lives in the container', async () => {
    const first = (await (await healthGET()).json()) as { ok: boolean; writer: boolean; since: string | null };
    expect(first).toMatchObject({ ok: true, writer: true });
    expect(typeof first.since).toBe('string');
    expect(writerLockTracker.firstSeenHeld).not.toBeNull();

    const second = (await (await healthGET()).json()) as { since: string | null };
    expect(second.since).toBe(first.since);

    healthState.held.mockResolvedValue(false);
    const released = (await (await healthGET()).json()) as { writer: boolean; since: string | null };
    expect(released).toEqual({ ok: true, writer: false, since: null });
    expect(writerLockTracker.firstSeenHeld).toBeNull();

    healthState.held.mockResolvedValue(true);
    const again = (await (await healthGET()).json()) as { since: string | null };
    expect(typeof again.since).toBe('string');
  });
});
