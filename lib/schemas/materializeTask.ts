import 'server-only';

import { z } from 'zod';
import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_STATUS } from '@/constants/taskCanonical';

/** The full LiveTask shape (lib/engine/tasks/types/taskProvider.ts) a provider hands the client. */
export const liveTaskSchema = z.object({
  type: z.string().min(1),
  id: z.string().min(1),
  key: z.string().min(1),
  summary: z.string(),
  description: z.string(),
  status: z.string(),
  issueType: z.string(),
  priority: z.string(),
  canonicalStatus: z.enum(Object.values(TASK_STATUS)),
  canonicalPriority: z.enum(Object.values(TASK_PRIORITY)),
  canonicalIssueType: z.enum(Object.values(TASK_ISSUE_TYPE)),
  externalUrl: z.string(),
  parentKey: z.string(),
  fields: z.record(z.string(), z.unknown()),
  raw: z.unknown(),
});

/** POST /api/tasks/materialize payload. */
export const materializeTaskBodySchema = z.object({
  task: liveTaskSchema,
});

export type MaterializeTaskBody = z.infer<typeof materializeTaskBodySchema>;
export type MaterializeLiveTask = z.infer<typeof liveTaskSchema>;
