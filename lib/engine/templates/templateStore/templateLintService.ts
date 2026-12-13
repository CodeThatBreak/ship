import 'server-only';

import type { Prisma } from '@prisma/client';
import type { NodeTemplateRow } from '../../../db/rows';
import { parseDeclarativeConfig } from '../../nodes/declarativeConfigParser';
import { catalogForNodeTemplateIds, lintTemplate, type LintProblem } from '../templateLint';
import { graphStructureError, lintGraphStructure, type GraphStructureNode } from '../graphStructure';
import type { TemplateEdgeInput, TemplateInput, TemplateNodeInput } from '../../types/template';
import { NodeTemplateStore } from './nodeTemplateStore';
import { TriggerNormalizer } from './triggerNormalizer';

/**
 * Static template linting: the live editor-draft lint (`lintDraft`) and the
 * save-time validation walk (`validated` — structural rules + templateLint
 * over the {task.*} universe). Extracted verbatim from `TemplateStore`
 * (T33).
 */
export class TemplateLintService {
  constructor(
    private readonly nodeTemplateStore: NodeTemplateStore,
    private readonly triggers: TriggerNormalizer,
  ) {}

  /** Live lint of an editor draft — same logic as POST /api/templates/[id]/validate. */
  async lintDraft(body: {
    trigger?: Record<string, unknown>;
    nodes?: {
      key?: string;
      nodeTemplateId?: string;
      config?: unknown;
      inputMap?: unknown;
      trigger?: unknown;
    }[];
    edges?: {
      from?: string;
      to?: string;
      kind?: string;
      label?: string | null;
      condition?: string | null;
    }[];
    newNodeTemplates?: { draftId?: string; kind?: string; config?: unknown }[];
  }): Promise<LintProblem[]> {
    const lintNodes = (body.nodes ?? []).map(n => ({
      key: (typeof n.key === 'string' ? n.key : '').trim(),
      nodeTemplateId: typeof n.nodeTemplateId === 'string' ? n.nodeTemplateId : '',
      inputMap: (n.inputMap ?? {}) as Record<string, unknown>,
      config: (n.config ?? {}) as Record<string, unknown>,
      trigger: n.trigger,
    }));

    const lintEdges = (body.edges ?? []).map(e => ({
      from: e.from ?? '',
      to: e.to ?? '',
      kind: e.kind === 'loop' ? 'loop' : 'next',
      label: e.label ?? null,
      condition: e.condition ?? null,
    }));

    const realIds = lintNodes.map(n => n.nodeTemplateId).filter(id => id && !id.startsWith('draft:'));
    const catalog = await catalogForNodeTemplateIds(realIds);
    for (const d of body.newNodeTemplates ?? []) {
      if (typeof d?.draftId === 'string' && d.draftId.startsWith('draft:')) {
        catalog[d.draftId] = {
          kind: d.kind ?? 'agent',
          config: d.config ?? {},
          key: '',
          isBuiltin: false,
        };
      }
    }

    const structureProblems = lintGraphStructure(lintNodes, lintEdges, node => {
      const entry = catalog[node.nodeTemplateId];
      if (!entry) return null;
      let decisionChoices: string[] | undefined;
      if (entry.kind === 'decision') {
        const cfg = parseDeclarativeConfig(
          'decision',
          { ...(entry.config ?? {}), ...(node.config ?? {}) },
          node.key
        ) as {
          choices?: { label: string }[];
        };
        decisionChoices = (cfg.choices ?? []).map(c => c.label);
      }
      return {
        kind: entry.kind,
        key: entry.key,
        isBuiltin: entry.isBuiltin,
        decisionChoices,
      };
    });

    const trigger = this.triggers.normalizeFlowTrigger(body.trigger);
    const task = this.triggers.lintTaskUniverse(trigger);
    const lint = await lintTemplate(lintNodes, lintEdges, catalog, task);
    return [...structureProblems, ...lint.problems];
  }

  async validated(
    input: TemplateInput,
    opts: { skipLint?: boolean } = {},
    tx?: Prisma.TransactionClient
  ): Promise<{
    trigger: Record<string, unknown>;
    nodes: TemplateNodeInput[];
    edges: TemplateEdgeInput[];
  }> {
    // node-template rows the structural rules read — prefetched (async store
    // reads can't run inside lintGraphStructure's sync callback)
    const ntRows = new Map<string, NodeTemplateRow | undefined>();
    for (const id of new Set(input.nodes.map(n => n.nodeTemplateId))) {
      ntRows.set(id, await this.nodeTemplateStore.nodeTemplate(id, tx));
    }
    const resolveNodeTemplate = (node: GraphStructureNode) => {
      const row = ntRows.get(node.nodeTemplateId);
      if (!row) return null;
      let decisionChoices: string[] | undefined;
      if (row.kind === 'decision') {
        const cfg = parseDeclarativeConfig('decision', { ...(row.config ?? {}), ...(node.config ?? {}) }, node.key) as {
          choices?: { label: string }[];
        };
        decisionChoices = (cfg.choices ?? []).map(c => c.label);
      }
      return {
        kind: row.kind,
        key: row.key,
        isBuiltin: Boolean(row.isBuiltin),
        decisionChoices,
      };
    };

    const structureProblems = lintGraphStructure(input.nodes, input.edges ?? [], resolveNodeTemplate);
    const structureErr = graphStructureError(structureProblems);
    if (structureErr) throw new Error(structureErr);

    const edges: TemplateEdgeInput[] = (input.edges ?? []).map(e => ({
      from: e.from,
      to: e.to,
      kind: e.kind === 'loop' ? 'loop' : 'next',
      label: e.label?.trim() || null,
      condition: e.condition?.trim() || null,
    }));
    // build-time static checks (§5): {{refs}} resolve against upstream
    // contracts AND the template's task context (trigger.taskType → provider
    // fields), JSONata compiles in inputMap / decision expressions /
    // response_map / edge conditions
    const trigger = this.triggers.flowTrigger(input.trigger);
    if (opts.skipLint !== true) {
      const lint = await lintTemplate(
        input.nodes.map(n => ({
          key: n.key.trim(),
          nodeTemplateId: n.nodeTemplateId,
          inputMap: (n.inputMap ?? {}) as Record<string, unknown>,
          config: (n.config ?? {}) as Record<string, unknown>,
          trigger: n.trigger,
        })),
        edges.map(e => ({
          from: e.from,
          to: e.to,
          kind: e.kind ?? 'next',
          label: e.label ?? null,
          condition: e.condition ?? null,
        })),
        await catalogForNodeTemplateIds(
          input.nodes.map(n => n.nodeTemplateId),
          tx
        ),
        this.triggers.taskUniverse(trigger)
      );
      if (lint.error) throw new Error(lint.error);
    }
    return { trigger, nodes: input.nodes, edges };
  }
}
