import 'server-only';

import type { Prisma } from '@prisma/client';
import { db } from '../../../db/app';
import { FlowTemplateRow, type TemplateNodeTrigger } from '../../../db/rows';
import { jsonPayload, templateEdgeSpecFromRow, templateNodeSpecFromRow } from './utils/ormRows';
import { parseRow, parseRows } from '@/lib/db/ormRowHelpers';
import { hydrateFlowTemplateGraph, serializeFlowTemplateGraph } from '../flowGraphSnapshot';
import { SDLC_TEMPLATE_ID } from '../../constants/nodeKeys';
import type { TemplateGraph } from '../../types/template';
import { TriggerNormalizer } from './triggerNormalizer';

/**
 * Template graph reads: the live template graph, a flow's snapshotted graph,
 * runtime role resolution (wait/chain node keys), the template gallery list
 * and single-row reads. Extracted verbatim from `TemplateStore` (T33).
 */
export class TemplateGraphReader {
  constructor(private readonly triggers: TriggerNormalizer) {}

  /** Load a template's graph, or null when the template does not exist. */
  async graph(templateId: string): Promise<TemplateGraph | null> {
    const tpl = await db.prisma.flowTemplate.findUnique({
      where: { id: templateId },
      select: { version: true, trigger: true },
    });
    if (!tpl) return null;

    const nodes = (
      await db.prisma.flowTemplateNode.findMany({
        where: { templateId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { nodeTemplate: true },
      })
    ).map(templateNodeSpecFromRow);

    const edges = (
      await db.prisma.flowTemplateEdge.findMany({
        where: { templateId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
    ).map(templateEdgeSpecFromRow);

    return {
      templateId,
      version: tpl.version,
      // normalized on read: an absent task_type parses back as the default
      // (the first registered provider) — trigger rows need no migration
      flowTrigger: this.triggers.flowTrigger(jsonPayload(FlowTemplateRow.shape.trigger, tpl.trigger)),
      nodes,
      edges,
      byKey: new Map(nodes.map(n => [n.key, n])),
    };
  }

  /**
   * The graph a flow instance runs against. New flows persist a JSON snapshot
   * at creation (`flows.templateGraph`); legacy rows without one fall back to
   * the live template (same as pre-snapshot behavior).
   */
  async graphForFlow(flowId: string): Promise<TemplateGraph | null> {
    const row = await db.prisma.flow.findUnique({
      where: { id: flowId },
      select: { templateId: true, templateGraph: true },
    });
    if (!row) return null;
    // Json columns arrive parsed from Prisma; the snapshot helper still speaks
    // its serialized form, so re-stringify the object at this boundary
    const snapshotted = hydrateFlowTemplateGraph(
      typeof row.templateGraph === 'string'
        ? row.templateGraph
        : row.templateGraph != null
          ? JSON.stringify(row.templateGraph)
          : null
    );
    if (snapshotted) return snapshotted;
    const tid = row.templateId ?? SDLC_TEMPLATE_ID;
    return this.graph(tid);
  }

  /** Persist the template graph snapshot taken when a flow is created. */
  async persistFlowGraphSnapshot(flowId: string, graph: TemplateGraph, tx?: Prisma.TransactionClient): Promise<void> {
    // the snapshot helper speaks its serialized form — parse it back so the
    // jsonb column keeps storing the object (not a string scalar)
    await (tx ?? db.prisma).flow.updateMany({
      where: { id: flowId },
      data: { templateGraph: JSON.parse(serializeFlowTemplateGraph(graph)) as Prisma.InputJsonValue },
    });
  }

  /**
   * The node instance the flow waits on for a given event source — the
   * role-based replacement for the `node_key='pipeline'` lookups the poller
   * and GitLab webhook made directly.
   */
  async waitNodeKey(flowId: string, eventSource: string): Promise<string | null> {
    const g = await this.graphForFlow(flowId);
    if (!g) return null;
    return g.nodes.find(n => (n.trigger as TemplateNodeTrigger | undefined)?.waitFor === eventSource)?.key ?? null;
  }

  /**
   * The post-MR chain: the wait-node plus every downstream node reachable via
   * `next` edges whose trigger is automatic (auto/debounced). Today's
   * chainBusy guard covered pipeline|review|resolve — this is the same set,
   * derived from the template instead of constants.
   */
  async chainNodeKeys(flowId: string): Promise<string[]> {
    const g = await this.graphForFlow(flowId);
    if (!g) return [];
    const head = g.nodes.find(n => (n.trigger as TemplateNodeTrigger | undefined)?.waitFor === 'pipeline');
    if (!head) return g.nodes.map(n => n.key); // no gate — treat the graph as the chain
    const out = [head.key];
    const seen = new Set(out);
    let frontier = [head.key];
    for (;;) {
      const nextKeys = new Set<string>();
      for (const k of frontier) {
        for (const e of g.edges) {
          if (e.kind !== 'next' || e.from !== k) continue;
          const target = g.byKey.get(e.to);
          if (!target || seen.has(e.to)) continue;
          const tt = target.trigger.type;
          if (tt !== 'auto' && tt !== 'debounced') continue; // manual stop points end the walk
          nextKeys.add(e.to);
        }
      }
      if (!nextKeys.size) break;
      for (const k of nextKeys) {
        seen.add(k);
        out.push(k);
      }
      frontier = [...nextKeys];
    }
    return out;
  }

  /** All templates, newest first, with instance counts for the gallery.
   *  `opts.includeHidden` brings back the auto-wrapped fan-out child templates
   *  (hidden=1) — the gallery excludes them by default. */
  async list(opts: { includeHidden?: boolean } = {}): Promise<(FlowTemplateRow & { nodeCount: number })[]> {
    const templates = parseRows(
      FlowTemplateRow,
      await db.prisma.flowTemplate.findMany({
        where: opts.includeHidden ? undefined : { hidden: false },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      'flowTemplate.list'
    );
    const counts = await db.prisma.flowTemplateNode.groupBy({
      by: ['templateId'],
      _count: { _all: true },
    });
    const nodeCountByTemplate = new Map(counts.map(c => [c.templateId, c._count._all]));
    return templates.map(t => ({ ...t, nodeCount: nodeCountByTemplate.get(t.id) ?? 0 }));
  }

  /** One template row (or undefined). Tx-scoped inside a transaction. */
  async flowTemplate(id: string, tx?: Prisma.TransactionClient): Promise<FlowTemplateRow | undefined> {
    const row = await (tx ?? db.prisma).flowTemplate.findUnique({ where: { id } });
    return row ? parseRow(FlowTemplateRow, row, 'flowTemplate.flowTemplate') : undefined;
  }

  /**
   * Whether any node instance still references an unsaved draft node template
   * (Phase 2's `draft:<n>` ids). `graph()` can't see these (its catalog JOIN
   * drops them), so the export path asks directly: a template with draft nodes
   * can't be exported — its YAML would reference rows that don't exist.
   */
  async hasDraftNodes(templateId: string): Promise<boolean> {
    return (
      (await db.prisma.flowTemplateNode.count({ where: { templateId, nodeTemplateId: { startsWith: 'draft:' } } })) > 0
    );
  }
}
