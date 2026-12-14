import 'server-only';

import type { Prisma } from '@prisma/client';
import { FlowTemplateRow, NodeTemplateRow } from '../../../db/rows';
import type { EditorCatalogEntry, TemplateCatalogDetail, TemplateEditorDetail } from '@/types/templateEditor';
import type { NodeRow } from '@/types/templates';
import type { LintProblem, TaskUniverse } from '../templateLint';
import type { TemplateEdgeInput, TemplateGraph, TemplateInput, TemplateNodeInput } from '../../types/template';
import type { DraftNodeTemplateInput } from './types/templateStore';
import { CatalogProjector } from './catalogProjector';
import { NodeTemplateStore } from './nodeTemplateStore';
import { SlugAllocator } from './slugAllocator';
import { TemplateGraphReader } from './templateGraphReader';
import { TemplateGraphWriter } from './templateGraphWriter';
import { TemplateLintService } from './templateLintService';
import { TriggerNormalizer } from './triggerNormalizer';

/**
 * Design-time template store facade (T33 split): the pinned
 * `lib/engine/templates/templateStore.ts` surface delegates to single-
 * responsibility collaborators — TemplateGraphReader (graph reads/roles),
 * TemplateGraphWriter (template CRUD writes), TemplateLintService (draft +
 * save-time lint), CatalogProjector (editor/palette projections),
 * NodeTemplateStore (declarative node-template CRUD), TriggerNormalizer
 * (trigger payloads + lint universe) and SlugAllocator (key allocation).
 * Every public signature and behavior is preserved verbatim from the
 * pre-split god class; collaborators are constructor-injected and defaulted
 * here so the pin `new TemplateStore()` keeps working.
 */
export class TemplateStore {
  private readonly graphReader: TemplateGraphReader;
  private readonly graphWriter: TemplateGraphWriter;
  private readonly lintService: TemplateLintService;
  private readonly catalogProjector: CatalogProjector;
  private readonly nodeTemplateStore: NodeTemplateStore;

  constructor(parts?: {
    graphReader?: TemplateGraphReader;
    nodeTemplateStore?: NodeTemplateStore;
    lintService?: TemplateLintService;
    catalogProjector?: CatalogProjector;
    graphWriter?: TemplateGraphWriter;
  }) {
    const triggers = new TriggerNormalizer();
    const slugAllocator = new SlugAllocator();
    this.nodeTemplateStore = parts?.nodeTemplateStore ?? new NodeTemplateStore(slugAllocator);
    this.graphReader = parts?.graphReader ?? new TemplateGraphReader(triggers);
    this.lintService = parts?.lintService ?? new TemplateLintService(this.nodeTemplateStore, triggers);
    this.catalogProjector =
      parts?.catalogProjector ?? new CatalogProjector(this.graphReader, this.nodeTemplateStore);
    this.graphWriter =
      parts?.graphWriter ??
      new TemplateGraphWriter(this.graphReader, this.nodeTemplateStore, this.lintService, triggers, (id, patch, tx) =>
        this.update(id, patch, tx)
      );
  }

  /** Normalized flow trigger — same rules as save (for /validate). */
  static normalizeFlowTrigger(o: unknown): Record<string, unknown> {
    return new TriggerNormalizer().normalizeFlowTrigger(o);
  }

  /** {{task.*}} lint universe for a normalized trigger. */
  static lintTaskUniverse(trigger: Record<string, unknown>): TaskUniverse | null {
    return new TriggerNormalizer().lintTaskUniverse(trigger);
  }

  async graph(templateId: string): Promise<TemplateGraph | null> {
    return this.graphReader.graph(templateId);
  }

  async graphForFlow(flowId: string): Promise<TemplateGraph | null> {
    return this.graphReader.graphForFlow(flowId);
  }

  async persistFlowGraphSnapshot(flowId: string, graph: TemplateGraph, tx?: Prisma.TransactionClient): Promise<void> {
    return this.graphReader.persistFlowGraphSnapshot(flowId, graph, tx);
  }

  async waitNodeKey(flowId: string, eventSource: string): Promise<string | null> {
    return this.graphReader.waitNodeKey(flowId, eventSource);
  }

  async chainNodeKeys(flowId: string): Promise<string[]> {
    return this.graphReader.chainNodeKeys(flowId);
  }

  async list(opts: { includeHidden?: boolean } = {}): Promise<(FlowTemplateRow & { nodeCount: number })[]> {
    return this.graphReader.list(opts);
  }

  async flowTemplate(id: string, tx?: Prisma.TransactionClient): Promise<FlowTemplateRow | undefined> {
    return this.graphReader.flowTemplate(id, tx);
  }

  async hasDraftNodes(templateId: string): Promise<boolean> {
    return this.graphReader.hasDraftNodes(templateId);
  }

  async editorPayload(id: string): Promise<TemplateEditorDetail | null> {
    return this.catalogProjector.editorPayload(id);
  }

  async paletteCatalog(templateId?: string): Promise<TemplateCatalogDetail> {
    return this.catalogProjector.paletteCatalog(templateId);
  }

  toCatalogEntry(nt: NodeTemplateRow): EditorCatalogEntry {
    return this.catalogProjector.toCatalogEntry(nt);
  }

  toNodeCatalogRow(nt: NodeTemplateRow): NodeRow {
    return this.catalogProjector.toNodeCatalogRow(nt);
  }

  async listNodeCatalogRows(): Promise<NodeRow[]> {
    return this.catalogProjector.listNodeCatalogRows();
  }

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
    return this.lintService.lintDraft(body);
  }

  async create(
    input: TemplateInput,
    opts: { isBuiltin?: boolean; id?: string; skipLint?: boolean } = {},
    tx?: Prisma.TransactionClient
  ): Promise<string> {
    return this.graphWriter.create(input, opts, tx);
  }

  async update(templateId: string, patch: Partial<TemplateInput>, tx?: Prisma.TransactionClient): Promise<void> {
    return this.graphWriter.update(templateId, patch, tx);
  }

  async saveWithDrafts(
    templateId: string,
    patch: Partial<TemplateInput> & {
      nodes?: TemplateNodeInput[];
      edges?: TemplateEdgeInput[];
      newNodeTemplates?: DraftNodeTemplateInput[];
    }
  ): Promise<void> {
    return this.graphWriter.saveWithDrafts(templateId, patch);
  }

  async delete(templateId: string): Promise<void> {
    return this.graphWriter.delete(templateId);
  }

  async assertEditable(templateId: string, tx?: Prisma.TransactionClient): Promise<void> {
    return this.graphWriter.assertEditable(templateId, tx);
  }

  async updatePositions(templateId: string, positions: Record<string, { x: number; y: number }>): Promise<void> {
    return this.graphWriter.updatePositions(templateId, positions);
  }

  async listNodeTemplates(): Promise<NodeTemplateRow[]> {
    return this.nodeTemplateStore.listNodeTemplates();
  }

  async listNodeTemplatesForPalette(templateId?: string): Promise<{
    library: NodeTemplateRow[];
    templateLocal: NodeTemplateRow[];
  }> {
    return this.nodeTemplateStore.listNodeTemplatesForPalette(templateId);
  }

  async nodeTemplate(id: string, tx?: Prisma.TransactionClient): Promise<NodeTemplateRow | undefined> {
    return this.nodeTemplateStore.nodeTemplate(id, tx);
  }

  async nodeTemplateByKey(key: string, tx?: Prisma.TransactionClient): Promise<NodeTemplateRow | undefined> {
    return this.nodeTemplateStore.nodeTemplateByKey(key, tx);
  }

  async createNodeTemplate(
    input: {
      key?: string;
      name: string;
      kind: string;
      icon?: string | null;
      description?: string | null;
      config: Record<string, unknown>;
    },
    opts: { templateId?: string } = {},
    tx?: Prisma.TransactionClient
  ): Promise<NodeTemplateRow> {
    return this.nodeTemplateStore.createNodeTemplate(input, opts, tx);
  }

  async createNodeTemplateFromRequest(input: {
    key?: string;
    name?: string;
    kind?: string;
    icon?: string | null;
    description?: string | null;
    config?: Record<string, unknown>;
  }): Promise<NodeTemplateRow> {
    return this.nodeTemplateStore.createNodeTemplateFromRequest(input);
  }

  async createOrReuseNodeTemplate(
    input: {
      name: string;
      kind: string;
      icon?: string | null;
      description?: string | null;
      config: Record<string, unknown>;
    },
    opts: { templateId: string },
    tx?: Prisma.TransactionClient
  ): Promise<{ id: string; created: boolean }> {
    return this.nodeTemplateStore.createOrReuseNodeTemplate(input, opts, tx);
  }

  async addToLibrary(id: string): Promise<NodeTemplateRow> {
    return this.nodeTemplateStore.addToLibrary(id);
  }

  async updateNodeTemplate(
    id: string,
    patch: {
      name?: string;
      description?: string | null;
      icon?: string | null;
      config?: Record<string, unknown>;
    }
  ): Promise<NodeTemplateRow> {
    return this.nodeTemplateStore.updateNodeTemplate(id, patch);
  }

  async ensureNodeTemplate(
    input: {
      key?: string;
      name: string;
      kind: string;
      icon?: string | null;
      config: Record<string, unknown>;
    },
    tx?: Prisma.TransactionClient
  ): Promise<{ id: string; created: boolean }> {
    return this.nodeTemplateStore.ensureNodeTemplate(input, tx);
  }

  async deleteNodeTemplate(id: string): Promise<void> {
    return this.nodeTemplateStore.deleteNodeTemplate(id);
  }
}
