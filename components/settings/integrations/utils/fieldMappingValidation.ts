import { TaskFieldMappingConfigSchema } from '@/modules/taskMapping/schemas';
import { FIELD_MAPPING_COPY, isTaskFieldKind } from '../constants/fieldMapping';
import type { TaskFieldKind, TaskFieldMappingConfig } from '@/modules/taskMapping/types';

/** One rule row's inline field errors. */
export type MappingRuleErrors = Partial<Record<'pattern' | 'target', string>>;

/** Validation outcome for the editor's draft — per-row and per-kind errors. */
export type MappingDraftValidation = {
  ruleErrors: Record<TaskFieldKind, Record<number, MappingRuleErrors>>;
  kindErrors: Partial<Record<TaskFieldKind, string>>;
  isValid: boolean;
};

const patternError = (code: string): string => {
  if (code === 'too_big') return FIELD_MAPPING_COPY.PATTERN_TOO_LONG;
  return FIELD_MAPPING_COPY.PATTERN_REQUIRED;
};

/** Client-side validation of the draft against the shared mapping schema —
 *  the same `TaskFieldMappingConfigSchema` the API boundary enforces, so the
 *  editor's save-gate and the server can never disagree. */
export const validateMappingConfig = (config: TaskFieldMappingConfig): MappingDraftValidation => {
  const result = TaskFieldMappingConfigSchema.safeParse(config);
  const ruleErrors: Record<TaskFieldKind, Record<number, MappingRuleErrors>> = { status: {}, priority: {}, issueType: {} };
  const kindErrors: Partial<Record<TaskFieldKind, string>> = {};
  if (result.success) {
    return { ruleErrors, kindErrors, isValid: true };
  }
  for (const issue of result.error.issues) {
    const kind = issue.path[0];
    if (!isTaskFieldKind(kind)) continue;
    if (issue.path.length === 1) {
      kindErrors[kind] = FIELD_MAPPING_COPY.TOO_MANY_RULES;
      continue;
    }
    const index = issue.path[1];
    const field = issue.path[2];
    if (typeof index !== 'number' || (field !== 'pattern' && field !== 'target')) continue;
    ruleErrors[kind][index] =
      field === 'pattern' ? { pattern: patternError(issue.code) } : { target: FIELD_MAPPING_COPY.TARGET_INVALID };
  }
  return { ruleErrors, kindErrors, isValid: false };
};
