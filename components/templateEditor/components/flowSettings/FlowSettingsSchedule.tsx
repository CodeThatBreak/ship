'use client';
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ConfigFieldSection } from '../configurator/components/fields/components/ConfigFieldSection';
import { Field, FieldDescription, FieldLabel } from '../../../ui/field';
import { Button } from '../../../ui/button';
import { Skeleton } from '../../../ui/skeleton';
import { NumberField } from '../../../ui/formFields/NumberField';
import { SelectField } from '../../../ui/formFields/SelectField';
import { SwitchField } from '../../../ui/formFields/SwitchField';
import type { RepoOption, TaskOption } from './FlowSettings';

const NO_REPO_BOUND_LABEL = 'no repo bound';
const NO_REPOS_LABEL = 'no repos imported yet';
const INTERVAL_ERROR = 'Enter a positive number of minutes';
const BOUND_REPO_LABEL = 'Bound repo';
/** The bound-repo hint, the field description in every repos-loading state. */
const BOUND_REPO_HINT = (
  <>
    Fires attach this repo. A webhook delivery can point at another registered repo instead, pass{' '}
    <code className="font-mono">repo</code> in its payload.
  </>
);
const PINNED_TASK_LABEL = 'Pinned task';
const LATEST_TASK_OPTION_VALUE = '__latest__';
const LATEST_TASK_LABEL = 'Latest synced task (auto)';
const PINNED_TASK_HINT =
  'Every fire starts a flow on this exact task. Leave on auto to use the latest synced task of the declared type.';

export const FlowSettingsSchedule = ({
  scheduled,
  intervalMin,
  repos,
  boundRepo,
  taskOptions,
  pinnedTaskKey,
  tasksEmptyLabel,
  readonly,
  reposPending = false,
  reposError = null,
  onRetryRepos,
  tasksPending = false,
  tasksError = null,
  onRetryTasks,
  onToggleScheduled,
  onIntervalChange,
  onRepoChange,
  onTaskChange,
}: {
  scheduled: boolean;
  intervalMin: number | undefined;
  repos: RepoOption[];
  boundRepo: RepoOption | null;
  /** imported tasks of the template's declared type — the pinned-task picker's options */
  taskOptions: TaskOption[];
  /** the pinned task key, or undefined for latest-synced (auto) */
  pinnedTaskKey: string | undefined;
  tasksEmptyLabel: string;
  readonly: boolean;
  reposPending?: boolean;
  reposError?: string | null;
  onRetryRepos?: () => void;
  tasksPending?: boolean;
  tasksError?: string | null;
  onRetryTasks?: () => void;
  onToggleScheduled: () => void;
  onIntervalChange: (minutes: number | undefined) => void;
  onRepoChange: (repoId: string) => void;
  onTaskChange: (taskKey: string) => void;
}) => {
  const [intervalText, setIntervalText] = useState(() =>
    intervalMin != null && intervalMin > 0 ? String(intervalMin) : ''
  );
  const [intervalErr, setIntervalErr] = useState<string | null>(null);

  /** Valid text commits immediately; invalid text flags the error and keeps
   *  the last committed interval in the draft. */
  const commitInterval = (raw: string) => {
    const n = Number(raw.trim());
    if (!raw.trim() || !Number.isFinite(n) || n <= 0) {
      setIntervalErr(INTERVAL_ERROR);
      return;
    }
    if (intervalErr) setIntervalErr(null);
    onIntervalChange(n);
  };

  return (
    <ConfigFieldSection title="When flows start" defaultOpen bleed>
      <SwitchField
        id="flow-schedule"
        label="Schedule"
        size="sm"
        disabled={readonly}
        value={scheduled}
        onChange={onToggleScheduled}
        description="Flows also start on demand, from the task picker or a webhook delivery. When on, one extra flow is auto-created on the pinned task (or the latest synced task) in the bound repo below, every interval."
      />
      {scheduled && (
        <>
          <NumberField
            id="flow-interval"
            label="Interval (minutes)"
            value={intervalText}
            min={1}
            disabled={readonly}
            error={intervalErr ?? undefined}
            onChange={raw => {
              setIntervalText(raw);
              commitInterval(raw);
            }}
          />
          {!reposPending && !reposError && repos.length > 0 ? (
            <SelectField
              id="flow-bound-repo"
              label={BOUND_REPO_LABEL}
              value={boundRepo?.id ?? ''}
              disabled={readonly}
              options={repos.map(r => ({
                value: r.id,
                label: `${r.name}${r.localPath ? ' (local)' : ''}`,
              }))}
              onValueChange={onRepoChange}
              placeholder={NO_REPO_BOUND_LABEL}
              triggerClassName="w-full rounded-lg border-border bg-card"
              description={BOUND_REPO_HINT}
            />
          ) : (
            <Field>
              <FieldLabel htmlFor="flow-bound-repo">{BOUND_REPO_LABEL}</FieldLabel>
              {reposPending ? (
                <Skeleton className="h-9 w-full rounded-lg" />
              ) : reposError ? (
                <p className="text-[12px] text-destructive m-0 flex items-center gap-2">
                  {reposError}
                  {onRetryRepos && (
                    <Button variant="outline" size="xs" onClick={() => void onRetryRepos()}>
                      <RefreshCw size={12} /> Retry
                    </Button>
                  )}
                </p>
              ) : (
                <div
                  className="flex items-center h-9 rounded-lg border border-dashed border-border bg-muted/30 px-3 text-[12.5px] text-muted-foreground"
                  aria-disabled
                >
                  {NO_REPOS_LABEL}
                </div>
              )}
              <FieldDescription>{BOUND_REPO_HINT}</FieldDescription>
            </Field>
          )}
          {!tasksPending && !tasksError && taskOptions.length > 0 ? (
            <SelectField
              id="flow-pinned-task"
              label={PINNED_TASK_LABEL}
              value={pinnedTaskKey ?? LATEST_TASK_OPTION_VALUE}
              disabled={readonly}
              options={[
                { value: LATEST_TASK_OPTION_VALUE, label: LATEST_TASK_LABEL },
                ...taskOptions.map(t => ({
                  value: t.key,
                  label: t.summary ? `${t.key} — ${t.summary}` : t.key,
                })),
              ]}
              onValueChange={value => onTaskChange(value === LATEST_TASK_OPTION_VALUE ? '' : value)}
              triggerClassName="w-full rounded-lg border-border bg-card"
              description={PINNED_TASK_HINT}
            />
          ) : (
            <Field>
              <FieldLabel htmlFor="flow-pinned-task">{PINNED_TASK_LABEL}</FieldLabel>
              {tasksPending ? (
                <Skeleton className="h-9 w-full rounded-lg" />
              ) : tasksError ? (
                <p className="text-[12px] text-destructive m-0 flex items-center gap-2">
                  {tasksError}
                  {onRetryTasks && (
                    <Button variant="outline" size="xs" onClick={() => void onRetryTasks()}>
                      <RefreshCw size={12} /> Retry
                    </Button>
                  )}
                </p>
              ) : (
                <div
                  className="flex items-center h-9 rounded-lg border border-dashed border-border bg-muted/30 px-3 text-[12.5px] text-muted-foreground"
                  aria-disabled
                >
                  {LATEST_TASK_LABEL} · {tasksEmptyLabel}
                </div>
              )}
              <FieldDescription>{PINNED_TASK_HINT}</FieldDescription>
            </Field>
          )}
        </>
      )}
    </ConfigFieldSection>
  );
};
