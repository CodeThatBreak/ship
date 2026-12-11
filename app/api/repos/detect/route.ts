import { toErrorResponse } from '@/lib/errors';
import { parseQuery } from '@/lib/http/parse';
import { repoService } from '@/lib/repos/repoService';
import { repoDetectQuerySchema } from '@/lib/schemas/repo';
import { NextResponse } from 'next/server';
import fs from 'fs';
import { depPolicies } from '../../../../lib/git/depPolicy/depPolicyResolver';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/repos/detect?localPath=… — the worktree setup policy DevFlow would
 * apply with NO per-repo overrides, resolved by depPolicies against
 * the repo's local checkout. Used to prefill the repo form so the user sees
 * what's going to be applied instead of trusting invisible auto-detection.
 */
export const GET = async (req: Request) => {
  try {
    const query = parseQuery(new URL(req.url), repoDetectQuerySchema);
    const hubPath = repoService.expandLocalPath(query.localPath ?? null);
    let policy: ReturnType<typeof depPolicies.resolve> | null = null;
    if (hubPath && fs.existsSync(hubPath)) {
      policy = depPolicies.resolve({ hubPath });
    }
    return NextResponse.json({
      installCommand: policy?.command ?? policy?.fallback?.command ?? null,
      syncPaths: depPolicies.resolveSyncGlobs(null).join('\n'),
      sharedDirs: null,
      source: policy?.source ?? 'no local checkout',
    });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};
