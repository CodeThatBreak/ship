import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../tests/helpers/testDatabase';

assignTestDatabase();

const { CommentService } = await import('./commentService');
const { RowDecodeError } = await import('../db/rowDecodeError');

const now = () => new Date().toISOString();

const seedFlow = async (flowId: string, taskId: string): Promise<void> => {
  await testRun(`INSERT INTO tasks (id, type, key, summary) VALUES ($1,$2,$3,$4)`, taskId, 'generic', `K-${taskId}`, taskId);
  await testRun(
    `INSERT INTO flows (id, task_id, name, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    flowId,
    taskId,
    'flow',
    'active',
    now(),
    now()
  );
};

const insertComment = async (input: {
  id: string;
  flowId: string;
  body: string | null;
  status: string;
  raw: string | null;
}): Promise<void> => {
  await testRun(
    `INSERT INTO comments (id, flow_id, mr_iid, discussion_id, author, body, file_path, line, status, raw, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    input.id,
    input.flowId,
    7,
    `d_${input.id}`,
    'reviewer',
    input.body,
    null,
    null,
    input.status,
    input.raw,
    now(),
    now()
  );
};

describe('CommentService.listForFlow raw decoding', () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  it('renders a valid raw payload through the row mapper', async () => {
    await seedFlow('flw_valid', 'task_valid');
    const raw = JSON.stringify({
      id: 'c_valid',
      threadId: 'd_c_valid',
      body: 'Please rename this',
      author: 'reviewer',
      resolvable: true,
      resolved: false,
      system: false,
      path: 'src/a.ts',
      line: 12,
      createdAt: '2026-01-02T03:04:05.000Z',
    });
    await insertComment({ id: 'c_valid', flowId: 'flw_valid', body: 'Please rename this', status: 'open', raw });

    const comments = await new CommentService().listForFlow('flw_valid');
    expect(comments).toEqual([
      {
        id: 'c_valid',
        threadId: 'd_c_valid',
        author: 'reviewer',
        body: 'Please rename this',
        path: 'src/a.ts',
        line: 12,
        status: 'open',
        resolvable: true,
        resolved: false,
        createdAt: '2026-01-02T03:04:05.000Z',
      },
    ]);
  });

  it('renders a null-raw agent-reply row from its columns', async () => {
    await seedFlow('flw_agent', 'task_agent');
    await insertComment({ id: 'c_agent', flowId: 'flw_agent', body: 'Fixed it', status: 'resolved', raw: null });

    const comments = await new CommentService().listForFlow('flw_agent');
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({
      id: 'c_agent',
      body: 'Fixed it',
      path: null,
      line: null,
      status: 'resolved',
      resolved: true,
    });
    expect(typeof comments[0]?.createdAt).toBe('string');
  });

  it('renders resolved: false for a host payload with resolved: null (GitLab non-resolvable notes)', async () => {
    await seedFlow('flw_nullres', 'task_nullres');
    const raw = JSON.stringify({
      id: 'c_nullres',
      threadId: 'd_c_nullres',
      body: 'note on a non-resolvable thread',
      author: 'reviewer',
      resolvable: false,
      resolved: null,
      system: false,
      createdAt: '2026-01-02T03:04:05.000Z',
    });
    await insertComment({ id: 'c_nullres', flowId: 'flw_nullres', body: 'x', status: 'open', raw });

    const comments = await new CommentService().listForFlow('flw_nullres');
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ id: 'c_nullres', resolvable: false, resolved: false });
  });

  it('fails loudly on a body-less row with no raw payload (corruption, not an agent reply)', async () => {
    await seedFlow('flw_nobody', 'task_nobody');
    await insertComment({ id: 'c_nobody', flowId: 'flw_nobody', body: null, status: 'open', raw: null });

    await expect(new CommentService().listForFlow('flw_nobody')).rejects.toThrow(RowDecodeError);
    await expect(new CommentService().listForFlow('flw_nobody')).rejects.toThrow(/no body and no raw payload/);
  });

  it('fails loudly on corrupt (non-JSON) raw instead of rendering fallbacks', async () => {
    await seedFlow('flw_badjson', 'task_badjson');
    await insertComment({ id: 'c_badjson', flowId: 'flw_badjson', body: 'x', status: 'open', raw: '{not json' });

    await expect(new CommentService().listForFlow('flw_badjson')).rejects.toThrow(RowDecodeError);
    await expect(new CommentService().listForFlow('flw_badjson')).rejects.toThrow(/comments\.raw/);
  });

  it('fails loudly when raw JSON does not match the payload schema', async () => {
    await seedFlow('flw_badschema', 'task_badschema');
    await insertComment({
      id: 'c_badschema',
      flowId: 'flw_badschema',
      body: 'x',
      status: 'open',
      raw: JSON.stringify({ path: 123 }),
    });

    await expect(new CommentService().listForFlow('flw_badschema')).rejects.toThrow(RowDecodeError);
  });
});
