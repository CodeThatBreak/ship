import 'server-only';

import { z } from 'zod';

const lintNodeSchema = z.object({
  key: z.string().optional(),
  nodeTemplateId: z.string().optional(),
  config: z.unknown().optional(),
  inputMap: z.unknown().optional(),
  trigger: z.unknown().optional(),
});

const lintEdgeSchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  kind: z.string().optional(),
  label: z.string().nullable().optional(),
  condition: z.string().nullable().optional(),
});

const lintDraftNodeTemplateSchema = z.object({
  draftId: z.string().optional(),
  kind: z.string().optional(),
  config: z.unknown().optional(),
});

/** POST /api/templates/[id]/validate payload — the editor draft slice the linter reads. */
export const templateValidateBodySchema = z.object({
  trigger: z.record(z.string(), z.unknown()).optional(),
  nodes: z.array(lintNodeSchema).optional(),
  edges: z.array(lintEdgeSchema).optional(),
  newNodeTemplates: z.array(lintDraftNodeTemplateSchema).optional(),
});

export type TemplateValidateBody = z.infer<typeof templateValidateBodySchema>;
