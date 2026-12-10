import { toErrorResponse } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';
import { resolveInstanceTestBaseUrl, validateTaskInstanceBaseUrl } from '@/lib/integrations/instanceRouteValidation';
import { taskInstancePatchBodySchema, taskInstanceTestBodySchema } from '@/lib/schemas/integrationInstance';
import { NextResponse } from 'next/server';
import { taskRegistry } from '../../../../../lib/engine/tasks/registry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const PATCH = async (req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) => {
  const { kind, id } = await params;
  const provider = taskRegistry.maybe(kind);
  const store = provider?.instanceStore();
  if (!provider || !store) return NextResponse.json({ error: `unknown task provider: ${kind}` }, { status: 404 });
  try {
    const body = await parseJson(req, taskInstancePatchBodySchema);
    const nextBase = body.baseUrl;
    if (nextBase) {
      await validateTaskInstanceBaseUrl(() => store.instances(), id, nextBase);
    }
    // fieldMappings only reaches providers with a mapping surface — anything
    // else would silently swallow the user's rules, so reject instead.
    const supportsFieldMappings = typeof store.getFieldMappings === 'function';
    if (body.fieldMappings !== undefined && !supportsFieldMappings) {
      return NextResponse.json(
        { error: `task provider ${kind} does not support field mappings` },
        { status: 400 }
      );
    }
    await store.updateInstance(id, {
      name: body.name,
      baseUrl: body.baseUrl,
      email: body.email,
      token: body.token,
      fieldMappings: supportsFieldMappings ? body.fieldMappings : undefined,
    });
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return toErrorResponse(err);
  }
};

export const DELETE = async (_req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) => {
  const { kind, id } = await params;
  const provider = taskRegistry.maybe(kind);
  const store = provider?.instanceStore();
  if (!provider || !store) return NextResponse.json({ error: `unknown task provider: ${kind}` }, { status: 404 });
  try {
    await store.removeInstance(id);
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return toErrorResponse(err);
  }
};

/** Test connectivity/auth for this instance (uses stored token unless one is passed). */
export const POST = async (req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) => {
  const { kind, id } = await params;
  const provider = taskRegistry.maybe(kind);
  const store = provider?.instanceStore();
  if (!provider || !store) return NextResponse.json({ error: `unknown task provider: ${kind}` }, { status: 404 });
  try {
    const body = await parseJson(req, taskInstanceTestBodySchema);
    const existing = (await store.instances()).find(i => i.id === id);
    if (!existing) return NextResponse.json({ error: `task instance not found: ${id}` }, { status: 404 });
    const baseUrl = await resolveInstanceTestBaseUrl(existing.baseUrl, body.baseUrl);
    const result = await store.testInstance(id, {
      baseUrl,
      email: body.email,
      token: body.token,
    });
    return NextResponse.json(result);
  } catch (err: unknown) {
    return toErrorResponse(err);
  }
};
