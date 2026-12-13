import { toErrorResponse } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';
import { materializeTaskBodySchema } from '@/lib/schemas/materializeTask';
import { NextResponse } from 'next/server';
import { taskRegistry } from '../../../../lib/engine/tasks/registry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Write a single live task into the `tasks` table — the write-through step
 * of "no Jira tasks in the DB": the table browses Jira live, and only when a
 * build starts is the picked task materialized (the flow engine needs the
 * row for the tasks FK + `{{task.*}}` context hydration). Idempotent on key.
 */
export async function POST(req: Request) {
  try {
    const body = await parseJson(req, materializeTaskBodySchema);
    const task = body.task;
    const provider = taskRegistry.maybe(task.type);
    if (!provider) {
      return NextResponse.json({ error: `unknown task provider kind: ${task.type}` }, { status: 404 });
    }
    const id = await provider.upsertLive(task);
    return NextResponse.json({ id, key: task.key });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
}
