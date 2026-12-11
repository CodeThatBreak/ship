/**
 * Payload-schema tests for `lib/db/rows.ts`: the zod validators are the JSONB
 * boundary every ORM read narrows through (via `lib/db/ormRowHelpers.ts`).
 * Pure schema checks over fixture row objects — the raw gateway they used to
 * ride is gone (orm-migration task 11).
 */
import { describe, expect, it } from 'vitest';
import { Task, TaskRow, NodeRow, EventRow, JiraInstanceRow } from './rows';

const now = () => new Date().toISOString();

describe('row payload schemas', () => {
  it('parses a task row; the fields JSONB payload passes through untouched', () => {
    const row = {
      id: 'task_1',
      type: 'generic',
      key: 'TST-1',
      summary: 'summary',
      description: null,
      status: 'open',
      issueType: null,
      priority: null,
      canonicalStatus: 'todo',
      canonicalPriority: 'unknown',
      canonicalIssueType: 'task',
      repoUrl: null,
      parentKey: null,
      externalUrl: null,
      raw: null,
      syncedAt: now(),
      fields: { custom: 'provider-specific extras' },
    };

    const parsed = TaskRow.parse(row);
    expect(parsed.key).toBe('TST-1');
    expect(parsed.canonicalStatus).toBe('todo');

    const task = Task.parse(row);
    expect(task.fields).toEqual({ custom: 'provider-specific extras' });
    // the canonical trio carries through the transform
    expect(task.canonicalStatus).toBe('todo');
    expect(task.canonicalPriority).toBe('unknown');
    expect(task.canonicalIssueType).toBe('task');
  });

  it('rejects a task row whose canonical value is outside the vocabulary', () => {
    const row = {
      id: 'task_1',
      type: 'generic',
      key: 'TST-1',
      summary: 'summary',
      description: null,
      status: null,
      issueType: null,
      priority: null,
      canonicalStatus: 'In QA', // a verbatim label is never a canonical value
      canonicalPriority: 'unknown',
      canonicalIssueType: 'task',
      repoUrl: null,
      parentKey: null,
      externalUrl: null,
      raw: null,
      syncedAt: now(),
      fields: {},
    };
    expect(() => TaskRow.parse(row)).toThrow();
  });

  it('rejects rows missing required columns', () => {
    // a malformed row is one whose shape violates the schema (missing `type`)
    expect(() => TaskRow.parse({ id: 'task_bad', key: 'TST-2', summary: 'x' })).toThrow();
  });

  it('narrows the jira instance fieldMappings JSONB through the shared schema', () => {
    const rules = {
      status: [{ pattern: 'qa', target: 'in_progress' }],
      priority: [],
      issueType: [],
    };
    const row = {
      id: 'jri_1',
      name: null,
      baseUrl: 'https://a.atlassian.net',
      email: 'a@b.c',
      token: 'sealed',
      fieldMappings: rules,
      createdAt: now(),
    };
    const parsed = JiraInstanceRow.parse(row);
    expect(parsed.fieldMappings).toEqual(rules);
  });

  it('reads a jira instance with no rules as null fieldMappings', () => {
    const row = {
      id: 'jri_1',
      name: null,
      baseUrl: 'https://a.atlassian.net',
      email: 'a@b.c',
      token: 'sealed',
      fieldMappings: null,
      createdAt: now(),
    };
    expect(JiraInstanceRow.parse(row).fieldMappings).toBeNull();
  });

  it('rejects a jira instance whose fieldMappings payload violates the config schema', () => {
    const row = {
      id: 'jri_1',
      name: null,
      baseUrl: 'https://a.atlassian.net',
      email: 'a@b.c',
      token: 'sealed',
      // target outside the closed canonical set
      fieldMappings: { status: [{ pattern: 'qa', target: 'weird' }], priority: [], issueType: [] },
      createdAt: now(),
    };
    expect(() => JiraInstanceRow.parse(row)).toThrow();
  });

  it('tolerates non-object events.data in the feed', () => {
    const event = EventRow.parse({
      id: 'ev_bad',
      flowId: 'flw_ev',
      nodeId: null,
      type: 'log',
      message: 'x',
      data: ['not', 'an', 'object'],
      createdAt: now(),
    });
    expect(event.data).toBeNull();
  });

  it('parses node JSONB input and output', () => {
    const node = NodeRow.parse({
      id: 'node_n',
      flowId: 'flw_n',
      nodeKey: 'plan',
      type: 'plan',
      status: 'pending',
      attemptId: null,
      agentId: null,
      agentRef: null,
      sessionId: null,
      label: null,
      config: null,
      joinMode: null,
      input: { ticket: 'x' },
      output: { ok: true },
      createdAt: now(),
      updatedAt: now(),
    });
    expect(node.input).toEqual({ ticket: 'x' });
    expect(node.output).toEqual({ ok: true });
  });
});
