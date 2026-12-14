import { toErrorResponse } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';
import { repoTestSetupBodySchema } from '@/lib/schemas/repo';
import { config } from '../../../../lib/config';
import type { RepoDepOverrides } from '../../../../lib/git/depPolicy/types';
import { worktreeSetup } from '../../../../lib/git/worktrees/setup/worktreeSetup';
import type { WorktreeSetupProbeResult } from '../../../../lib/git/worktrees/setup/types/index';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST /api/repos/test-setup — probe the worktree setup END-TO-END against the
 * local checkout: a REAL throwaway worktree is created, the repo's full setup
 * pipeline (config sync, warm caches, dep strategy, setup command) actually
 * RUNS in it, and the worktree + branch are removed again afterwards.
 */
export const POST = async (req: Request) => {
  let body;
  try {
    body = await parseJson(req, repoTestSetupBodySchema);
  } catch (e: unknown) {
    return toErrorResponse(e);
  }

  const overrides: RepoDepOverrides = {
    installCommand: body.installCommand,
    skipInstall: Boolean(body.skipInstall),
    setupCommand: body.setupCommand,
    syncPaths: body.syncPaths,
    sharedDirs: body.sharedDirs,
  };
  const base = body.defaultBranch ?? undefined;
  const hubPath = body.localPath;

  const encoder = new TextEncoder();
  // Client disconnect aborts the probe: the setup steps that accept a signal
  // stop (commands killed, copies abandoned); `createWorktree` takes no
  // signal and stays bounded by its add timeout.
  const abort = new AbortController();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (payload: unknown): void => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          /* client disconnected */
        }
      };
      void (async () => {
        try {
          const result = await worktreeSetup.probe({
            hubPath,
            overrides,
            base,
            baseDir: config.workspace.dir(),
            addTimeoutMs: body.worktreeTimeoutS ?? undefined,
            onEvent: message => send({ type: 'event', message }),
            signal: abort.signal,
          });
          send({ type: 'result', result });
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          const result: WorktreeSetupProbeResult = { ok: false, error: msg, actions: [], durationMs: 0 };
          send({ type: 'result', result });
        } finally {
          // after a client disconnect the controller is no longer readable —
          // close() throws; swallowed so the stream task never rejects.
          try {
            controller.close();
          } catch {
            /* client disconnected */
          }
        }
      })();
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' },
  });
};
