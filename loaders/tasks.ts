import "server-only";
/**
 * The tasks workspace page's first-paint boot config — the same service
 * reads the thin `/api/tasks/*` routes wrap (single mapping source), so the
 * server-rendered island boots complete (no boot-fetch flash).
 */
import { db } from "../lib/db/app";
import { SDLC_TEMPLATE_ID, templateStore } from "../lib/engine/templates/templateStore";
import { taskRegistry } from "../lib/engine/tasks/registry";
import { settingsService } from "../lib/settings/settingsService";
import { BUILTIN_TEMPLATE_ID } from "@/constants/nodeKind";
import { parseStartContract } from "../modules/startContract/utils";
import type {
  ExecutionMode,
  RepoSummary,
  TaskProviderInfo,
  TemplateOption,
} from "@/types/tasks";

export interface TasksBoot {
  providers: TaskProviderInfo[];
  repos: RepoSummary[];
  defaultMode: ExecutionMode;
  templates: TemplateOption[];
  defaultTemplateId: string;
}

export async function loadTasksBoot(): Promise<TasksBoot> {
  const providers: TaskProviderInfo[] = (await taskRegistry.describe()).map(({ kind, label, configured }) => ({
    kind,
    label,
    configured,
  }));

  const repos: RepoSummary[] = (await db.listRepos()).map((r) => ({
    id: r.id,
    name: r.name,
    cloudUrl: r.cloudUrl,
    localPath: r.localPath,
  }));

  const defaultMode: ExecutionMode = await settingsService.defaultExecutionMode();

  const templateRows = await templateStore.list();
  const startNodes = await db.prisma.flowTemplateNode.findMany({
    where: { nodeTemplateId: BUILTIN_TEMPLATE_ID.START },
    select: { templateId: true, config: true },
  });
  const startFieldsByTemplate = new Map(
    startNodes.map((node) => [node.templateId, parseStartContract(node.config)]),
  );
  const templates: TemplateOption[] = templateRows
    .map((template) => ({
      id: template.id,
      name: template.name,
      startFields: startFieldsByTemplate.get(template.id) ?? [],
    }))
    .reverse();
  const defaultTemplateId =
    templates.find((t) => t.id === SDLC_TEMPLATE_ID)?.id ??
    templates[0]?.id ??
    SDLC_TEMPLATE_ID;

  return { providers, repos, defaultMode, templates, defaultTemplateId };
}
