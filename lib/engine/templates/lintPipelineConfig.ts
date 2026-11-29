import "server-only";

import type { LintProblem } from "@/types/templateLint";
import { PipelineConfigSchema } from "@/modules/pipelineConfig/schemas";

function configRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

/** Validate the effective built-in pipeline config before a template saves. */
export function lintPipelineConfig(
  nodeKey: string,
  instanceConfig: unknown,
  definitionConfig: unknown,
  problems: LintProblem[],
): void {
  const config = {
    ...configRecord(definitionConfig),
    ...configRecord(instanceConfig),
  };
  const parsed = PipelineConfigSchema.safeParse(config);
  if (parsed.success) return;

  const issue = parsed.error.issues[0];
  const field = issue?.path.join(".") ?? "config";
  problems.push({
    where: `node "${nodeKey}" config.${field}`,
    message: issue?.message ?? "invalid pipeline config",
    nodeKey,
  });
}
