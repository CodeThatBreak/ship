import { isCanonicalTaskBucket } from '@/constants/taskCanonical';
import { liveTaskFeed } from '@/lib/engine/tasks/liveTaskFeed';
import type { LiveTaskFilters } from '@/lib/engine/tasks/types/taskProvider';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = async (req: Request) => {
  const url = new URL(req.url);
  // statusCategory is a closed vocabulary (the canonical coarse buckets) —
  // reject anything else instead of interpolating it into provider queries.
  const statusCategory = url.searchParams.get('statusCategory');
  if (statusCategory !== null && !isCanonicalTaskBucket(statusCategory)) {
    return NextResponse.json({ error: `invalid statusCategory: ${statusCategory}` }, { status: 400 });
  }
  const filters: LiveTaskFilters = {
    assignee: url.searchParams.get('assignee') === 'any' ? 'any' : 'me',
    statusCategory: statusCategory || undefined,
    text: (url.searchParams.get('text') ?? '').slice(0, 200) || undefined,
  };
  const fresh = url.searchParams.get('fresh') === '1';
  const kind = url.searchParams.get('kind') ?? undefined;

  const result = await liveTaskFeed.fetch(kind, filters, { fresh });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({
    tasks: result.tasks,
    ...result.meta,
  });
};