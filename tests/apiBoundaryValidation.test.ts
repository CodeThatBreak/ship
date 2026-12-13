/**
 * T22 API boundary validation: every listed route returns JSON `{error, code}`
 * on typed failures (400 invalid input, 404 missing resource) instead of
 * throwing HTML 500s or silently defaulting.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  assertTemplateExists: vi.fn(async () => true),
  evaluate: vi.fn(async () => ({ ok: true as const, value: 42, source: 'sample' as const })),
  flowTemplate: vi.fn(async () => ({ id: 'tpl_1' })),
  lintDraft: vi.fn(async () => []),
  saveWithDrafts: vi.fn(async () => undefined),
  updatePositions: vi.fn(async () => undefined),
  createTemplate: vi.fn(async () => 'tpl_new'),
  listTemplates: vi.fn(async () => []),
  paletteCatalog: vi.fn(async () => ({ nodes: [] })),
  maybeProvider: vi.fn(),
  upsertLive: vi.fn(async () => 'task_row_1'),
  resolveContract: vi.fn(async () => Response.json({ ok: true })),
  flowGet: vi.fn(),
  listMessages: vi.fn(async () => [] as unknown[]),
  loadSettings: vi.fn(async () => ({})),
}));

vi.mock('@/lib/engine/templates/templatePreviewService', () => ({
  templatePreviewService: { assertTemplateExists: mocks.assertTemplateExists, evaluate: mocks.evaluate },
}));

vi.mock('@/lib/engine/templates/templateStore', () => ({
  templateStore: {
    flowTemplate: mocks.flowTemplate,
    lintDraft: mocks.lintDraft,
    saveWithDrafts: mocks.saveWithDrafts,
    updatePositions: mocks.updatePositions,
    create: mocks.createTemplate,
    list: mocks.listTemplates,
    paletteCatalog: mocks.paletteCatalog,
  },
}));

vi.mock('@/lib/engine/tasks/registry', () => ({
  taskRegistry: { maybe: mocks.maybeProvider },
}));

vi.mock('@/lib/contracts/contractService', async () => {
  const { z } = await import('zod');
  return {
    contractParamsSchema: z.object({
      def: z.string().optional(),
      kind: z.string().optional(),
      name: z.string().optional(),
      config: z.record(z.string(), z.unknown()).nullable().optional(),
    }),
    contractService: { resolve: mocks.resolveContract },
  };
});

vi.mock('@/lib/engine/flowEngine', () => ({
  flowEngine: { get: mocks.flowGet, delete: vi.fn(async () => undefined) },
}));

vi.mock('@/lib/db/app', () => ({
  db: { listMessages: mocks.listMessages },
}));

vi.mock('@/loaders/settings', () => ({
  loadSettings: mocks.loadSettings,
}));

vi.mock('@/lib/settings/settingsService', () => ({
  settingsService: { update: vi.fn(async () => undefined) },
}));

vi.mock('@/lib/engine/ports/agentPort', () => ({
  agentPortRegistry: { list: () => [] },
}));

import { GET as previewContractGET, POST as previewContractPOST } from '@/app/api/contracts/route';
import { GET as chatGET } from '@/app/api/flows/[id]/chat/route';
import { GET as flowGET } from '@/app/api/flows/[id]/route';
import { GET as nodeTemplatesGET } from '@/app/api/node-templates/route';
import { GET as settingsGET } from '@/app/api/settings/route';
import { POST as materializePOST } from '@/app/api/tasks/materialize/route';
import { GET as templatesGET, POST as templatesPOST } from '@/app/api/templates/route';
import { PATCH as templatePATCH } from '@/app/api/templates/[id]/route';
import { POST as previewPOST } from '@/app/api/templates/[id]/preview/route';
import { POST as validatePOST } from '@/app/api/templates/[id]/validate/route';

const jsonRequest = (url: string, method: string, body: unknown) =>
  new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const params = (id: string) => ({ params: Promise.resolve({ id }) });

const validLiveTask = {
  type: 'jira',
  id: '10001',
  key: 'DEM-9',
  summary: 's',
  description: '',
  status: 'To Do',
  issueType: 'Bug',
  priority: 'High',
  canonicalStatus: 'todo',
  canonicalPriority: 'high',
  canonicalIssueType: 'bug',
  externalUrl: 'https://jira.example.com/browse/DEM-9',
  parentKey: '',
  fields: {},
  raw: { demo: true },
};

describe('POST /api/templates/:id/preview', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 404 for a deleted template (assertTemplateExists is awaited)', async () => {
    mocks.assertTemplateExists.mockResolvedValueOnce(false);
    const res = await previewPOST(jsonRequest('http://local/api/templates/tpl_gone/preview', 'POST', { expr: '1' }), params('tpl_gone'));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'template not found' });
    expect(mocks.evaluate).not.toHaveBeenCalled();
  });

  it('evaluates for an existing template', async () => {
    mocks.assertTemplateExists.mockResolvedValueOnce(true);
    const res = await previewPOST(jsonRequest('http://local/api/templates/tpl_1/preview', 'POST', { expr: '1+1' }), params('tpl_1'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, value: 42, source: 'sample' });
  });

  it('maps evaluate failures to a JSON error instead of an HTML 500', async () => {
    mocks.assertTemplateExists.mockResolvedValueOnce(true);
    mocks.evaluate.mockRejectedValueOnce(new Error('boom'));
    const res = await previewPOST(jsonRequest('http://local/api/templates/tpl_1/preview', 'POST', { expr: 'x' }), params('tpl_1'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
  });

  it('rejects an invalid body with 400 instead of silently defaulting (T22)', async () => {
    mocks.assertTemplateExists.mockResolvedValueOnce(true);
    const res = await previewPOST(jsonRequest('http://local/api/templates/tpl_1/preview', 'POST', { expr: 123 }), params('tpl_1'));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe('invalid_input');
    expect(mocks.evaluate).not.toHaveBeenCalled();
  });

  it('rejects an unknown scope with 400 instead of silently coercing to context', async () => {
    mocks.assertTemplateExists.mockResolvedValueOnce(true);
    const res = await previewPOST(
      jsonRequest('http://local/api/templates/tpl_1/preview', 'POST', { expr: 'x', scope: 'bogus' }),
      params('tpl_1')
    );
    expect(res.status).toBe(400);
    expect(mocks.evaluate).not.toHaveBeenCalled();
  });

  it('rejects malformed JSON with 400 instead of treating it as an empty body', async () => {
    mocks.assertTemplateExists.mockResolvedValueOnce(true);
    const res = await previewPOST(
      new Request('http://local/api/templates/tpl_1/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{not json',
      }),
      params('tpl_1')
    );
    expect(res.status).toBe(400);
    expect(mocks.evaluate).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/templates/:id', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects a non-array nodes payload with 400 {error, code}', async () => {
    const res = await templatePATCH(jsonRequest('http://local/api/templates/tpl_1', 'PATCH', { nodes: 'x' }), params('tpl_1'));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe('invalid_input');
    expect(mocks.saveWithDrafts).not.toHaveBeenCalled();
    expect(mocks.updatePositions).not.toHaveBeenCalled();
  });

  it('rejects malformed node entries with 400', async () => {
    const res = await templatePATCH(
      jsonRequest('http://local/api/templates/tpl_1', 'PATCH', { nodes: [{ key: 1 }], edges: [] }),
      params('tpl_1')
    );
    expect(res.status).toBe(400);
    expect(mocks.saveWithDrafts).not.toHaveBeenCalled();
  });

  it('keeps the positions-only drag sync working', async () => {
    const res = await templatePATCH(
      jsonRequest('http://local/api/templates/tpl_1', 'PATCH', { positions: { start: { x: 10, y: 20 } } }),
      params('tpl_1')
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.updatePositions).toHaveBeenCalledWith('tpl_1', { start: { x: 10, y: 20 } });
  });

  it('saves a full graph payload', async () => {
    const payload = {
      name: 'Flow',
      description: null,
      trigger: { type: 'manual' },
      nodes: [
        {
          key: 'start',
          nodeTemplateId: 'nt_start',
          label: null,
          trigger: { type: 'auto' },
          joinMode: 'all',
          config: {},
          inputMap: {},
          x: null,
          y: null,
        },
      ],
      edges: [],
    };
    const res = await templatePATCH(jsonRequest('http://local/api/templates/tpl_1', 'PATCH', payload), params('tpl_1'));
    expect(res.status).toBe(200);
    expect(mocks.saveWithDrafts).toHaveBeenCalledWith('tpl_1', payload);
  });
});

describe('POST /api/templates/:id/validate', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 400 (not 500) for {nodes: "x"}', async () => {
    const res = await validatePOST(jsonRequest('http://local/api/templates/tpl_1/validate', 'POST', { nodes: 'x' }), params('tpl_1'));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe('invalid_input');
    expect(mocks.lintDraft).not.toHaveBeenCalled();
  });

  it('lints a well-shaped draft', async () => {
    const res = await validatePOST(
      jsonRequest('http://local/api/templates/tpl_1/validate', 'POST', { nodes: [{ key: 'a' }], edges: [] }),
      params('tpl_1')
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ problems: [] });
    expect(mocks.lintDraft).toHaveBeenCalled();
  });
});

describe('POST /api/tasks/materialize', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects a partial task (id/key/type only) with 400', async () => {
    const res = await materializePOST(
      jsonRequest('http://local/api/tasks/materialize', 'POST', { task: { id: '1', key: 'DEM-1', type: 'jira' } })
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe('invalid_input');
    expect(mocks.maybeProvider).not.toHaveBeenCalled();
  });

  it('rejects an unknown canonical status with 400', async () => {
    const res = await materializePOST(
      jsonRequest('http://local/api/tasks/materialize', 'POST', { task: { ...validLiveTask, canonicalStatus: 'nope' } })
    );
    expect(res.status).toBe(400);
    expect(mocks.maybeProvider).not.toHaveBeenCalled();
  });

  it('materializes a full task shape', async () => {
    mocks.maybeProvider.mockReturnValue({ upsertLive: mocks.upsertLive });
    const res = await materializePOST(jsonRequest('http://local/api/tasks/materialize', 'POST', { task: validLiveTask }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 'task_row_1', key: 'DEM-9' });
    expect(mocks.upsertLive).toHaveBeenCalledWith(validLiveTask);
  });

  it('keeps the 404 for an unknown provider kind', async () => {
    mocks.maybeProvider.mockReturnValue(undefined);
    const res = await materializePOST(jsonRequest('http://local/api/tasks/materialize', 'POST', { task: validLiveTask }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'unknown task provider kind: jira' });
  });

  it('maps provider failures to a JSON 500, not HTML', async () => {
    mocks.maybeProvider.mockReturnValue({
      upsertLive: vi.fn(async () => {
        throw new Error('db down');
      }),
    });
    const res = await materializePOST(jsonRequest('http://local/api/tasks/materialize', 'POST', { task: validLiveTask }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
  });
});

describe('POST /api/templates', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 400 on an invalid body instead of creating a default template', async () => {
    const res = await templatesPOST(jsonRequest('http://local/api/templates', 'POST', { name: 123 }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe('invalid_input');
    expect(mocks.createTemplate).not.toHaveBeenCalled();
  });

  it('returns 400 for a whitespace-only name instead of creating a default-named template', async () => {
    const res = await templatesPOST(jsonRequest('http://local/api/templates', 'POST', { name: '   ' }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe('invalid_input');
    expect(mocks.createTemplate).not.toHaveBeenCalled();
  });

  it('trims a padded name instead of persisting the whitespace', async () => {
    const res = await templatesPOST(jsonRequest('http://local/api/templates', 'POST', { name: '  Padded  ' }));
    expect(res.status).toBe(200);
    expect(mocks.createTemplate).toHaveBeenCalledWith(expect.objectContaining({ name: 'Padded' }));
  });

  it('creates a blank template from an empty object body (gallery client shape)', async () => {
    const res = await templatesPOST(jsonRequest('http://local/api/templates', 'POST', {}));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 'tpl_new' });
    expect(mocks.createTemplate).toHaveBeenCalledTimes(1);
  });

  it('wraps GET failures as JSON errors', async () => {
    mocks.listTemplates.mockRejectedValueOnce(new Error('boom'));
    const res = await templatesGET();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
  });
});

describe('GET /api/contracts', () => {
  beforeEach(() => vi.clearAllMocks());

  it('fails loudly (400) on invalid config JSON instead of swallowing to null', async () => {
    const res = await previewContractGET(new Request('http://local/api/contracts?def=plan&config=%7Bbad'));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe('invalid_input');
    expect(mocks.resolveContract).not.toHaveBeenCalled();
  });

  it('fails loudly (400) when config is not a JSON object', async () => {
    const res = await previewContractGET(new Request('http://local/api/contracts?def=plan&config=%5B1%5D'));
    expect(res.status).toBe(400);
    expect(mocks.resolveContract).not.toHaveBeenCalled();
  });

  it('passes a valid config object through', async () => {
    const res = await previewContractGET(new Request('http://local/api/contracts?def=plan&config=%7B%22a%22%3A1%7D'));
    expect(res.status).toBe(200);
    expect(mocks.resolveContract).toHaveBeenCalledWith(expect.objectContaining({ def: 'plan', config: { a: 1 } }));
  });

  it('returns 400 {error, code} for an invalid POST body', async () => {
    const res = await previewContractPOST(jsonRequest('http://local/api/contracts', 'POST', { def: 5 }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe('invalid_input');
  });

  it('maps resolver failures to a JSON 500 instead of HTML', async () => {
    mocks.resolveContract.mockRejectedValueOnce(new Error('boom'));
    const res = await previewContractGET(new Request('http://local/api/contracts?def=plan'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
  });
});

describe('wrapped GET handlers', () => {
  beforeEach(() => vi.clearAllMocks());

  it('GET /api/flows/:id maps failures to JSON errors', async () => {
    mocks.flowGet.mockRejectedValueOnce(new Error('boom'));
    const res = await flowGET(new Request('http://local/api/flows/f1'), params('f1'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
  });

  it('GET /api/flows/:id still 404s for a missing flow', async () => {
    mocks.flowGet.mockResolvedValueOnce(null);
    const res = await flowGET(new Request('http://local/api/flows/f1'), params('f1'));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not found' });
  });

  it('GET /api/flows/:id/chat maps failures to JSON errors', async () => {
    mocks.listMessages.mockRejectedValueOnce(new Error('boom'));
    const res = await chatGET(new Request('http://local/api/flows/f1/chat'), params('f1'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
  });

  it('GET /api/node-templates maps failures to JSON errors', async () => {
    mocks.paletteCatalog.mockRejectedValueOnce(new Error('boom'));
    const res = await nodeTemplatesGET(new Request('http://local/api/node-templates'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
  });

  it('GET /api/settings maps failures to JSON errors', async () => {
    mocks.loadSettings.mockRejectedValueOnce(new Error('boom'));
    const res = await settingsGET();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
  });
});
