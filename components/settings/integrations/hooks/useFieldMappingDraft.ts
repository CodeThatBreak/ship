'use client';
import { useCallback, useMemo, useState } from 'react';
import { TASK_MAPPING_RULES_MAX } from '@/modules/taskMapping/schemas';
import type { TaskFieldKind, TaskFieldMappingConfig, TaskMappingRule } from '@/modules/taskMapping/types';
import { DEFAULT_TARGET_BY_KIND } from '../constants/fieldMapping';
import { validateMappingConfig, type MappingDraftValidation } from '../utils/fieldMappingValidation';

const replaceAt = (rules: readonly TaskMappingRule[], index: number, rule: TaskMappingRule): TaskMappingRule[] =>
  rules.map((existing, position) => (position === index ? rule : existing));

const setKindRules = (
  config: TaskFieldMappingConfig,
  kind: TaskFieldKind,
  rules: readonly TaskMappingRule[],
): TaskFieldMappingConfig => {
  const next = [...rules];
  if (kind === 'status') return { ...config, status: next };
  if (kind === 'priority') return { ...config, priority: next };
  return { ...config, issueType: next };
};

/**
 * The editor's draft config: ordered rules per field kind with add / edit /
 * remove / reorder operations and live schema validation. Pure client state
 * — the fetch/mutation live in `useFieldMappings`.
 */
export const useFieldMappingDraft = (initial: TaskFieldMappingConfig) => {
  const [config, setConfig] = useState<TaskFieldMappingConfig>(initial);
  const validation: MappingDraftValidation = useMemo(() => validateMappingConfig(config), [config]);

  const setPattern = useCallback((kind: TaskFieldKind, index: number, pattern: string) => {
    setConfig(prev => setKindRules(prev, kind, replaceAt(prev[kind], index, { ...prev[kind][index], pattern })));
  }, []);

  const setTarget = useCallback((kind: TaskFieldKind, index: number, target: string) => {
    setConfig(prev => setKindRules(prev, kind, replaceAt(prev[kind], index, { ...prev[kind][index], target })));
  }, []);

  /** Add a rule row — `pattern` seeds the quick-add case. No-op at the cap. */
  const addRule = useCallback((kind: TaskFieldKind, pattern = '') => {
    setConfig(prev =>
      prev[kind].length >= TASK_MAPPING_RULES_MAX
        ? prev
        : setKindRules(prev, kind, [...prev[kind], { pattern, target: DEFAULT_TARGET_BY_KIND[kind] }])
    );
  }, []);

  const removeRule = useCallback((kind: TaskFieldKind, index: number) => {
    setConfig(prev => setKindRules(prev, kind, prev[kind].filter((_, position) => position !== index)));
  }, []);

  /** Swap a rule with its neighbor (`-1` up, `+1` down) — no-op at the ends. */
  const moveRule = useCallback((kind: TaskFieldKind, index: number, offset: -1 | 1) => {
    setConfig(prev => {
      const target = index + offset;
      if (target < 0 || target >= prev[kind].length) return prev;
      const rules = [...prev[kind]];
      [rules[index], rules[target]] = [rules[target], rules[index]];
      return setKindRules(prev, kind, rules);
    });
  }, []);

  return { config, validation, setPattern, setTarget, addRule, removeRule, moveRule };
};

export type FieldMappingDraft = ReturnType<typeof useFieldMappingDraft>;