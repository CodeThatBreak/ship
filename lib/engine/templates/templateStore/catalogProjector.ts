import 'server-only';

import { NodeTemplateRow } from '../../../db/rows';
import type { EditorCatalogEntry, EditorNodeRow, TemplateCatalogDetail, TemplateEditorDetail } from '@/types/templateEditor';
import type { NodeRow } from '@/types/templates';
import { hookStore } from '../../runtime/hookStore';
import { TemplateGraphReader } from './templateGraphReader';
import { NodeTemplateStore } from './nodeTemplateStore';
import { serializeNodeTemplate } from './utils/serializeNodeTemplate';

/**
 * Editor/catalog projections over node_templates rows: the editor payload,
 * the builder palette catalog, and the API row shapes. Pure mapping over
 * the reader + node-template store — extracted verbatim from
 * `TemplateStore` (T33).
 */
export class CatalogProjector {
  constructor(
    private readonly graphReader: TemplateGraphReader,
    private readonly nodeTemplateStore: NodeTemplateStore,
  ) {}

  /**
   * The template editor's full payload (the GET /api/templates/[id] body):
   * template meta, the always-provisioned flow hook and the graph as
   * camelCase row slices. Null when the template or its graph is missing.
   * Shared by the route and the server page's SSR boot (single mapping).
   */
  async editorPayload(id: string): Promise<TemplateEditorDetail | null> {
    const t = await this.graphReader.flowTemplate(id);
    const g = await this.graphReader.graph(id);
    if (!t || !g) return null;
    // the flow-trigger hook (always provisioned, §6) — url path + secret for
    // the sender's curl example
    const hook = await hookStore.hookForTemplate(id);
    const nodes: EditorNodeRow[] = [];
    for (const n of g.nodes) {
      const nt = await this.nodeTemplateStore.nodeTemplate(n.nodeTemplateId);
      nodes.push({
        key: n.key,
        nodeTemplateId: n.nodeTemplateId,
        label: n.label,
        trigger: { ...n.trigger },
        joinMode: n.joinMode,
        config: n.config,
        inputMap: n.inputMap,
        kind: nt?.kind ?? null,
        icon: nt?.icon ?? null,
        catalogName: nt?.name ?? null,
        /** node_templates row key ("plan"/"start"/...): the fan-out UI gates
         *  on builtin plan nodes the same way the save-time lint does */
        catalogKey: nt?.key ?? null,
        isBuiltin: Boolean(nt?.isBuiltin),
        isLocal: Boolean(nt?.templateId),
        x: n.x ?? null,
        y: n.y ?? null,
      });
    }
    return {
      template: {
        id: t.id,
        name: t.name,
        description: t.description,
        version: t.version,
        isBuiltin: Boolean(t.isBuiltin),
        trigger: g.flowTrigger,
      },
      hook: hook ? { id: hook.id, secret: hook.secret, filter: hook.filter } : null,
      nodes,
      edges: g.edges,
    };
  }

  /**
   * The builder palette's catalog payload (GET /api/node-templates):
   * `nodeTemplates` carries built-ins + the global Library rows,
   * `templateNodeTemplates` the rows private to the template. Shared by the
   * route and the server page's SSR boot (single mapping).
   */
  async paletteCatalog(templateId?: string): Promise<TemplateCatalogDetail> {
    const { library, templateLocal } = await this.nodeTemplateStore.listNodeTemplatesForPalette(templateId);
    return {
      nodeTemplates: [...(await this.nodeTemplateStore.listNodeTemplates()).filter(nt => Boolean(nt.isBuiltin)), ...library].map(nt =>
        this.toCatalogEntry(nt)
      ),
      templateNodeTemplates: templateLocal.map(nt => this.toCatalogEntry(nt)),
    };
  }

  /** One node_templates row as GET /api/node-templates and the catalog page serialize it. */
  toCatalogEntry(nt: NodeTemplateRow): EditorCatalogEntry {
    return serializeNodeTemplate(nt);
  }

  /** One row for GET/POST/PATCH node-template API responses. */
  toNodeCatalogRow(nt: NodeTemplateRow): NodeRow {
    return {
      id: nt.id,
      key: nt.key,
      name: nt.name,
      kind: nt.kind,
      version: nt.version,
      description: nt.description,
      icon: nt.icon,
      isBuiltin: Boolean(nt.isBuiltin),
      config: nt.config ?? {},
      templateId: nt.templateId,
      isLocal: Boolean(nt.templateId),
      updatedAt: nt.updatedAt,
    };
  }

  /** Gallery/catalog page rows — same shape as `loadNodeCatalog`. */
  async listNodeCatalogRows(): Promise<NodeRow[]> {
    return (await this.nodeTemplateStore.listNodeTemplates()).map(nt => this.toNodeCatalogRow(nt));
  }
}
