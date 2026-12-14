import { beforeAll, describe, expect, it } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../tests/helpers/testDatabase';

assignTestDatabase();

const { prisma } = await import('./prismaClient');
const { TemplateSeeder } = await import('./templateSeeder');

/**
 * T33 seed-equivalence pin: after the TemplateSeeder data split
 * (`lib/db/seeds/*.ts`), a fresh seed must produce EXACTLY the pre-split
 * dataset — same template/node-template/edge ids and keys, same counts.
 * The lists below are the pre-split catalog transcribed from the original
 * inline `seed()` data; any dropped/renamed row fails here.
 */
describe('TemplateSeeder dataset (T33 equivalence)', () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  it('seeds the identical node-template catalog (ids, keys, kinds)', async () => {
    const rows = await prisma.nodeTemplate.findMany({ orderBy: { id: 'asc' } });
    expect(rows.map(r => `${r.id}:${r.key}:${r.kind}:${r.isBuiltin ? 1 : 0}`)).toEqual(
      [
        'nt_build:build:builtin:1',
        'nt_pipeline:pipeline:builtin:1',
        'nt_plan:plan:builtin:1',
        'nt_resolve:resolve:builtin:1',
        'nt_review:review:builtin:1',
        'nt_st_a11y_fix:a11y_fix:agent:0',
        'nt_st_coverage_gate:coverage_gate:script:0',
        'nt_st_fix_coverage:fix_coverage:agent:0',
        'nt_st_notify:notify_slack:http:0',
        'nt_st_open_pr:open_pr:agent:0',
        'nt_st_release_notes:release_notes:agent:0',
        'nt_st_ship_decision:ship_decision:decision:0',
        'nt_st_summarize:docs_summary:agent:0',
        'nt_st_triage:triage_agent:agent:0',
        'nt_st_triage_notify:triage_notify:http:0',
        'nt_st_worth_fixing:worth_fixing:decision:0',
        'nt_st_write_doc:docs_write:script:0',
        'nt_start:start:builtin:1',
      ].sort()
    );
  });

  it('seeds the identical flow templates and graph rows', async () => {
    const templates = await prisma.flowTemplate.findMany({ orderBy: { id: 'asc' } });
    expect(templates.map(t => t.id)).toEqual([
      'tpl_a11y_fixer',
      'tpl_docs_generation',
      'tpl_release_notify',
      'tpl_sdlc_loop',
      'tpl_sentry_triage',
    ]);

    const nodes = await prisma.flowTemplateNode.findMany({ orderBy: { id: 'asc' } });
    expect(nodes).toHaveLength(20);
    expect(nodes.map(n => n.id)).toContain('ftn_plan');
    expect(nodes.map(n => n.id)).toContain('ftn_a11y_fixer_coverage_gate');

    const edges = await prisma.flowTemplateEdge.findMany({ orderBy: { id: 'asc' } });
    expect(edges).toHaveLength(18);
    expect(edges.map(e => `${e.id}:${e.kind}`)).toContain('fte_resolve_pipeline:loop');
    expect(edges.map(e => `${e.id}:${e.kind}`)).toContain('fte_a11y_fixer_resolve_pipeline:loop');
  });

  it('is idempotent: a second seed changes no counts', async () => {
    await new TemplateSeeder().seed(prisma);
    expect(await prisma.nodeTemplate.count()).toBe(18);
    expect(await prisma.flowTemplate.count()).toBe(5);
    expect(await prisma.flowTemplateNode.count()).toBe(20);
    expect(await prisma.flowTemplateEdge.count()).toBe(18);
  });
});
