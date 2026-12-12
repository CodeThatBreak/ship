import { z } from 'zod';

import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_STATUS } from '@/constants/taskCanonical';

import type { TaskFieldMappingConfig } from './types';

/** A pattern may not exceed this many characters (matches provider labels). */
export const TASK_MAPPING_PATTERN_MAX = 64;

/** At most this many rules per field kind. */
export const TASK_MAPPING_RULES_MAX = 50;

/**
 * Client-safe schemas for per-instance task field mappings
 * (`docs/canonical-task-fields-plan.md`). Shared by the instance API boundary,
 * the JSONB row validators and the settings editor, so preview and server can
 * never drift. The rule `target` is narrowed to the closed canonical set per
 * field kind, while the hand-authored `TaskMappingRule.target` stays a plain
 * string — these schemas are the enforcement point.
 */

/** Pattern rules match case-insensitively; the stored pattern is trimmed. */
const TaskMappingPatternSchema = z.string().trim().min(1).max(TASK_MAPPING_PATTERN_MAX);

/*
 * Note: a pattern's `|`-separated parts are substring alternatives (see
 * `modules/taskMapping/utils.ts`), so transcribed regex tables stay verbatim.
 */

const TaskStatusMappingRuleSchema = z.object({
  pattern: TaskMappingPatternSchema,
  target: z.enum(Object.values(TASK_STATUS)),
});

const TaskPriorityMappingRuleSchema = z.object({
  pattern: TaskMappingPatternSchema,
  target: z.enum(Object.values(TASK_PRIORITY)),
});

const TaskIssueTypeMappingRuleSchema = z.object({
  pattern: TaskMappingPatternSchema,
  target: z.enum(Object.values(TASK_ISSUE_TYPE)),
});

export const TaskFieldMappingConfigSchema = z.object({
  status: z.array(TaskStatusMappingRuleSchema).max(TASK_MAPPING_RULES_MAX),
  priority: z.array(TaskPriorityMappingRuleSchema).max(TASK_MAPPING_RULES_MAX),
  issueType: z.array(TaskIssueTypeMappingRuleSchema).max(TASK_MAPPING_RULES_MAX),
});

/**
 * Compile-time proof that the schema output still fits the hand-authored
 * `TaskFieldMappingConfig` — a schema drift (e.g. a new kind or a widened
 * target) flips this to the error object instead of failing silently.
 */
export type TaskFieldMappingSchemaGuard = z.infer<typeof TaskFieldMappingConfigSchema> extends TaskFieldMappingConfig
  ? true
  : { error: 'TaskFieldMappingConfigSchema drifted from modules/taskMapping/types' };
