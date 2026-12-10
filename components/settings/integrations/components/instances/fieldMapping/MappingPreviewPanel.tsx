'use client';
import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/formFields/SelectField';
import { TextField } from '@/components/ui/formFields/TextField';
import {
  CANONICAL_LABELS_BY_KIND,
  FIELD_KIND_LABELS,
  FIELD_MAPPING_COPY,
  TASK_FIELD_KINDS,
  isTaskFieldKind,
  previewMatchText,
  quickAddLabel,
} from '@/components/settings/integrations/constants/fieldMapping';
import { findMatchingRuleIndex } from '@/components/settings/integrations/utils/fieldMappingPreview';
import { resolveCanonical, unmappedLabels } from '@/modules/taskMapping/utils';
import type { TaskFieldKind, TaskFieldMappingConfig } from '@/modules/taskMapping/types';
import type { LiveTask } from '@/types/tasks';
import type { CanonicalTaskIssueType, CanonicalTaskPriority, CanonicalTaskStatus } from '@/constants/taskCanonical';
import { StatusBadge } from '@/components/tasks/components/tasksView/components/cellRenderers/StatusBadge';
import { PriorityBadge } from '@/components/tasks/components/tasksView/components/cellRenderers/PriorityBadge';
import { TypeBadge } from '@/components/tasks/components/tasksView/components/cellRenderers/TypeBadge';

/**
 * The paste-preview + unmapped-labels panel, sharing one field-kind selector:
 * a pasted provider label resolves through `resolveCanonical` over the
 * CURRENT in-editor rules (pure, client-side — the same helper the server
 * uses), and the live feed's still-unmapped labels offer one-click quick-add.
 */
export const MappingPreviewPanel = ({
  config,
  tasks,
  tasksPending,
  tasksError,
  isActiveInstance,
  onQuickAdd,
  onTasksRetry,
}: {
  config: TaskFieldMappingConfig;
  tasks: readonly LiveTask[];
  tasksPending: boolean;
  tasksError: boolean;
  isActiveInstance: boolean;
  onQuickAdd: (kind: TaskFieldKind, pattern: string) => void;
  onTasksRetry: () => void;
}) => {
  const [focusKind, setFocusKind] = useState<TaskFieldKind>(TASK_FIELD_KINDS[0]);
  const [label, setLabel] = useState('');

  const rules = config[focusKind];
  const matchIndex = useMemo(
    () => (label.trim() ? findMatchingRuleIndex(focusKind, rules, label) : -1),
    [focusKind, rules, label]
  );
  const resolved = useMemo(() => {
    if (!label.trim()) return null;
    const value = resolveCanonical(focusKind, rules, label);
    return { value, label: CANONICAL_LABELS_BY_KIND[focusKind][value] };
  }, [focusKind, rules, label]);

  const unmapped = useMemo(() => unmappedLabels(tasks, focusKind, rules), [tasks, focusKind, rules]);

  return (
    <section aria-label={FIELD_MAPPING_COPY.PREVIEW_HEADING} className="grid gap-2.5 rounded-xl border bg-white/[0.02] p-3.5">
      <h4 className="text-[13px] font-semibold">{FIELD_MAPPING_COPY.PREVIEW_HEADING}</h4>
      <div className="flex items-start gap-2">
        <SelectField
          id="mapping-preview-kind"
          label={FIELD_MAPPING_COPY.PREVIEW_FIELD_LABEL}
          value={focusKind}
          options={Object.entries(FIELD_KIND_LABELS).map(([value, labelText]) => ({ value, label: labelText }))}
          onValueChange={value => {
            if (isTaskFieldKind(value)) setFocusKind(value);
          }}
          triggerClassName="w-32 shrink-0"
        />
        <TextField
          id="mapping-preview-label"
          label={FIELD_MAPPING_COPY.PREVIEW_LABEL}
          value={label}
          onChange={setLabel}
          placeholder={FIELD_MAPPING_COPY.PREVIEW_PLACEHOLDER}
          className="min-w-0 flex-1"
        />
      </div>
      {label.trim() && resolved ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
          <span className="text-muted-foreground">{FIELD_MAPPING_COPY.PREVIEW_RESOLVES}</span>
          <ResolvedPill kind={focusKind} value={resolved.value} labelText={resolved.label} />
          <span className="text-muted-foreground">
            {matchIndex >= 0 ? previewMatchText(matchIndex, rules[matchIndex].pattern) : FIELD_MAPPING_COPY.PREVIEW_NO_MATCH}
          </span>
        </p>
      ) : (
        <p className="text-[12.5px] text-muted-foreground">{FIELD_MAPPING_COPY.PREVIEW_EMPTY}</p>
      )}

      <div className="mt-1 grid gap-2 border-t pt-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <h5 className="text-[13px] font-semibold">{FIELD_MAPPING_COPY.UNMAPPED_HEADING}</h5>
          <span className="text-[11.5px] text-muted-foreground">{FIELD_MAPPING_COPY.UNMAPPED_HINT}</span>
        </div>
        {isActiveInstance ? (
          <UnmappedLabelList
            pending={tasksPending}
            error={tasksError}
            labels={unmapped}
            onRetry={onTasksRetry}
            onAdd={pattern => onQuickAdd(focusKind, pattern)}
          />
        ) : (
          <p className="text-[12.5px] leading-relaxed text-muted-foreground">{FIELD_MAPPING_COPY.UNMAPPED_INACTIVE_NOTE}</p>
        )}
      </div>
    </section>
  );
};

/**
 * The resolved value rendered as the exact soft pill the tasks table will
 * show for it — the preview is where a mapping rule's look is verified.
 */
const ResolvedPill = ({ kind, value, labelText }: { kind: TaskFieldKind; value: string; labelText: string }) => {
  if (kind === 'status') {
    return <StatusBadge status={labelText} canonicalStatus={value as CanonicalTaskStatus} />;
  }
  if (kind === 'priority') {
    return <PriorityBadge priority={labelText} canonicalPriority={value as CanonicalTaskPriority} />;
  }
  return <TypeBadge issueType={labelText} canonicalIssueType={value as CanonicalTaskIssueType} />;
};

const UnmappedLabelList = ({
  pending,
  error,
  labels,
  onRetry,
  onAdd,
}: {
  pending: boolean;
  error: boolean;
  labels: readonly string[];
  onRetry: () => void;
  onAdd: (label: string) => void;
}) => {
  if (pending) {
    return <p className="text-[12.5px] text-muted-foreground">{FIELD_MAPPING_COPY.UNMAPPED_LOADING}</p>;
  }
  if (error) {
    return (
      <p role="alert" className="flex items-center gap-2 text-[12.5px] text-destructive">
        {FIELD_MAPPING_COPY.UNMAPPED_ERROR}{' '}
        <Button size="xs" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      </p>
    );
  }
  if (labels.length === 0) {
    return <p className="text-[12.5px] text-muted-foreground">{FIELD_MAPPING_COPY.UNMAPPED_EMPTY}</p>;
  }
  return (
    <ul className="flex flex-wrap gap-1.5">
      {labels.map(label => (
        <li key={label}>
          <button
            type="button"
            title={quickAddLabel(label)}
            onClick={() => onAdd(label)}
            className="inline-flex h-6 items-center gap-1 rounded-full bg-white/[0.08] px-2.5 text-[12px] font-semibold text-foreground transition-colors hover:bg-white/[0.14] focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
          >
            <Plus size={12} strokeWidth={2.5} /> {label}
          </button>
        </li>
      ))}
    </ul>
  );
};